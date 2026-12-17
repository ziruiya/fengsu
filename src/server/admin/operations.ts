import type { PoolClient } from "pg";
import { withTransaction } from "../db";
import { canAccessSiteShop, type SessionUser } from "../authz";
import * as kernel from "../booking/kernel";
import { BookingError, type BookingChannel, type BookingStatus, type CallResult, type ManualTerminal } from "../booking/kernel";
import { resolveCoupons, type CouponSelection } from "../pricing/coupons";
import { createPriceQuote, loadEffectivePriceBook } from "../pricing/repo";
import { PricingError, quote, type NominationCode, type Quote } from "../pricing/engine";
import { STAFF_ROLES, isUuid, type ShopScope } from "./ledger";

/**
 * 管理端的写操作。每个操作＝一个事务：
 *   1. 权限：本店 staff/manager（本部只读，不在台账上代操作）
 *   2. 店铺隔离：先按 (id, shop_id) 锁定该单——别店的单 id 拿来也只会得到 not_found
 *   3. setActor 声明操作者与来源，再调用预约内核（状态机、排他约束、审计都在库里）
 */

export type AdminOpError =
  | { code: "forbidden" }
  | { code: "not_found" }
  | { code: "invalid"; reason: InvalidReason }
  | { code: "booking"; error: kernel.BookingErrorCode }
  | { code: "pricing"; error: string }
  | { code: "payment"; error: PaymentErrorCode };

/** 表单/业务校验失败的原因码（文案在 src/i18n/messages/admin.ts 的 err.invalid） */
export type InvalidReason =
  | "need_connected_call"
  | "reason_required"
  | "end_before_start"
  | "end_in_future"
  | "safety_status"
  | "amount"
  | "refund_note"
  | "overpay_note"
  | "chooseVenue"
  | "venueNameRequired"
  | "venueAddressRequired"
  | "readback"
  | "price_changed"
  | "proxy_reason"
  | "cancel_reason"
  | "followup_note"
  | "date"
  | "time_format"
  | "input"
  | "phone";

export class AdminError extends Error {
  constructor(readonly detail: AdminOpError) {
    super(detail.code === "booking" ? `booking.${detail.error}` : detail.code);
    this.name = "AdminError";
  }
}

export type PaymentErrorCode = "append_only" | "shop_mismatch" | "not_payable" | "refund_exceeds";
const PAYMENT_ERRORS: Record<string, PaymentErrorCode> = {
  FS080: "append_only",
  FS081: "shop_mismatch",
  FS082: "not_payable",
  FS083: "refund_exceeds",
};

export function canOperate(viewer: SessionUser, shop: ShopScope): boolean {
  return canAccessSiteShop(viewer, shop, STAFF_ROLES);
}

function wrap(err: unknown): never {
  if (err instanceof AdminError) throw err;
  if (err instanceof BookingError) throw new AdminError({ code: "booking", error: err.code });
  if (err instanceof PricingError) throw new AdminError({ code: "pricing", error: err.code });
  const e = err as { code?: string };
  if (e?.code && e.code in PAYMENT_ERRORS) throw new AdminError({ code: "payment", error: PAYMENT_ERRORS[e.code] });
  throw err;
}

type Locked = { id: string; status: BookingStatus; channel: BookingChannel; venueKind: kernel.BookingVenue["kind"] | null; castId: string; startsAt: Date; endsAt: Date };

/** 在本店范围内锁定一张单并执行操作。来源：现场单记 walk_in，其余经电话联系记 phone。 */
async function withBooking<T>(
  viewer: SessionUser,
  shop: ShopScope,
  bookingId: string,
  fn: (c: PoolClient, b: Locked) => Promise<T>,
): Promise<T> {
  if (!canOperate(viewer, shop)) throw new AdminError({ code: "forbidden" });
  if (!isUuid(bookingId)) throw new AdminError({ code: "not_found" });
  try {
    return await withTransaction(async (c) => {
      const { rows } = await c.query<{
        id: string;
        status: BookingStatus;
        channel: BookingChannel;
        cast_id: string;
        venue_kind: Locked["venueKind"];
        starts_at: Date;
        ends_at: Date;
      }>(`SELECT id, status, channel, cast_id, venue_kind, starts_at, ends_at FROM bookings WHERE id = $1 AND shop_id = $2 FOR UPDATE`, [
        bookingId,
        shop.id,
      ]);
      const b = rows[0];
      if (!b) throw new AdminError({ code: "not_found" });
      await kernel.setActor(c, { id: viewer.id, role: "staff", source: b.channel === "walk_in" ? "walk_in" : "phone" });
      return fn(c, {
        id: b.id,
        status: b.status,
        channel: b.channel,
        castId: b.cast_id,
        venueKind: b.venue_kind,
        startsAt: b.starts_at,
        endsAt: b.ends_at,
      });
    });
  } catch (err) {
    wrap(err);
  }
}

