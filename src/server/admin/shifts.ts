import type { PoolClient } from "pg";
import { getPool, query, withTransaction } from "../db";
import { canAccessShop, type SessionUser } from "../authz";
import { setActor } from "../booking/kernel";
import * as d from "../dispatch/shifts";
import { DispatchError } from "../dispatch/shifts";
import { AdminError, type AdminOpError } from "./operations";
import { isUuid, type ShopScope } from "./ledger";

/**
 * 出勤管理（计划书 §5.2 班表/出勤、§15.2 応援）。管理端只做权限与范围判断，
 * 双店长确认、移动缓冲、请假冻结、受影响订单待办全部由 0006 的数据库函数/触发器保证。
 *
 * 可见范围（§15.5）：本店是勤務店的班次 + 本店所属女孩去他店的応援班次（只给时间与勤務店，
 * 那边的预约与金额不出现）。
 */

export type ShiftStatus = "requested" | "confirmed" | "rejected" | "cancelled" | "frozen";

export type AdminShiftRow = {
  id: string;
  castId: string;
  stageName: string;
  shopId: string;
  shopName: string;
  homeShopId: string;
  homeShopName: string;
  isOuen: boolean;
  /** here = 本店是勤務店；out = 本店所属女孩去他店応援 */
  direction: "here" | "out";
  from: Date;
  to: Date;
  status: ShiftStatus;
  hostApproved: boolean;
  homeApproved: boolean;
  castResponse: "pending" | "acknowledged" | "objected" | null;
  castResponseNote: string | null;
  enteredByName: string | null;
  enteredByCast: boolean;
  proxyReason: string | null;
  rejectedNote: string | null;
  pendingCancel: {
    id: string;
    reason: string | null;
    hostApproved: boolean;
    homeApproved: boolean;
  } | null;
};

export async function listShopShifts(
  viewer: SessionUser,
  shop: ShopScope,
  from: Date,
  to: Date,
): Promise<AdminShiftRow[] | null> {
  if (!canAccessShop(viewer, shop)) return null;
  const rows = await query<{
    id: string;
    cast_id: string;
    stage_name: string;
    shop_id: string;
    shop_name: string;
    home_shop_id: string;
    home_shop_name: string;
    is_ouen: boolean;
    lo: Date;
    hi: Date;
    status: ShiftStatus;
    host_approved_at: Date | null;
    home_approved_at: Date | null;
    cast_response: AdminShiftRow["castResponse"];
    cast_response_note: string | null;
    entered_by_name: string | null;
    entered_by_cast: boolean;
    proxy_reason: string | null;
    rejected_note: string | null;
    cr_id: string | null;
    cr_reason: string | null;
    cr_host: Date | null;
    cr_home: Date | null;
  }>(
    `SELECT sh.id, sh.cast_id, c.stage_name, sh.shop_id, ws.name AS shop_name, sh.home_shop_id, hs.name AS home_shop_name,
            sh.is_ouen, lower(sh.period) AS lo, upper(sh.period) AS hi, sh.status, sh.host_approved_at, sh.home_approved_at,
            sh.cast_response, sh.cast_response_note, u.display_name AS entered_by_name,
            (u.cast_id IS NOT NULL AND u.cast_id = sh.cast_id) AS entered_by_cast, sh.proxy_reason, sh.rejected_note,
            cr.id AS cr_id, cr.reason AS cr_reason, cr.host_approved_at AS cr_host, cr.home_approved_at AS cr_home
       FROM shifts sh
       JOIN casts c ON c.id = sh.cast_id
       JOIN shops ws ON ws.id = sh.shop_id
       JOIN shops hs ON hs.id = sh.home_shop_id
       LEFT JOIN users u ON u.id = sh.entered_by
       LEFT JOIN shift_cancel_requests cr ON cr.shift_id = sh.id AND cr.status = 'pending'
      WHERE (sh.shop_id = $1 OR (sh.is_ouen AND sh.home_shop_id = $1))
        AND sh.period && tstzrange($2, $3)
      ORDER BY lower(sh.period), c.sort, c.stage_name`,
    [shop.id, from, to],
  );
  return rows.map((r) => ({
    id: r.id,
    castId: r.cast_id,
    stageName: r.stage_name,
    shopId: r.shop_id,
    shopName: r.shop_name,
    homeShopId: r.home_shop_id,
    homeShopName: r.home_shop_name,
    isOuen: r.is_ouen,
    direction: r.shop_id === shop.id ? "here" : "out",
    from: r.lo,
    to: r.hi,
    status: r.status,
    hostApproved: r.host_approved_at !== null,
    homeApproved: r.home_approved_at !== null,
    castResponse: r.cast_response,
    castResponseNote: r.cast_response_note,
    enteredByName: r.entered_by_name,
    enteredByCast: r.entered_by_cast,
    proxyReason: r.proxy_reason,
    rejectedNote: r.rejected_note,
    pendingCancel: r.cr_id
      ? {
          id: r.cr_id,
          reason: r.cr_reason,
          hostApproved: r.cr_host !== null,
          homeApproved: r.cr_home !== null,
        }
      : null,
  }));
}

