import type { PoolClient } from "pg";

/**
 * 班次（女孩 × 时间带 × 勤務店）、応援双店长确认、请假停工、受影响订单待办的 TypeScript 入口。
 * 不变量全部在数据库（db/migrations/0006_cross_shop_dispatch.sql）：
 *   - 同一人全连锁班次不重叠（排他约束）、同日跨店留移动缓冲（班次守卫，FS060）
 *   - 応援班次需所属店店长＋受入店店长都确认才生效；已生效的応援班次只能经双方批准的取消申请取消
 *   - 班次取消 / 请假停工 → 受影响订单逐单生成店员待办（触发器，任何路径都不漏）
 * 这里只做参数整理与错误码翻译。写操作都接收调用方事务里的 PoolClient。
 */

export const DISPATCH_ERRORS = {
  FS060: "travel_buffer_violated",
  FS061: "shift_immutable",
  FS062: "cast_absent",
  FS063: "cast_not_active",
  FS064: "bad_initial_status",
  FS065: "illegal_shift_transition",
  FS066: "ouen_cancel_needs_approval",
  FS067: "not_shop_manager",
  FS068: "absence_append_only",
  FS069: "not_found",
  FS070: "bad_response",
  FS071: "cancel_already_pending",
  FS072: "settlement_not_found",
  FS073: "settlement_already_reversed",
  "23P01": "shift_overlap",
} as const;
export type DispatchErrorCode = (typeof DISPATCH_ERRORS)[keyof typeof DISPATCH_ERRORS];

export class DispatchError extends Error {
  constructor(
    readonly code: DispatchErrorCode,
    readonly sqlState: string,
    message: string,
  ) {
    super(message);
    this.name = "DispatchError";
  }
}

export async function call<T>(client: PoolClient, sql: string, params: unknown[]): Promise<T[]> {
  try {
    return (await client.query(sql, params)).rows as T[];
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e?.code && e.code in DISPATCH_ERRORS) {
      throw new DispatchError(DISPATCH_ERRORS[e.code as keyof typeof DISPATCH_ERRORS], e.code, e.message ?? "");
    }
    throw err;
  }
}

// ───────────────────────── 班次申请与确认 ─────────────────────────

export type ShiftRequest = {
  castId: string;
  /** 勤務店。与女孩所属店不同即応援 */
  shopId: string;
  startsAt: Date;
  endsAt: Date;
  /** 申请人（女孩本人或店员代打） */
  enteredBy: string;
  /** 店员代打时必填理由 */
  proxyReason?: string | null;
};

/** 提交出勤申请（status = requested）。返回班次 id 与是否応援。 */
export async function requestShift(c: PoolClient, r: ShiftRequest): Promise<{ shiftId: string; isOuen: boolean }> {
  const [row] = await call<{ id: string; is_ouen: boolean }>(
    c,
    `INSERT INTO shifts (cast_id, shop_id, period, status, entered_by, proxy_reason)
     VALUES ($1, $2, tstzrange($3, $4, '[)'), 'requested', $5, $6) RETURNING id, is_ouen`,
    [r.castId, r.shopId, r.startsAt, r.endsAt, r.enteredBy, r.proxyReason ?? null],
  );
  return { shiftId: row.id, isOuen: row.is_ouen };
}

/**
 * 店长确认。按调用者自动判定代表哪一侧（勤務店店长＝受入店侧，所属店店长＝所属店侧）。
 * 所需各侧都确认后班次生效，返回 "confirmed"；还差一侧返回 "requested"。
 */
export async function approveShift(c: PoolClient, shiftId: string, managerUserId: string): Promise<"confirmed" | "requested"> {
  const [row] = await call<{ s: "confirmed" | "requested" }>(c, "SELECT shift_approve($1, $2) AS s", [shiftId, managerUserId]);
  return row.s;
}

export const rejectShift = (c: PoolClient, shiftId: string, managerUserId: string, note: string | null = null) =>
  call(c, "SELECT shift_reject($1, $2, $3)", [shiftId, managerUserId, note]).then(() => undefined);