// ───────────────────────── 电话确认 ─────────────────────────

export const claimBooking = (v: SessionUser, s: ShopScope, id: string) => withBooking(v, s, id, (c) => kernel.claim(c, id, v.id));

/** 放弃认领：回到电话待ち队列，让别的店员接手。只有认领人本人或店长可放弃。 */
export const releaseClaim = (v: SessionUser, s: ShopScope, id: string) =>
  withBooking(v, s, id, async (c, b) => {
    if (b.status !== "calling") throw new AdminError({ code: "booking", error: "illegal_transition" });
    const isManager = canAccessSiteShop(v, s, ["manager"]);
    const { rowCount } = await c.query(
      `UPDATE bookings SET status = 'hold_awaiting_call', claimed_by = NULL, updated_at = clock_timestamp()
        WHERE id = $1 AND status = 'calling' AND (claimed_by = $2 OR $3)`,
      [id, v.id, isManager],
    );
    if (!rowCount) throw new AdminError({ code: "forbidden" });
  });

export const logCallAttempt = (
  v: SessionUser,
  s: ShopScope,
  id: string,
  input: { result: CallResult; nextContactAt: Date | null; note: string | null },
) =>
  withBooking(v, s, id, async (c, b) => {
    // 拨打记录只属于认领中的单；未认领先自动认领（店员拿起电话就是认领）
    if (b.status === "hold_awaiting_call") await kernel.claim(c, id, v.id);
    await kernel.logCall(c, id, v.id, input.result, input.nextContactAt, input.note);
  });

/** 确认：必须先有一条「接通」记录，且四项复述（时间・コース・总价・取消规则）都已勾选。 */
export const confirmBooking = (v: SessionUser, s: ShopScope, id: string, readback: ReadbackChecks) =>
  withBooking(v, s, id, async (c, b) => {
    if (b.venueKind && readback.venue !== true) throw new AdminError({ code: "invalid", reason: "readback" });
    const { rows } = await c.query(`SELECT 1 FROM booking_call_attempts WHERE booking_id = $1 AND result = 'connected' LIMIT 1`, [
      id,
    ]);
    if (!rows[0]) throw new AdminError({ code: "invalid", reason: "need_connected_call" });
    await kernel.confirm(c, id, v.id, readbackComplete(readback));
  });

export type ReadbackChecks = { time: boolean; course: boolean; total: boolean; cancelPolicy: boolean; venue?: boolean };
export const readbackComplete = (r: ReadbackChecks) => r.time && r.course && r.total && r.cancelPolicy;

export const terminateBooking = (v: SessionUser, s: ShopScope, id: string, to: ManualTerminal, reason: string | null) =>
  withBooking(v, s, id, async (c) => {
    if ((to === "cancelled_by_store" || to === "rejected" || to === "no_show") && !reason?.trim()) {
      throw new AdminError({ code: "invalid", reason: "reason_required" });
    }
    await kernel.terminate(c, id, to, reason);
  });

// ───────────────────────── 派单与在途 ─────────────────────────

export const dispatchBooking = (v: SessionUser, s: ShopScope, id: string) =>
  withBooking(v, s, id, (c) => kernel.dispatch(c, id, v.id));

export const startBookingService = (v: SessionUser, s: ShopScope, id: string) =>
  withBooking(v, s, id, (c) => kernel.startService(c, id));

export const completeBooking = (v: SessionUser, s: ShopScope, id: string, actualEndAt: Date) =>
  withBooking(v, s, id, async (c, b) => {
    if (actualEndAt.getTime() <= b.startsAt.getTime()) {
      throw new AdminError({ code: "invalid", reason: "end_before_start" });
    }
    if (actualEndAt.getTime() > Date.now() + 5 * 60_000) {
      throw new AdminError({ code: "invalid", reason: "end_in_future" });
    }
    await kernel.complete(c, id, actualEndAt);
  });

