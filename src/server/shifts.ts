import type { PoolClient } from "pg";

/**
 * 班次（女孩 × 时间带 × 本店）、请假停工、受影响订单待办的 TypeScript 入口。
 * 不变量全部在数据库（db/migrations/0006_cross_shop_dispatch.sql 的班次部分，表结构本批不动）：
 *   - 同一人班次不重叠（排他约束）
 *   - 班次需本店店长确认才生效；已生效的班次只能经店长批准的取消申请取消
 *   - 班次取消 / 请假停工 → 受影响订单逐单生成店员待办（触发器，任何路径都不漏）
 * 这里只做参数整理与错误码翻译。写操作都接收调用方事务里的 PoolClient。
 */

export const SHIFT_ERRORS = {
  FS061: "shift_immutable",
  FS062: "cast_absent",
  FS063: "cast_not_active",
  FS064: "bad_initial_status",
  FS065: "illegal_shift_transition",
  FS067: "not_shop_manager",
  FS068: "absence_append_only",
  FS069: "not_found",
  FS071: "cancel_already_pending",
  FS072: "settlement_not_found",
  FS073: "settlement_already_reversed",
  "23P01": "shift_overlap",
} as const;
export type ShiftErrorCode = (typeof SHIFT_ERRORS)[keyof typeof SHIFT_ERRORS];

export class ShiftError extends Error {
  constructor(
    readonly code: ShiftErrorCode,
    readonly sqlState: string,
    message: string,
  ) {
    super(message);
    this.name = "ShiftError";
  }
}

export async function call<T>(client: PoolClient, sql: string, params: unknown[]): Promise<T[]> {
  try {
    return (await client.query(sql, params)).rows as T[];
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e?.code && e.code in SHIFT_ERRORS) {
      throw new ShiftError(SHIFT_ERRORS[e.code as keyof typeof SHIFT_ERRORS], e.code, e.message ?? "");
    }
    throw err;
  }
}

// ───────────────────────── 班次申请与确认 ─────────────────────────

export type ShiftRequest = {
  castId: string;
  /** 勤務店（单店化后恒为本店；列保留，见 C 档） */
  shopId: string;
  startsAt: Date;
  endsAt: Date;
  /** 申请人（女孩本人或店员代打） */
  enteredBy: string;
  /** 店员代打时必填理由 */
  proxyReason?: string | null;
};

/** 提交出勤申请（status = requested）。返回班次 id。 */
export async function requestShift(c: PoolClient, r: ShiftRequest): Promise<{ shiftId: string }> {
  const [row] = await call<{ id: string }>(
    c,
    `INSERT INTO shifts (cast_id, shop_id, period, status, entered_by, proxy_reason)
     VALUES ($1, $2, tstzrange($3, $4, '[)'), 'requested', $5, $6) RETURNING id`,
    [r.castId, r.shopId, r.startsAt, r.endsAt, r.enteredBy, r.proxyReason ?? null],
  );
  return { shiftId: row.id };
}

/** 本店店长确认。确认后班次生效返回 "confirmed"。 */
export async function approveShift(c: PoolClient, shiftId: string, managerUserId: string): Promise<"confirmed" | "requested"> {
  const [row] = await call<{ s: "confirmed" | "requested" }>(c, "SELECT shift_approve($1, $2) AS s", [shiftId, managerUserId]);
  return row.s;
}

export const rejectShift = (c: PoolClient, shiftId: string, managerUserId: string, note: string | null = null) =>
  call(c, "SELECT shift_reject($1, $2, $3)", [shiftId, managerUserId, note]).then(() => undefined);

/** 撤回尚未生效的申请（requested/frozen → cancelled）。生效后的取消走 requestShiftCancel。 */
export async function withdrawShiftRequest(c: PoolClient, shiftId: string): Promise<void> {
  const rows = await call(
    c,
    "UPDATE shifts SET status = 'cancelled' WHERE id = $1 AND status IN ('requested', 'frozen') RETURNING id",
    [shiftId],
  );
  if (rows.length === 0) throw new ShiftError("not_found", "FS069", "no pending shift request");
}

/** 请假解除后重新申请被冻结的班次（frozen → requested，重查重叠/请假）。 */
export async function resubmitFrozenShift(c: PoolClient, shiftId: string): Promise<void> {
  const rows = await call(c, "UPDATE shifts SET status = 'requested' WHERE id = $1 AND status = 'frozen' RETURNING id", [
    shiftId,
  ]);
  if (rows.length === 0) throw new ShiftError("not_found", "FS069", "no frozen shift");
}

// ───────────────────────── 已生效班次的取消（同一审批链） ─────────────────────────

/**
 * 申请取消已生效的班次，需本店店长批准。
 * 申请人本身是店长时视为已批准、立即生效，受影响订单自动生成待办。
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
  shiftId: string;
  cancelRequestId: string | null;
  castId: string;
  stageName: string;
  shopId: string;
  shopName: string;
  from: Date;
  to: Date;
  requestedAt: Date;
};

/** 「待本店确认」：本店店长要处理的班次确认与取消申请（只取本店作为勤務店的一侧）。 */
export async function listPendingApprovals(c: Pick<PoolClient, "query">, shopId: string): Promise<PendingApproval[]> {
  const { rows } = await c.query<{
    action: PendingApproval["action"];
    shift_id: string;
    cancel_request_id: string | null;
    cast_id: string;
    stage_name: string;
    shop_id: string;
    shop_name: string;
    starts_at: Date;
    ends_at: Date;
    requested_at: Date;
  }>(
    `SELECT p.action, p.shift_id, p.cancel_request_id, p.cast_id, c.stage_name, p.shop_id, ws.name AS shop_name,
            lower(p.period) AS starts_at, upper(p.period) AS ends_at, p.requested_at
       FROM shift_pending_approvals p
       JOIN casts c ON c.id = p.cast_id
       JOIN shops ws ON ws.id = p.shop_id
      WHERE p.awaiting_shop_id = $1 AND p.side = 'host'
      ORDER BY lower(p.period), p.requested_at`,
    [shopId],
  );
  return rows.map((r) => ({
    action: r.action,
    shiftId: r.shift_id,
    cancelRequestId: r.cancel_request_id,
    castId: r.cast_id,
    stageName: r.stage_name,
    shopId: r.shop_id,
    shopName: r.shop_name,
    from: r.starts_at,
    to: r.ends_at,
    requestedAt: r.requested_at,
  }));
}

// ───────────────────────── 请假 / 临时停工 ─────────────────────────

/**
 * 登记请假/停工：她未确认的班次同时冻结；该期间已有的订单逐单生成店员待办；期间内不可新约。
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
  if (rows.length === 0) throw new ShiftError("not_found", "FS069", "no active absence");
}

// ───────────────────────── 受影响订单的店员待办 ─────────────────────────

export type FollowupTask = {
  id: number;
  bookingId: string;
  bookingNo: number;
  reason: "shift_cancelled" | "cast_absence" | "cast_declined";
  castId: string;
  startsAt: Date;
  createdAt: Date;
};

/** 本店未处理的待办：已约客人须电话联系改期/改派。 */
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
    `SELECT t.id, t.booking_id, b.booking_no,
            CASE WHEN t.reason = 'shift_cancelled' OR t.reason LIKE '%_shift_cancelled' THEN 'shift_cancelled'
                 ELSE t.reason END AS reason,
            b.cast_id, b.starts_at, t.created_at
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
  if (rows.length === 0) throw new ShiftError("not_found", "FS069", "no open follow-up task");
}
