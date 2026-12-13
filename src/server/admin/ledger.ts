import type { PoolClient } from "pg";
import { query, withTransaction } from "../db";
import { canAccessShop, maskPhone, type Role, type SessionUser } from "../authz";
import { expireDue, setActor, type BookingChannel, type BookingStatus, type CallResult } from "../booking/kernel";
import type { QuoteLine } from "../pricing/engine";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { lineLabel } from "@/i18n/content";
import { addDays, fromBusinessMinutes } from "@/lib/time/tokyo";
import { getCustomerStrip, type CustomerStripData } from "./customers";

/**
 * 管理端台账的读取（计划书 §5.2）。
 * 隔离规则（§10、§15.5、验收⑧）：一切读取都以「本店」为界——bookings.shop_id = 本店，
 * 应援女孩在他店的单不会出现；按 id 取单也必须同时匹配 shop_id，跨店 id 等同不存在。
 * 电话号码只给遮盖值；完整号码只经 revealPhone 返回，且每次留痕。
 */

export type ShopScope = { id: string; corporationId: string; dayCutoffHour: number };

export const TERMINAL_STATUSES: readonly BookingStatus[] = [
  "expired_no_contact",
  "expired_store_unhandled",
  "invalid_number",
  "cancelled_by_customer",
  "cancelled_by_store",
  "rejected",
  "no_show",
];

export type PaymentState = "unpaid" | "partial" | "paid" | "over" | "refunded";
export type LedgerRow = {
  id: string;
  bookingNo: number;
  status: BookingStatus;
  channel: BookingChannel;
  castId: string;
  castName: string;
  isOuen: boolean;
  startsAt: Date;
  endsAt: Date;
  totalYen: number;
  summary: string;
  phoneMasked: string;
  customerName: string | null;
  isBlacklistedWebBooking: boolean;
  claimedByName: string | null;
  callDeadlineAt: Date | null;
  firstCallDueAt: Date | null;
  secondCallDueAt: Date | null;
  callAttempts: number;
  paymentState: PaymentState;
  updatedAt: Date;
};

export type LedgerColumns = {
  awaiting: LedgerRow[];
  calling: LedgerRow[];
  confirmedToday: LedgerRow[];
  confirmedLater: LedgerRow[];
  inProgress: LedgerRow[];
  unsettled: LedgerRow[];
  endedToday: LedgerRow[];
};

type RawLedgerRow = {
  id: string;
  booking_no: string;
  status: BookingStatus;
  channel: BookingChannel;
  cast_id: string;
  stage_name: string;
  is_ouen: boolean;
  starts_at: Date;
  ends_at: Date;
  total_yen: number;
  summary_lines: QuoteLine[];
  customer_phone: string;
  pii_anonymized_at: Date | null;
  is_blacklisted_web_booking: boolean;
  customer_name: string | null;
  claimed_by_name: string | null;
  deadline_at: Date | null;
  first_call_due_at: Date | null;
  second_call_due_at: Date | null;
  attempts: number;
  payment_state: PaymentState;
  updated_at: Date;
};

const LEDGER_SELECT = `
  SELECT b.id, b.booking_no, b.status, b.channel, b.cast_id, c.stage_name, b.is_ouen, b.starts_at, b.ends_at,
         q.total_yen,
         q.lines AS summary_lines,
         b.customer_phone, b.pii_anonymized_at, b.customer_name, cu.display_name AS claimed_by_name,
         coalesce(cf.is_blacklisted, false) AS is_blacklisted_web_booking,
         t.deadline_at, t.first_call_due_at, t.second_call_due_at,
         (SELECT count(*)::int FROM booking_call_attempts a WHERE a.booking_id = b.id) AS attempts,
         ps.state AS payment_state, b.updated_at
    FROM bookings b
    JOIN shops s ON s.id = b.shop_id
    JOIN casts c ON c.id = b.cast_id
    JOIN price_quotes q ON q.id = b.price_quote_id
    JOIN booking_payment_summary ps ON ps.booking_id = b.id
    LEFT JOIN users cu ON cu.id = b.claimed_by
    LEFT JOIN booking_call_tasks t ON t.booking_id = b.id
    LEFT JOIN customer_flags cf ON cf.corporation_id = s.corporation_id
      AND cf.phone = b.customer_phone AND b.channel = 'web' AND b.pii_anonymized_at IS NULL`;