/** 已派遣后失联：一期只留痕并提醒店长，不自动释放占位（§7.1）。 */
export const flagSafetyCheck = (v: SessionUser, s: ShopScope, id: string, note: string) =>
  withBooking(v, s, id, async (c, b) => {
    if (b.status !== "dispatched" && b.status !== "in_service") {
      throw new AdminError({ code: "invalid", reason: "safety_status" });
    }
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
       VALUES ($1, $2, 'booking.safety_check', 'booking', $3, $4)`,
      [v.id, s.id, id, JSON.stringify({ note })],
    );
  });

// ───────────────────────── 实收（精算） ─────────────────────────

export type PaymentInput = {
  kind: "receive" | "refund";
  method: "cash" | "card" | "other";
  amountYen: number;
  note: string | null;
};

export const recordPayment = (v: SessionUser, s: ShopScope, id: string, p: PaymentInput) =>
  withBooking(v, s, id, async (c) => {
    if (!Number.isInteger(p.amountYen) || p.amountYen <= 0) throw new AdminError({ code: "invalid", reason: "amount" });
    if (p.kind === "refund" && !p.note?.trim()) throw new AdminError({ code: "invalid", reason: "refund_note" });
    const { rows } = await c.query<{ total_yen: number; net_yen: number }>(
      `SELECT total_yen, net_yen FROM booking_payment_summary WHERE booking_id = $1`,
      [id],
    );
    // 实收与报价快照不一致（过收）时必须写理由，避免收错款无人察觉
    if (p.kind === "receive" && rows[0] && rows[0].net_yen + p.amountYen > rows[0].total_yen && !p.note?.trim()) {
      throw new AdminError({ code: "invalid", reason: "overpay_note" });
    }
    await c.query(
      `INSERT INTO booking_payments (booking_id, shop_id, kind, method, amount_yen, note, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, s.id, p.kind, p.method, p.amountYen, p.note?.trim() || null, v.id],
    );
  });

// ───────────────────────── 报价预览（电话入单、改期共用） ─────────────────────────

export type QuoteDraft = {
  castId: string;
  startsAt: Date;
  courseId: string;
  nomination: NominationCode;
  optionIds: string[];
  extensionMinutes: number;
  dispatchAreaId: string | null;
  firstVisit: boolean;
};

/** 不写库的报价（与客人端、下单同一个计价引擎、同一版本价格簿）。 */
export async function previewQuote(
  c: Pick<PoolClient, "query">, shopId: string, d: QuoteDraft, pointsDiscountYen = 0,
  original?: { id: string; channel: kernel.BookingChannel; partySize: number },
): Promise<Quote> {
  const now = new Date();
  const book = await loadEffectivePriceBook(c, shopId, now, d.castId);
  if (!book) throw new PricingError("NO_PRICE_BOOK", "no published price book");
  const input = { ...toQuoteInput(d), pointsDiscountYen, partySize: original?.partySize };
  const coupons = original && existingCoupons(original.id, d.castId, original.channel);
  return quote(book, input, await resolveCoupons(c, shopId, input, now, coupons));
}

const toQuoteInput = (d: QuoteDraft) => ({
  startAt: d.startsAt,
  courseId: d.courseId,
  nomination: d.nomination,
  castId: d.castId,
  optionIds: d.optionIds,
  extensionMinutes: d.extensionMinutes,
  dispatchAreaId: d.dispatchAreaId,
  firstVisit: d.firstVisit,
});

const endOf = (d: QuoteDraft, q: Quote) =>
  new Date(d.startsAt.getTime() + q.courseMinutes * 60_000 + d.extensionMinutes * 60_000);

// ───────────────────────── 电话/现场入单 ─────────────────────────

export type PhoneOrderInput = QuoteDraft & {
  channel: "phone" | "walk_in";
  phone: string;
  customerName: string | null;
  note: string | null;
  /** 显示给店员的总额（防止预览与提交之间价格版本变化而店员不知情） */
  expectedTotalYen: number;
  readback: ReadbackChecks;
  venue?: kernel.BookingVenue | null;
};

/**
 * 店员与客人当场确认（电话里复述完毕/现场面对面）→ 直接「予約確定」。
 * 同一事务：重算报价 → 与店员看到的总额比对 → 内核建单（重验空档、排他约束兜底）。
 */
