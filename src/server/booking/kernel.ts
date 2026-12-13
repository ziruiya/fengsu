import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";

/**
 * 预约内核的 TypeScript 入口。业务不变量全部落在数据库（db/migrations/0002_booking_kernel.sql，§15 跨店修订见 0006）：
 * 区间排他约束、状态迁移白名单、审计触发器、到期判定。这里只负责：
 *   1. 在事务里声明操作者与来源（每个写事务必须先 setActor）
 *   2. 生成免登录查询凭证（库里只存哈希）
 *   3. 把数据库错误码翻译成 BookingError
 * 所有函数都接收调用方的 PoolClient，必须在 withTransaction 内调用；
 * 价格由调用方在同一事务内先用计价引擎 createPriceQuote 生成快照，再传 quote id。
 */

export type ActorRole = "guest" | "staff" | "system";
export type EventSource = "web" | "phone" | "walk_in" | "system";
export type BookingChannel = "web" | "phone" | "walk_in";
export type Actor = { id: string | null; role: ActorRole; source: EventSource };

export type BookingStatus =
  | "hold_awaiting_call"
  | "calling"
  | "confirmed"
  | "dispatched"
  | "in_service"
  | "completed"
  | "expired_no_contact"
  | "expired_store_unhandled"
  | "invalid_number"
  | "cancelled_by_customer"
  | "cancelled_by_store"
  | "rejected"
  | "no_show";

export type CallResult = "connected" | "no_answer" | "wrong_number" | "customer_declined" | "wants_reschedule";

export const BOOKING_ERRORS = {
  FS001: "slot_taken",
  FS010: "bad_time_range",
  FS011: "cast_not_active",
  FS012: "no_shift_at_shop",
  FS013: "unknown_shop",
  FS014: "web_closed",
  FS015: "too_soon",
  FS016: "no_callback_window",
  FS017: "no_staff_on_duty",
  FS018: "area_not_in_shop",
  FS019: "cast_absent",
  FS020: "cannot_claim",
  FS021: "readback_required",
  FS022: "hold_expired",
  FS023: "cannot_confirm",
  FS024: "web_needs_callback",
  FS030: "not_found",
  FS031: "bad_end_time",
  FS032: "bad_terminal_status",
  FS040: "consent_required",
  FS041: "cannot_reschedule",
  FS051: "too_far",
  FS052: "coupon_unavailable",
  FS050: "quote_mismatch",
  FS100: "cast_paused",
  FS902: "actor_missing",
  FS904: "illegal_transition",
} as const;
export type BookingErrorCode = (typeof BOOKING_ERRORS)[keyof typeof BOOKING_ERRORS];