const SUMMARY_KINDS = new Set(["course", "nomination", "option", "extension"]);

/** 台账用的一行摘要（コース・指名・オプション・延長），按语言取快照行的名字 */
export function summarize(lines: readonly QuoteLine[], locale: Locale, kinds: ReadonlySet<string> = SUMMARY_KINDS): string {
  return lines
    .filter((l) => kinds.has(l.kind))
    .map((l) => lineLabel(l, locale))
    .join(locale === "zh" ? "、" : "・");
}

function toRow(r: RawLedgerRow, locale: Locale): LedgerRow {
  return {
    id: r.id,
    bookingNo: Number(r.booking_no),
    status: r.status,
    channel: r.channel,
    castId: r.cast_id,
    castName: r.stage_name,
    isOuen: r.is_ouen,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    totalYen: r.total_yen,
    summary: summarize(r.summary_lines ?? [], locale),
    phoneMasked: maskPhone(r.customer_phone),
    customerName: r.customer_name,
    isBlacklistedWebBooking: r.is_blacklisted_web_booking,
    claimedByName: r.claimed_by_name,
    callDeadlineAt: r.deadline_at,
    firstCallDueAt: r.first_call_due_at,
    secondCallDueAt: r.second_call_due_at,
    callAttempts: r.attempts,
    paymentState: r.payment_state,
    updatedAt: r.updated_at,
  };
}

/** 营业日 [start, end) 的绝对时刻（SQL 与 src/lib/time/tokyo.ts 同口径） */
const DAY_RANGE = `($2::date + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'`;
const NEXT_DAY = `($2::date + 1 + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'`;

/**
 * 台账：按状态分栏。待办（电话待ち/确认中/派遣中/精算待ち）不限日期——没处理完的单不能因为过了营业日就消失；
 * 確定单分本营业日与以后；终止单只列本营业日内结束的。
 */