export async function createPhoneOrder(
  v: SessionUser,
  s: ShopScope,
  input: PhoneOrderInput,
): Promise<{ bookingId: string; bookingNo: number; totalYen: number }> {
  if (!canOperate(v, s)) throw new AdminError({ code: "forbidden" });
  if (!readbackComplete(input.readback)) {
    throw new AdminError({ code: "invalid", reason: "readback" });
  }
  try {
    return await withTransaction(async (c) => {
      const { rows: [shop] } = await c.query<{ business_type: string }>(
        "SELECT business_type FROM shops WHERE id = $1", [s.id],
      );
      const venue = shop?.business_type === "dispatch" ? input.venue : null;
      if (shop?.business_type === "dispatch") {
        if (!venue || !["hotel", "home", "other"].includes(venue.kind)) {
          throw new AdminError({ code: "invalid", reason: "chooseVenue" });
        }
        if (venue.kind === "hotel" && !venue.name?.trim()) {
          throw new AdminError({ code: "invalid", reason: "venueNameRequired" });
        }
        if (venue.kind !== "hotel" && !venue.address?.trim()) {
          throw new AdminError({ code: "invalid", reason: "venueAddressRequired" });
        }
        if ((venue.name?.length ?? 0) > 200 || (venue.address?.length ?? 0) > 300) {
          throw new AdminError({ code: "invalid", reason: "input" });
        }
      }
      await kernel.setActor(c, { id: v.id, role: "staff", source: input.channel });
      const q = await createPriceQuote(c, s.id, toQuoteInput(input), { createdBy: v.id });
      if (q.totalYen !== input.expectedTotalYen) {
        throw new AdminError({
          code: "invalid",
          reason: "price_changed",
        });
      }
      const r = await kernel.createConfirmed(c, v.id, {
        shopId: s.id,
        castId: input.castId,
        startsAt: input.startsAt,
        endsAt: endOf(input, q),
        channel: input.channel,
        phone: input.phone,
        customerName: input.customerName,
        note: input.note,
        priceQuoteId: q.id,
        dispatchAreaId: input.dispatchAreaId,
        venue,
      });
      return { bookingId: r.bookingId, bookingNo: r.bookingNo, totalYen: q.totalYen };
    });
  } catch (err) {
    wrap(err);
  }
}

// ───────────────────────── 改期 / 改コース / 改派 ─────────────────────────

const existingCoupons = (bookingId: string, castId: string, channel: kernel.BookingChannel): CouponSelection => ({
  bookingId, castId, channel, codes: [], declared: true, holder: null,
});

export type RescheduleInput = QuoteDraft & { expectedTotalYen: number; customerConsented: boolean };

/** 重验空档并换新报价；冲突时内核抛 slot_taken、整个事务回滚，原单保持不变（验收⑦）。 */
export const rescheduleBooking = (v: SessionUser, s: ShopScope, id: string, input: RescheduleInput) =>
  withBooking(v, s, id, async (c) => {
    if (!input.customerConsented) throw new AdminError({ code: "booking", error: "consent_required" });
    const { rows: [original] } = await c.query<{ lines: Quote["lines"]; party_size: number; channel: kernel.BookingChannel }>(
      "SELECT q.lines, q.party_size, b.channel FROM bookings b JOIN price_quotes q ON q.id = b.price_quote_id WHERE b.id = $1 FOR UPDATE OF b",
      [id],
    );
    const pointsDiscountYen = -(original.lines.find((l) => l.kind === "points_discount")?.amountYen ?? 0);
    const q = await createPriceQuote(c, s.id,
      { ...toQuoteInput(input), pointsDiscountYen, partySize: original.party_size },
      { createdBy: v.id, coupons: existingCoupons(id, input.castId, original.channel) },
    );
    if (q.totalYen !== input.expectedTotalYen) {
      throw new AdminError({ code: "invalid", reason: "price_changed" });
    }
    await kernel.reschedule(c, id, {
      castId: input.castId,
      startsAt: input.startsAt,
      endsAt: endOf(input, q),
      priceQuoteId: q.id,
      customerConsented: true,
    });
    return q.totalYen;
  });

// ───────────────────────── 错误码 ─────────────────────────

/**
 * 管理端操作错误 → 画面用的错误码（"forbidden" / "not_found" / "invalid.<reason>" / "booking.<code>" /
 * "pricing.<code>" / "payment.<code>"）。文案按当前语言在 src/i18n/messages/admin.ts 查。
 * 不是 AdminError 的异常原样抛出（程序错误不吞掉）。
 */
export function adminErrorCode(err: unknown): string {
  if (err instanceof AdminError) {
    const d = err.detail;
    switch (d.code) {
      case "forbidden":
      case "not_found":
        return d.code;
      case "invalid":
        return `invalid.${d.reason}`;
      case "booking":
      case "pricing":
      case "payment":
        return `${d.code}.${d.error}`;
    }
  }
  throw err;
}