/** 女孩本人对応援班次的回应：确认 / 提出异议（异议不自动撤班，两店店长处理）。 */
export const respondToOuenShift = (
  c: PoolClient,
  shiftId: string,
  castId: string,
  response: "acknowledged" | "objected",
  note: string | null = null,
) => call(c, "SELECT shift_cast_respond($1, $2, $3, $4)", [shiftId, castId, response, note]).then(() => undefined);

/** 撤回尚未生效的申请（requested/frozen → cancelled）。生效后的取消走 requestShiftCancel。 */
export async function withdrawShiftRequest(c: PoolClient, shiftId: string): Promise<void> {
  const rows = await call(
    c,
    "UPDATE shifts SET status = 'cancelled' WHERE id = $1 AND status IN ('requested', 'frozen') RETURNING id",
    [shiftId],
  );
  if (rows.length === 0) throw new DispatchError("not_found", "FS069", "no pending shift request");
}

/** 请假解除后重新申请被冻结的班次（frozen → requested，重查重叠/缓冲/请假）。 */
export async function resubmitFrozenShift(c: PoolClient, shiftId: string): Promise<void> {
  const rows = await call(c, "UPDATE shifts SET status = 'requested' WHERE id = $1 AND status = 'frozen' RETURNING id", [
    shiftId,
  ]);
  if (rows.length === 0) throw new DispatchError("not_found", "FS069", "no frozen shift");
}

// ───────────────────────── 已生效班次的取消（同一审批链） ─────────────────────────

/**
 * 申请取消已生效的班次。応援班次需两店店长都批准；普通班次只需本店店长。
 * 申请人本身是某侧店长时该侧视为已批准；全部批准即生效，受影响订单自动生成待办。
 */
export async function requestShiftCancel(
  c: PoolClient,
  shiftId: string,
  requestedBy: string,
  reason: string | null = null,
): Promise<{ requestId: string; status: "pending" | "approved" }> {
  const [row] = await call<{ id: string }>(c, "SELECT shift_request_cancel($1, $2, $3) AS id", [
    shiftId,
    requestedBy,
    reason,
  ]);
  const [st] = await call<{ status: "pending" | "approved" }>(c, "SELECT status FROM shift_cancel_requests WHERE id = $1", [
    row.id,
  ]);
  return { requestId: row.id, status: st.status };
}

export async function decideShiftCancel(
  c: PoolClient,
  requestId: string,
  managerUserId: string,
  approve: boolean,
  note: string | null = null,
): Promise<"pending" | "approved" | "rejected"> {
  const [row] = await call<{ s: "pending" | "approved" | "rejected" }>(c, "SELECT shift_decide_cancel($1, $2, $3, $4) AS s", [
    requestId,
    managerUserId,
    approve,
    note,
  ]);
  return row.s;
}

export type PendingApproval = {
  action: "activate" | "cancel";
  side: "host" | "home";
  shiftId: string;
  cancelRequestId: string | null;
  castId: string;
  stageName: string;
  shopId: string;
  shopName: string;
  homeShopId: string;
  homeShopName: string;
  isOuen: boolean;
  from: Date;
  to: Date;
  requestedAt: Date;
};

/** 「待我店确认」：本店店长要处理的班次确认与取消申请（作为勤務店或作为所属店）。 */
export async function listPendingApprovals(c: Pick<PoolClient, "query">, shopId: string): Promise<PendingApproval[]> {
  const { rows } = await c.query<{
    action: PendingApproval["action"];
    side: PendingApproval["side"];
    shift_id: string;
    cancel_request_id: string | null;
    cast_id: string;
    stage_name: string;
    shop_id: string;
    shop_name: string;
    home_shop_id: string;
    home_shop_name: string;
    is_ouen: boolean;
    starts_at: Date;
    ends_at: Date;
    requested_at: Date;
  }>(
    `SELECT p.action, p.side, p.shift_id, p.cancel_request_id, p.cast_id, c.stage_name, p.shop_id, ws.name AS shop_name,
            p.home_shop_id, hs.name AS home_shop_name, p.is_ouen, lower(p.period) AS starts_at, upper(p.period) AS ends_at,
            p.requested_at
       FROM shift_pending_approvals p
       JOIN casts c ON c.id = p.cast_id
       JOIN shops ws ON ws.id = p.shop_id
       JOIN shops hs ON hs.id = p.home_shop_id
      WHERE p.awaiting_shop_id = $1
      ORDER BY lower(p.period), p.requested_at`,
    [shopId],
  );
  return rows.map((r) => ({
    action: r.action,
    side: r.side,
    shiftId: r.shift_id,
    cancelRequestId: r.cancel_request_id,
    castId: r.cast_id,
    stageName: r.stage_name,
    shopId: r.shop_id,
    shopName: r.shop_name,
    homeShopId: r.home_shop_id,
    homeShopName: r.home_shop_name,
    isOuen: r.is_ouen,
    from: r.starts_at,
    to: r.ends_at,
    requestedAt: r.requested_at,
  }));
}