export async function getLedger(
  viewer: SessionUser,
  shop: ShopScope,
  businessDate: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<LedgerColumns | null> {
  if (!canAccessShop(viewer, shop)) return null;
  const rows = (
    await query<RawLedgerRow>(
      `${LEDGER_SELECT}
        WHERE b.id = ANY(ARRAY(
              -- 候选单先按三路索引取齐（ARRAY(...) 先算出 id 列表，再逐个按主键取行；
              -- 若写成 IN (子查询)，带参数时规划器会误判行数、整表哈希连接，一年数据量下慢十倍）
              -- 在途：电话待ち/确认中/予約確定/派遣中/対応中（部分索引 bookings_shop_live_idx）
              SELECT x.id FROM bookings x
               WHERE x.shop_id = $1 AND x.status IN ('hold_awaiting_call', 'calling', 'confirmed', 'dispatched', 'in_service')
              UNION
              -- 精算待ち：对応完了且收款状态≠paid，不限日期（触发器维护的 booking_unsettled，见 0017）
              SELECT u.booking_id FROM booking_unsettled u WHERE u.shop_id = $1
              UNION
              -- 本营业日结束的单：完成（已收清）与终止分支（bookings_shop_updated_idx）
              SELECT x.id FROM bookings x
               WHERE x.shop_id = $1 AND x.updated_at >= ${DAY_RANGE}
                 AND (x.status = 'completed' OR (x.status::text = ANY($4::text[]) AND x.updated_at < ${NEXT_DAY}))))
        ORDER BY coalesce(t.deadline_at, b.starts_at), b.starts_at, b.booking_no`,
      [shop.id, businessDate, shop.dayCutoffHour, TERMINAL_STATUSES],
    )
  ).map((r) => toRow(r, locale));

  const dayEnd = fromBusinessMinutes(addDays(businessDate, 1), shop.dayCutoffHour * 60);
  const cols: LedgerColumns = {
    awaiting: [],
    calling: [],
    confirmedToday: [],
    confirmedLater: [],
    inProgress: [],
    unsettled: [],
    endedToday: [],
  };
  for (const r of rows) {
    switch (r.status) {
      case "hold_awaiting_call":
        cols.awaiting.push(r);
        break;
      case "calling":
        cols.calling.push(r);
        break;
      case "confirmed":
        (r.startsAt < dayEnd ? cols.confirmedToday : cols.confirmedLater).push(r);
        break;
      case "dispatched":
      case "in_service":
        cols.inProgress.push(r);
        break;
      case "completed":
        if (r.paymentState !== "paid") cols.unsettled.push(r);
        else cols.endedToday.push(r);
        break;
      default:
        cols.endedToday.push(r);
    }
  }
  cols.endedToday.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  return cols;
}

// ───────────────────────── 单据详情 ─────────────────────────

export type BookingDetail = LedgerRow & {
  customer: CustomerStripData | null;
  shopId: string;
  homeShopName: string;
  customerNote: string | null;
  holdExpiresAt: Date | null;
  claimedBy: string | null;
  confirmedByName: string | null;
  confirmedAt: Date | null;
  dispatchedByName: string | null;
  dispatchedAt: Date | null;
  actualEndAt: Date | null;
  dispatchAreaName: string | null;
  venueKind: "hotel" | "home" | "other" | null;
  venueName: string | null;
  venueAddress: string | null;
  quote: {
    id: string;
    priceBookVersion: number;
    courseId: string;
    courseMinutes: number;
    partySize: number;
    partyMultiplierBp: number;
    nomination: string;
    optionIds: string[];
    extensionMinutes: number;
    dispatchAreaId: string | null;
    firstVisit: boolean;
    lines: QuoteLine[];
  };
  attempts: {
    id: number;
    calledAt: Date;
    result: CallResult;
    staffName: string;
    nextContactAt: Date | null;
    note: string | null;
  }[];
  events: {
    id: number;
    kind: string;
    fromStatus: BookingStatus | null;
    toStatus: BookingStatus | null;
    actorName: string | null;
    actorRole: string;
    source: string;
    at: Date;
    detail: Record<string, unknown>;
  }[];
  payments: {
    id: number;
    kind: "receive" | "refund";
    method: "cash" | "card" | "other";
    amountYen: number;
    note: string | null;
    recordedByName: string;
    recordedAt: Date;
  }[];
  netReceivedYen: number;
  phoneReveals: { at: Date; actorName: string | null }[];
  alertAcked: boolean;
};

export async function getBookingDetail(
  viewer: SessionUser,
  shop: ShopScope,
  bookingId: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<BookingDetail | null> {
  if (!canAccessShop(viewer, shop) || !isUuid(bookingId)) return null;
  const [raw] = await query<
    RawLedgerRow & {
      shop_id: string;
      home_shop_name: string;
      customer_note: string | null;
      hold_expires_at: Date | null;
      claimed_by: string | null;
      confirmed_by_name: string | null;
      confirmed_at: Date | null;
      dispatched_by_name: string | null;
      dispatched_at: Date | null;
      actual_end_at: Date | null;
      area_name: string | null;
      venue_kind: BookingDetail["venueKind"];
      venue_name: string | null;
      venue_address: string | null;
      quote_id: string;
      price_book_version: number;
      course_id: string;
      course_minutes: number;
      party_size: number;
      party_multiplier_bp: number;
      nomination_code: string;
      option_ids: string[];
      extension_minutes: number;
      dispatch_area_id: string | null;
      first_visit: boolean;
      lines: QuoteLine[];
      net_yen: number;
      acked: boolean;
    }
  >(
    `SELECT x.*, fs_l10n(hs.name, hs.name_zh, $3) AS home_shop_name, b.customer_note, b.hold_expires_at, b.claimed_by, b.shop_id,
            cb.display_name AS confirmed_by_name, b.confirmed_at, db.display_name AS dispatched_by_name, b.dispatched_at,
            b.actual_end_at, fs_l10n(da.name, da.name_zh, $3) AS area_name, b.venue_kind, b.venue_name, b.venue_address,
            q.id AS quote_id, q.price_book_version, q.course_id, q.course_minutes, q.party_size, q.party_multiplier_bp, q.nomination_code, q.option_ids,
            q.extension_minutes, q.dispatch_area_id, q.first_visit, q.lines, ps.net_yen,
            EXISTS (SELECT 1 FROM booking_alert_acks k WHERE k.booking_id = b.id) AS acked
       FROM (${LEDGER_SELECT} WHERE b.id = $2 AND b.shop_id = $1) x
       JOIN bookings b ON b.id = x.id
       JOIN shops hs ON hs.id = b.home_shop_id
       JOIN price_quotes q ON q.id = b.price_quote_id
       JOIN booking_payment_summary ps ON ps.booking_id = b.id
       LEFT JOIN users cb ON cb.id = b.confirmed_by
       LEFT JOIN users db ON db.id = b.dispatched_by
       LEFT JOIN shop_dispatch_areas da ON da.id = b.dispatch_area_id`,
    [shop.id, bookingId, locale],
  );
  if (!raw) return null;
  const [attempts, events, payments, reveals, customer] = await Promise.all([
    query<{
      id: string;
      called_at: Date;
      result: CallResult;
      display_name: string;
      next_contact_at: Date | null;
      note: string | null;
    }>(
      `SELECT a.id, a.called_at, a.result, u.display_name, a.next_contact_at, a.note
         FROM booking_call_attempts a JOIN users u ON u.id = a.staff_id
        WHERE a.booking_id = $1 ORDER BY a.id`,
      [bookingId],
    ),
    query<{
      id: string;
      kind: string;
      from_status: BookingStatus | null;
      to_status: BookingStatus | null;
      display_name: string | null;
      actor_role: string;
      source: string;
      at: Date;
      detail: Record<string, unknown>;
    }>(
      `SELECT e.id, e.kind, e.from_status, e.to_status, u.display_name, e.actor_role, e.source, e.at, e.detail
         FROM booking_events e LEFT JOIN users u ON u.id = e.actor_id
        WHERE e.booking_id = $1 ORDER BY e.id`,
      [bookingId],
    ),
    query<{
      id: string;
      kind: "receive" | "refund";
      method: "cash" | "card" | "other";
      amount_yen: number;
      note: string | null;
      display_name: string;
      recorded_at: Date;
    }>(
      `SELECT p.id, p.kind, p.method, p.amount_yen, p.note, u.display_name, p.recorded_at
         FROM booking_payments p JOIN users u ON u.id = p.recorded_by
        WHERE p.booking_id = $1 ORDER BY p.id`,
      [bookingId],
    ),
    query<{ at: Date; display_name: string | null }>(
      `SELECT l.at, u.display_name FROM audit_logs l LEFT JOIN users u ON u.id = l.actor_user_id
        WHERE l.action = 'booking.phone_reveal' AND l.target_type = 'booking' AND l.target_id = $1
        ORDER BY l.at DESC LIMIT 20`,
      [bookingId],
    ),
    raw.pii_anonymized_at ? null : getCustomerStrip(viewer, shop, raw.customer_phone),
  ]);
  return {
    ...toRow(raw, locale),
    customer,
    shopId: raw.shop_id,
    homeShopName: raw.home_shop_name,
    customerNote: raw.customer_note,
    holdExpiresAt: raw.hold_expires_at,
    claimedBy: raw.claimed_by,
    confirmedByName: raw.confirmed_by_name,
    confirmedAt: raw.confirmed_at,
    dispatchedByName: raw.dispatched_by_name,
    dispatchedAt: raw.dispatched_at,
    actualEndAt: raw.actual_end_at,
    dispatchAreaName: raw.area_name,
    venueKind: raw.venue_kind,
    venueName: raw.venue_name,
    venueAddress: raw.venue_address,
    quote: {
      id: raw.quote_id,
      priceBookVersion: raw.price_book_version,
      courseId: raw.course_id,
      courseMinutes: raw.course_minutes,
      partySize: raw.party_size,
      partyMultiplierBp: raw.party_multiplier_bp,
      nomination: raw.nomination_code,
      optionIds: raw.option_ids,
      extensionMinutes: raw.extension_minutes,
      dispatchAreaId: raw.dispatch_area_id,
      firstVisit: raw.first_visit,
      lines: raw.lines,
    },
    attempts: attempts.map((a) => ({
      id: Number(a.id),
      calledAt: a.called_at,
      result: a.result,
      staffName: a.display_name,
      nextContactAt: a.next_contact_at,
      note: a.note,
    })),
    events: events.map((e) => ({
      id: Number(e.id),
      kind: e.kind,
      fromStatus: e.from_status,
      toStatus: e.to_status,
      actorName: e.display_name,
      actorRole: e.actor_role,
      source: e.source,
      at: e.at,
      detail: e.detail,
    })),
    payments: payments.map((p) => ({
      id: Number(p.id),
      kind: p.kind,
      method: p.method,
      amountYen: p.amount_yen,
      note: p.note,
      recordedByName: p.display_name,
      recordedAt: p.recorded_at,
    })),
    netReceivedYen: raw.net_yen,
    phoneReveals: reveals.map((r) => ({ at: r.at, actorName: r.display_name })),
    alertAcked: raw.acked,
  };
}

/**
 * 显示完整电话号码：同一事务里先写审计再返回号码（审计写不进去就不给号码）。
 * 只认本店的单；女孩账号没有管理端角色，到不了这里。
 */
export async function revealPhone(viewer: SessionUser, shop: ShopScope, bookingId: string): Promise<string | null> {
  if (!canAccessShop(viewer, shop) || !isUuid(bookingId)) return null;
  return withTransaction(async (c) => {
    const { rows } = await c.query<{ customer_phone: string }>(
      `SELECT customer_phone FROM bookings WHERE id = $1 AND shop_id = $2`,
      [bookingId, shop.id],
    );
    if (!rows[0]) return null;
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
       VALUES ($1, $2, 'booking.phone_reveal', 'booking', $3, '{}'::jsonb)`,
      [viewer.id, shop.id, bookingId],
    );
    return rows[0].customer_phone;
  });
}

// ───────────────────────── 新单提醒 ─────────────────────────

export type LedgerFeed = {
  /** 本店最新的状态事件 id（客户端下次带上，只拿增量） */
  cursor: number;
  newHolds: { bookingNo: number; startsAt: Date; castName: string; channel: BookingChannel }[];
  awaiting: number;
  overdueFirstCall: number;
  nearDeadline: number;
};

/**
 * 轮询用的增量摘要。只含预约号、时段、艺名、渠道和计数——不含电话等个人信息（§10：不进前端事件）。
 * since = null 时只返回当前游标与计数（首次加载不响铃）。
 */
export async function getLedgerFeed(viewer: SessionUser, shop: ShopScope, since: number | null): Promise<LedgerFeed | null> {
  if (!canAccessShop(viewer, shop)) return null;
  const [{ cursor }] = await query<{ cursor: string }>(
    `SELECT coalesce(max(e.id), 0) AS cursor FROM booking_events e JOIN bookings b ON b.id = e.booking_id WHERE b.shop_id = $1`,
    [shop.id],
  );
  const newHolds =
    since === null
      ? []
      : await query<{ booking_no: string; starts_at: Date; stage_name: string; channel: BookingChannel }>(
          `SELECT DISTINCT b.booking_no, b.starts_at, c.stage_name, b.channel
             FROM booking_events e JOIN bookings b ON b.id = e.booking_id JOIN casts c ON c.id = b.cast_id
            WHERE b.shop_id = $1 AND e.id > $2 AND e.to_status = 'hold_awaiting_call' AND e.from_status IS NULL
              AND b.status IN ('hold_awaiting_call', 'calling')
            ORDER BY b.booking_no`,
          [shop.id, since],
        );
  const [counts] = await query<{ awaiting: number; overdue: number; near: number }>(
    `SELECT count(*) FILTER (WHERE b.status = 'hold_awaiting_call')::int AS awaiting,
            count(*) FILTER (WHERE b.status = 'hold_awaiting_call' AND t.first_call_due_at < clock_timestamp())::int AS overdue,
            count(*) FILTER (WHERE t.deadline_at < clock_timestamp() + interval '3 minutes')::int AS near
       FROM bookings b JOIN booking_call_tasks t ON t.booking_id = b.id
      WHERE b.shop_id = $1 AND b.status IN ('hold_awaiting_call', 'calling') AND t.closed_at IS NULL`,
    [shop.id],
  );
  return {
    cursor: Number(cursor),
    newHolds: newHolds.map((h) => ({
      bookingNo: Number(h.booking_no),
      startsAt: h.starts_at,
      castName: h.stage_name,
      channel: h.channel,
    })),
    awaiting: counts.awaiting,
    overdueFirstCall: counts.overdue,
    nearDeadline: counts.near,
  };
}

// ───────────────────────── 漏拨提醒（店长） ─────────────────────────

export type MissedAlert = { bookingId: string; bookingNo: number; startsAt: Date; castName: string; expiredAt: Date };

/** 店员漏拨导致到期（expired_store_unhandled）且店长尚未确认的单。 */
export async function listMissedCallAlerts(viewer: SessionUser, shop: ShopScope): Promise<MissedAlert[] | null> {
  if (!canAccessShop(viewer, shop, ["manager", "hq"])) return null;
  const rows = await query<{ id: string; booking_no: string; starts_at: Date; stage_name: string; updated_at: Date }>(
    `SELECT b.id, b.booking_no, b.starts_at, c.stage_name, b.updated_at
       FROM bookings b JOIN casts c ON c.id = b.cast_id
      WHERE b.shop_id = $1 AND b.status = 'expired_store_unhandled'
        AND NOT EXISTS (SELECT 1 FROM booking_alert_acks k WHERE k.booking_id = b.id)
      ORDER BY b.updated_at DESC`,
    [shop.id],
  );
  return rows.map((r) => ({
    bookingId: r.id,
    bookingNo: Number(r.booking_no),
    startsAt: r.starts_at,
    castName: r.stage_name,
    expiredAt: r.updated_at,
  }));
}

export async function ackMissedCallAlert(
  c: PoolClient,
  shopId: string,
  bookingId: string,
  managerId: string,
  note: string | null,
) {
  const { rowCount } = await c.query(
    `INSERT INTO booking_alert_acks (booking_id, acked_by, note)
     SELECT id, $3, $4 FROM bookings WHERE id = $1 AND shop_id = $2 AND status = 'expired_store_unhandled'
     ON CONFLICT (booking_id) DO NOTHING`,
    [bookingId, shopId, managerId, note],
  );
  return (rowCount ?? 0) > 0;
}

// ───────────────────────── 到期清理 ─────────────────────────

/**
 * 到期释放（内核 expireDue，幂等）。台账加载与轮询时顺带调用一次，
 * 保证即使后台清理进程没跑，台账也不会把已过期的仮予約显示成待确认。
 */
export async function sweepExpiredHolds(): Promise<number> {
  return withTransaction(async (c) => {
    await setActor(c, { id: null, role: "system", source: "system" });
    return expireDue(c);
  });
}

// ───────────────────────── 杂项 ─────────────────────────

export function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

export const STAFF_ROLES: readonly Role[] = ["staff", "manager"];

/** ShopRow（snake_case）→ 管理端各函数用的店铺范围 */
export function shopScope(shop: { id: string; corporation_id: string; day_cutoff_hour: number }): ShopScope {
  return { id: shop.id, corporationId: shop.corporation_id, dayCutoffHour: shop.day_cutoff_hour };
}