export class BookingError extends Error {
  constructor(
    public readonly code: BookingErrorCode,
    public readonly sqlState: string,
    message: string,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

function translate(err: unknown): never {
  const e = err as { code?: string; message?: string };
  if (e?.code && e.code in BOOKING_ERRORS) {
    throw new BookingError(BOOKING_ERRORS[e.code as keyof typeof BOOKING_ERRORS], e.code, e.message ?? "");
  }
  throw err;
}

async function call<T>(client: PoolClient, sql: string, params: unknown[]): Promise<T[]> {
  try {
    return (await client.query(sql, params)).rows as T[];
  } catch (err) {
    translate(err);
  }
}

export const hashGuestToken = (token: string) => createHash("sha256").update(token).digest();

/** 每个写事务开头调用一次：后续状态变更的审计都记在这个操作者与来源名下。 */
export async function setActor(client: PoolClient, actor: Actor): Promise<void> {
  await call(client, "SELECT fs_set_actor($1, $2, $3)", [actor.id, actor.role, actor.source]);
}

export type BookingVenue = { kind: "hotel" | "home" | "other"; name?: string | null; address?: string | null };

export type HoldInput = {
  /** 勤務店：价格、营收、待办都归这家店 */
  shopId: string;
  /** 女孩（全连锁唯一身份）。她在别店的预约与本单按人排他 */
  castId: string;
  startsAt: Date;
  endsAt: Date;
  channel: BookingChannel;
  phone: string; // 已规范化为数字（可含 +）
  customerName?: string | null;
  note?: string | null;
  priceQuoteId: string;
  idempotencyKey?: string | null;
  dispatchAreaId?: string | null;
  venue?: BookingVenue | null;
};

export type HoldResult = {
  bookingId: string;
  bookingNo: number;
  holdExpiresAt: Date;
  /** 仅新建时返回；重复提交（同一幂等键）返回 null，不再发第二张凭证 */
  guestToken: string | null;
};

/** 提交仮予約：同一事务内重验、清过期占位、建单、占枠、生成电话待办。 */
export async function createHold(client: PoolClient, input: HoldInput): Promise<HoldResult> {
  const token = randomBytes(24).toString("base64url");
  const [row] = await call<{ booking_id: string; booking_no: string; hold_expires_at: Date; created: boolean }>(
    client,
    `SELECT * FROM booking_create_hold($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      input.shopId,
      input.castId,
      input.startsAt,
      input.endsAt,
      input.channel,
      input.phone,
      input.customerName ?? null,
      input.note ?? null,
      input.priceQuoteId,
      hashGuestToken(token),
      input.idempotencyKey ?? null,
      input.dispatchAreaId ?? null,
      input.venue?.kind ?? null,
      input.venue?.name?.trim() || null,
      input.venue?.address?.trim() || null,
    ],
  );
  return {
    bookingId: row.booking_id,
    bookingNo: Number(row.booking_no),
    holdExpiresAt: row.hold_expires_at,
    guestToken: row.created ? token : null,
  };
}

/** 电话/现场单：店员当场与客人确认，直接进入「予約確定」。 */
export async function createConfirmed(
  client: PoolClient,
  staffId: string,
  input: Omit<HoldInput, "idempotencyKey" | "channel"> & { channel: "phone" | "walk_in" },
): Promise<{ bookingId: string; bookingNo: number; guestToken: string }> {
  const token = randomBytes(24).toString("base64url");
  const [row] = await call<{ booking_id: string; booking_no: string }>(
    client,
    `SELECT * FROM booking_create_confirmed($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      staffId,
      input.shopId,
      input.castId,
      input.startsAt,
      input.endsAt,
      input.channel,
      input.phone,
      input.customerName ?? null,
      input.note ?? null,
      input.priceQuoteId,
      hashGuestToken(token),
      input.dispatchAreaId ?? null,
      input.venue?.kind ?? null,
      input.venue?.name?.trim() || null,
      input.venue?.address?.trim() || null,
    ],
  );
  return { bookingId: row.booking_id, bookingNo: Number(row.booking_no), guestToken: token };
}

export const claim = (c: PoolClient, bookingId: string, staffId: string) =>
  call(c, "SELECT booking_claim($1,$2)", [bookingId, staffId]).then(() => undefined);

export const logCall = (
  c: PoolClient,
  bookingId: string,
  staffId: string,
  result: CallResult,
  nextContactAt: Date | null = null,
  note: string | null = null,
) => call(c, "SELECT booking_log_call($1,$2,$3,$4,$5)", [bookingId, staffId, result, nextContactAt, note]).then(() => undefined);

/** 复述（时间・コース・总价・取消规则）完成后才可确认。 */
export const confirm = (c: PoolClient, bookingId: string, staffId: string, readbackDone: boolean) =>
  call(c, "SELECT booking_confirm($1,$2,$3)", [bookingId, staffId, readbackDone]).then(() => undefined);

export const dispatch = (c: PoolClient, bookingId: string, staffId: string) =>
  call(c, "SELECT booking_dispatch($1,$2)", [bookingId, staffId]).then(() => undefined);

export const startService = (c: PoolClient, bookingId: string) =>
  call(c, "SELECT booking_start_service($1)", [bookingId]).then(() => undefined);

export const complete = (c: PoolClient, bookingId: string, actualEndAt: Date) =>
  call(c, "SELECT booking_complete($1,$2)", [bookingId, actualEndAt]).then(() => undefined);

export type ManualTerminal = "invalid_number" | "cancelled_by_customer" | "cancelled_by_store" | "rejected" | "no_show";
export const terminate = (c: PoolClient, bookingId: string, to: ManualTerminal, reason: string | null = null) =>
  call(c, "SELECT booking_terminate($1,$2,$3)", [bookingId, to, reason]).then(() => undefined);

/** 改时间/女孩/价格（勤務店不变）：冲突时抛 slot_taken，调用方事务回滚，原单保持不变。 */
export const reschedule = (
  c: PoolClient,
  bookingId: string,
  change: { castId?: string | null; startsAt: Date; endsAt: Date; priceQuoteId: string; customerConsented: boolean },
) =>
  call(c, "SELECT booking_reschedule($1,$2,$3,$4,$5,$6)", [
    bookingId,
    change.castId ?? null,
    change.startsAt,
    change.endsAt,
    change.priceQuoteId,
    change.customerConsented,
  ]).then(() => undefined);

/** 到期释放（定时任务调用；建单与改期也会在事务内先清所涉区间）。返回释放件数。 */
export async function expireDue(c: PoolClient): Promise<number> {
  const [row] = await call<{ n: number }>(c, "SELECT booking_expire_due() AS n", []);
  return row.n;
}