/** 代打/応援登记时可选的女孩：本店所属 + 同法人他店所属（借用＝応援） */
export async function listCastsForShiftEntry(viewer: SessionUser, shop: ShopScope) {
  if (!canAccessShop(viewer, shop, ["staff", "manager"])) return null;
  return query<{
    id: string;
    stage_name: string;
    home_shop_id: string;
    home_shop_name: string;
  }>(
    `SELECT c.id, c.stage_name, c.home_shop_id, s.name AS home_shop_name
       FROM casts c JOIN shops s ON s.id = c.home_shop_id
      WHERE c.corporation_id = $1 AND c.status = 'active'
      ORDER BY (c.home_shop_id <> $2), s.slug, c.sort, c.stage_name`,
    [shop.corporationId, shop.id],
  );
}

/** 同法人的店铺（派出応援时选勤務店） */
export async function listCorporationShops(viewer: SessionUser) {
  return query<{ id: string; name: string }>(`SELECT id, name FROM shops WHERE corporation_id = $1 ORDER BY slug`, [
    viewer.corporationId,
  ]);
}

export type AbsenceRow = {
  id: string;
  castId: string;
  stageName: string;
  kind: "leave" | "suspension";
  from: Date;
  to: Date;
  reason: string | null;
  createdByName: string | null;
};

/** 本店所属女孩、或期间内在本店有班次的女孩的有效请假/停工 */
export async function listAbsences(viewer: SessionUser, shop: ShopScope, from: Date, to: Date): Promise<AbsenceRow[] | null> {
  if (!canAccessShop(viewer, shop)) return null;
  const rows = await query<{
    id: string;
    cast_id: string;
    stage_name: string;
    kind: AbsenceRow["kind"];
    lo: Date;
    hi: Date;
    reason: string | null;
    display_name: string | null;
  }>(
    `SELECT a.id, a.cast_id, c.stage_name, a.kind, lower(a.period) AS lo, upper(a.period) AS hi, a.reason, u.display_name
       FROM cast_absences a JOIN casts c ON c.id = a.cast_id LEFT JOIN users u ON u.id = a.created_by
      WHERE a.lifted_at IS NULL AND a.period && tstzrange($2, $3)
        AND (c.home_shop_id = $1 OR EXISTS (SELECT 1 FROM shifts sh WHERE sh.cast_id = a.cast_id AND sh.shop_id = $1
                                                 AND sh.period && tstzrange($2, $3)))
      ORDER BY lower(a.period)`,
    [shop.id, from, to],
  );
  return rows.map((r) => ({
    id: r.id,
    castId: r.cast_id,
    stageName: r.stage_name,
    kind: r.kind,
    from: r.lo,
    to: r.hi,
    reason: r.reason,
    createdByName: r.display_name,
  }));
}

export type FollowupRow = d.FollowupTask & {
  stageName: string;
  status: string;
};

/** 本店（勤務店）未处理的「需联系客人」待办，带艺名与当前状态 */
export async function listFollowups(viewer: SessionUser, shop: ShopScope): Promise<FollowupRow[] | null> {
  if (!canAccessShop(viewer, shop)) return null;
  const tasks = await d.listOpenFollowups(getPool(), shop.id);
  if (tasks.length === 0) return [];
  const extra = await query<{ id: string; stage_name: string; status: string }>(
    `SELECT b.id, c.stage_name, b.status FROM bookings b JOIN casts c ON c.id = b.cast_id WHERE b.id = ANY($1::uuid[])`,
    [tasks.map((t) => t.bookingId)],
  );
  const by = new Map(extra.map((e) => [e.id, e]));
  return tasks.map((t) => ({
    ...t,
    stageName: by.get(t.bookingId)?.stage_name ?? "",
    status: by.get(t.bookingId)?.status ?? "",
  }));
}

// ───────────────────────── 写操作 ─────────────────────────