// ───────────────────────── 请假 / 临时停工（按人生效于全店） ─────────────────────────

/**
 * 登记请假/停工：她在所有店的未确认班次同时冻结；该期间已有的订单逐单生成店员待办；期间内不可新约。
 */
export async function registerAbsence(
  c: PoolClient,
  a: { castId: string; kind: "leave" | "suspension"; from: Date; to: Date; reason?: string | null; createdBy: string },
): Promise<string> {
  const [row] = await call<{ id: string }>(
    c,
    `INSERT INTO cast_absences (cast_id, kind, period, reason, created_by)
     VALUES ($1, $2, tstzrange($3, $4, '[)'), $5, $6) RETURNING id`,
    [a.castId, a.kind, a.from, a.to, a.reason ?? null, a.createdBy],
  );
  return row.id;
}

/** 提前解除（冻结的班次不自动恢复，需重新申请）。 */
export async function liftAbsence(c: PoolClient, absenceId: string, liftedBy: string): Promise<void> {
  const rows = await call(
    c,
    "UPDATE cast_absences SET lifted_at = clock_timestamp(), lifted_by = $2 WHERE id = $1 AND lifted_at IS NULL RETURNING id",
    [absenceId, liftedBy],
  );
  if (rows.length === 0) throw new DispatchError("not_found", "FS069", "no active absence");
}

// ───────────────────────── 受影响订单的店员待办 ─────────────────────────

export type FollowupTask = {
  id: number;
  bookingId: string;
  bookingNo: number;
  reason: "ouen_shift_cancelled" | "shift_cancelled" | "cast_absence" | "cast_declined";
  castId: string;
  startsAt: Date;
  createdAt: Date;
};

/** 本店（勤務店）未处理的待办：已约客人须电话联系改期/改派。 */
export async function listOpenFollowups(c: Pick<PoolClient, "query">, shopId: string): Promise<FollowupTask[]> {
  const { rows } = await c.query<{
    id: string;
    booking_id: string;
    booking_no: string;
    reason: FollowupTask["reason"];
    cast_id: string;
    starts_at: Date;
    created_at: Date;
  }>(
    `SELECT t.id, t.booking_id, b.booking_no, t.reason, b.cast_id, b.starts_at, t.created_at
       FROM booking_followup_tasks t JOIN bookings b ON b.id = t.booking_id
      WHERE t.shop_id = $1 AND t.closed_at IS NULL
      ORDER BY b.starts_at, t.id`,
    [shopId],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    bookingId: r.booking_id,
    bookingNo: Number(r.booking_no),
    reason: r.reason,
    castId: r.cast_id,
    startsAt: r.starts_at,
    createdAt: r.created_at,
  }));
}

export async function closeFollowup(c: PoolClient, taskId: number, staffId: string, note: string | null = null): Promise<void> {
  const rows = await call(
    c,
    `UPDATE booking_followup_tasks SET closed_at = clock_timestamp(), closed_by = $2, close_note = $3
      WHERE id = $1 AND closed_at IS NULL RETURNING id`,
    [taskId, staffId, note],
  );
  if (rows.length === 0) throw new DispatchError("not_found", "FS069", "no open follow-up task");
}