const DISPATCH_MESSAGES: Record<d.DispatchErrorCode, string> = {
  travel_buffer_violated: "他店の勤務と近すぎます（店舗間の移動時間が足りません）。",
  shift_immutable: "出勤の時間・店舗は変更できません。取り消してから申請し直してください。",
  cast_absent: "その期間は休み・停止中です。",
  cast_not_active: "在籍中のキャストではありません。",
  bad_initial_status: "出勤の状態が正しくありません。",
  illegal_shift_transition: "この状態ではその操作はできません。",
  ouen_cancel_needs_approval: "応援出勤の取消には両店長の承認が必要です。",
  not_shop_manager: "この承認は該当店舗の店長のみができます。",
  absence_append_only: "休みの記録は修正できません。解除してください。",
  not_found: "対象が見つかりません（すでに処理済みの可能性があります）。",
  bad_response: "回答が正しくありません。",
  cancel_already_pending: "この出勤にはすでに取消申請が出ています。",
  settlement_not_found: "精算記録が見つかりません。",
  settlement_already_reversed: "すでに取り消し済みです。",
  shift_overlap: "同じ時間帯に別の出勤（他店を含む）があります。",
};

export function describeShiftError(err: unknown): string {
  if (err instanceof DispatchError) return DISPATCH_MESSAGES[err.code];
  if (err instanceof AdminError) {
    const x: AdminOpError = err.detail;
    if (x.code === "invalid") return x.message;
    if (x.code === "forbidden") return "この操作の権限がありません。";
    if (x.code === "not_found") return "対象が見つかりません。";
  }
  throw err;
}

async function op<T>(
  viewer: SessionUser,
  shop: ShopScope,
  roles: ("staff" | "manager")[],
  fn: (c: PoolClient) => Promise<T>,
): Promise<T> {
  if (!canAccessShop(viewer, shop, roles)) throw new AdminError({ code: "forbidden" });
  return withTransaction(async (c) => {
    await setActor(c, { id: viewer.id, role: "staff", source: "phone" });
    return fn(c);
  });
}

/** 班次是否在本店的可操作范围（本店是勤務店，或本店是所属店） */
async function assertShiftInScope(c: PoolClient, shop: ShopScope, shiftId: string) {
  if (!isUuid(shiftId)) throw new AdminError({ code: "not_found" });
  const { rows } = await c.query(`SELECT 1 FROM shifts WHERE id = $1 AND (shop_id = $2 OR home_shop_id = $2)`, [
    shiftId,
    shop.id,
  ]);
  if (!rows[0]) throw new AdminError({ code: "not_found" });
}

export type ProxyShiftInput = {
  castId: string;
  /** 勤務店：本店（借用他店女孩＝受入応援），或他店（派出本店女孩，只限本店所属女孩、店长） */
  workingShopId: string;
  from: Date;
  to: Date;
  reason: string;
  /** 店长登记时同时以本店侧确认 */
  approveNow: boolean;
};

/**
 * 店员代打出勤（§5.2：代打必须记录代打人、时间、原因）。进入「申請中」，由店长确认；
 * 応援另需对方店店长确认后才对客人显示。
 */
export async function enterProxyShift(viewer: SessionUser, shop: ShopScope, input: ProxyShiftInput) {
  if (!input.reason.trim())
    throw new AdminError({
      code: "invalid",
      message: "代理登録の理由を入力してください。",
    });
  if (input.to.getTime() <= input.from.getTime())
    throw new AdminError({
      code: "invalid",
      message: "終了は開始より後にしてください。",
    });
  return op(viewer, shop, ["staff", "manager"], async (c) => {
    const { rows } = await c.query<{ home_shop_id: string }>(
      `SELECT home_shop_id FROM casts WHERE id = $1 AND corporation_id = $2 AND status = 'active'`,
      [input.castId, shop.corporationId],
    );
    const cast = rows[0];
    if (!cast) throw new AdminError({ code: "not_found" });
    if (input.workingShopId !== shop.id) {
      // 派出：只能派本店所属的女孩，且只有店长能发起
      if (cast.home_shop_id !== shop.id || !canAccessShop(viewer, shop, ["manager"])) throw new AdminError({ code: "forbidden" });
      const { rows: ws } = await c.query(`SELECT 1 FROM shops WHERE id = $1 AND corporation_id = $2`, [
        input.workingShopId,
        shop.corporationId,
      ]);
      if (!ws[0]) throw new AdminError({ code: "not_found" });
    }
    const r = await d.requestShift(c, {
      castId: input.castId,
      shopId: input.workingShopId,
      startsAt: input.from,
      endsAt: input.to,
      enteredBy: viewer.id,
      proxyReason: input.reason.trim(),
    });
    let status: "requested" | "confirmed" = "requested";
    if (input.approveNow && canAccessShop(viewer, shop, ["manager"])) status = await d.approveShift(c, r.shiftId, viewer.id);
    return { ...r, status };
  });
}

export const approveShiftAt = (v: SessionUser, s: ShopScope, shiftId: string) =>
  op(v, s, ["manager"], async (c) => {
    await assertShiftInScope(c, s, shiftId);
    return d.approveShift(c, shiftId, v.id);
  });

export const rejectShiftAt = (v: SessionUser, s: ShopScope, shiftId: string, note: string | null) =>
  op(v, s, ["manager"], async (c) => {
    await assertShiftInScope(c, s, shiftId);
    await d.rejectShift(c, shiftId, v.id, note);
  });

/** 已生效班次的取消申请（店员也可发起；店长发起时本侧视为已批准） */
export const requestCancelAt = (v: SessionUser, s: ShopScope, shiftId: string, reason: string) =>
  op(v, s, ["staff", "manager"], async (c) => {
    if (!reason.trim())
      throw new AdminError({
        code: "invalid",
        message: "取消の理由を入力してください。",
      });
    await assertShiftInScope(c, s, shiftId);
    return d.requestShiftCancel(c, shiftId, v.id, reason.trim());
  });

export const decideCancelAt = (v: SessionUser, s: ShopScope, requestId: string, approve: boolean, note: string | null) =>
  op(v, s, ["manager"], async (c) => {
    if (!isUuid(requestId)) throw new AdminError({ code: "not_found" });
    const { rows } = await c.query(
      `SELECT r.shift_id FROM shift_cancel_requests r JOIN shifts sh ON sh.id = r.shift_id
        WHERE r.id = $1 AND (sh.shop_id = $2 OR sh.home_shop_id = $2)`,
      [requestId, s.id],
    );
    if (!rows[0]) throw new AdminError({ code: "not_found" });
    return d.decideShiftCancel(c, requestId, v.id, approve, note);
  });

/** 未生效的申请撤回（本店是勤務店的） */
export const withdrawShiftAt = (v: SessionUser, s: ShopScope, shiftId: string) =>
  op(v, s, ["staff", "manager"], async (c) => {
    await assertShiftInScope(c, s, shiftId);
    await d.withdrawShiftRequest(c, shiftId);
  });

export const resubmitFrozenAt = (v: SessionUser, s: ShopScope, shiftId: string) =>
  op(v, s, ["staff", "manager"], async (c) => {
    await assertShiftInScope(c, s, shiftId);
    await d.resubmitFrozenShift(c, shiftId);
  });

/**
 * 请假/临时停工：按人生效于全店（她在所有店的未确认班次冻结、已有订单逐单生成待办）。
 * 由所属店的店员/店长登记〔推测〕。
 */
export const registerAbsenceAt = (
  v: SessionUser,
  s: ShopScope,
  a: {
    castId: string;
    kind: "leave" | "suspension";
    from: Date;
    to: Date;
    reason: string | null;
  },
) =>
  op(v, s, ["staff", "manager"], async (c) => {
    if (a.to.getTime() <= a.from.getTime())
      throw new AdminError({
        code: "invalid",
        message: "終了は開始より後にしてください。",
      });
    const { rows } = await c.query(`SELECT 1 FROM casts WHERE id = $1 AND home_shop_id = $2`, [a.castId, s.id]);
    if (!rows[0]) throw new AdminError({ code: "forbidden" });
    return d.registerAbsence(c, { ...a, createdBy: v.id });
  });

export const liftAbsenceAt = (v: SessionUser, s: ShopScope, absenceId: string) =>
  op(v, s, ["staff", "manager"], async (c) => {
    if (!isUuid(absenceId)) throw new AdminError({ code: "not_found" });
    const { rows } = await c.query(
      `SELECT 1 FROM cast_absences a JOIN casts c ON c.id = a.cast_id WHERE a.id = $1 AND c.home_shop_id = $2`,
      [absenceId, s.id],
    );
    if (!rows[0]) throw new AdminError({ code: "forbidden" });
    await d.liftAbsence(c, absenceId, v.id);
  });

export const closeFollowupAt = (v: SessionUser, s: ShopScope, taskId: number, note: string) =>
  op(v, s, ["staff", "manager"], async (c) => {
    if (!note.trim())
      throw new AdminError({
        code: "invalid",
        message: "対応内容を入力してください（例：お客様に連絡し日時変更）。",
      });
    const { rows } = await c.query(`SELECT 1 FROM booking_followup_tasks WHERE id = $1 AND shop_id = $2`, [taskId, s.id]);
    if (!rows[0]) throw new AdminError({ code: "not_found" });
    await d.closeFollowup(c, taskId, v.id, note.trim());
  });
