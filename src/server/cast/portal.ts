import type { PoolClient } from "pg";
import { query } from "../db";
import type { SessionUser } from "../authz";
import type { LineKind } from "../pricing/engine";
import type { BookingStatus } from "../booking/kernel";
import {
  call,
  requestShift,
  requestShiftCancel,
  respondToOuenShift,
  resubmitFrozenShift,
  withdrawShiftRequest,
} from "../dispatch/shifts";
import { businessDateOf } from "@/lib/time/tokyo";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { parseShiftInput, type ShiftInputError } from "./shift-input";

/**
 * 女孩端（计划书 §5.3）的数据访问。所有函数只对「本人」生效：
 *   - 读：按 viewer.castId 取数，不接受外部传入的女孩 id。
 *   - 写：先确认对象（班次/订单）属于本人，再调 dispatch / 0008 的数据库函数；不变量仍由数据库保证。
 * 女孩看不到客人电话、姓名、备注与客人历史（§4）；任务只给时间、店、コース・指名・オプション名、状态。
 */

export type CastViewer = SessionUser & { castId: string };

export const CAST_ERRORS = {
  FS100: "cast_paused",
  FS101: "not_own_booking",
  FS102: "not_declinable",
  FS103: "already_declined",
  FS104: "bad_resume_time",
} as const;
export type CastErrorCode = (typeof CAST_ERRORS)[keyof typeof CAST_ERRORS] | "not_own_shift" | ShiftInputError | "unknown_shop" | "objection_needs_note";

export class CastPortalError extends Error {
  constructor(readonly code: CastErrorCode) {
    super(code);
    this.name = "CastPortalError";
  }
}

async function castCall<T>(c: PoolClient, sql: string, params: unknown[]): Promise<T[]> {
  try {
    return (await c.query(sql, params)).rows as T[];
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code && code in CAST_ERRORS) throw new CastPortalError(CAST_ERRORS[code as keyof typeof CAST_ERRORS]);
    throw err;
  }
}

// ───────────────────────── 暂停接单 ─────────────────────────

export type PauseState = { paused: false } | { paused: true; since: Date; resumeAt: Date | null };

export async function getPauseState(castId: string): Promise<PauseState> {
  const [row] = await query<{ started_at: Date; resume_at: Date | null }>(
    `SELECT started_at, resume_at FROM cast_booking_pauses
      WHERE cast_id = $1 AND ended_at IS NULL AND (resume_at IS NULL OR resume_at > now())`,
    [castId],
  );
  return row ? { paused: true, since: row.started_at, resumeAt: row.resume_at } : { paused: false };
}

/** 暂停接单（已暂停则不变）。resumeAt 为空＝直到手动恢复。 */
export async function pauseAccepting(c: PoolClient, viewer: CastViewer, resumeAt: Date | null, reason: string | null = null) {
  await castCall(c, "SELECT cast_pause($1, $2, $3, $4)", [viewer.castId, viewer.id, resumeAt, reason]);
}

export async function resumeAccepting(c: PoolClient, viewer: CastViewer) {
  await castCall(c, "SELECT cast_resume($1, $2)", [viewer.castId, viewer.id]);
}

// ───────────────────────── 班表 ─────────────────────────

export type MyShift = {
  shiftId: string;
  shopId: string;
  shopName: string;
  homeShopName: string;
  dayCutoffHour: number;
  from: Date;
  to: Date;
  status: "requested" | "confirmed" | "rejected" | "cancelled" | "frozen";
  isOuen: boolean;
  /** 尚未生效时各侧审批进度（応援需两侧） */
  hostApproved: boolean;
  homeApproved: boolean;
  rejectedNote: string | null;
  castResponse: "pending" | "acknowledged" | "objected" | null;
  castResponseNote: string | null;
  /** 进行中的取消申请 */
  cancelPending: boolean;
  /** 该班次内本店已占用的时间段（只给时刻，不给任何订单内容） */
  booked: { from: Date; to: Date }[];
};

/** 本人在区间内的全部班次（跨店，含申请中/驳回/冻结/已取消），按开始时刻排序。 */
export async function listMySchedule(castId: string, from: Date, to: Date, locale: Locale = DEFAULT_LOCALE): Promise<MyShift[]> {
  const rows = await query<{
    id: string;
    shop_id: string;
    shop_name: string;
    home_shop_name: string;
    day_cutoff_hour: number;
    starts_at: Date;
    ends_at: Date;
    status: MyShift["status"];
    is_ouen: boolean;
    host_approved: boolean;
    home_approved: boolean;
    rejected_note: string | null;
    cast_response: MyShift["castResponse"];
    cast_response_note: string | null;
    cancel_pending: boolean;
    booked: { from: string; to: string }[];
  }>(
    `SELECT sh.id, sh.shop_id, fs_l10n(s.name, s.name_zh, $4) AS shop_name, fs_l10n(hs.name, hs.name_zh, $4) AS home_shop_name,
            s.day_cutoff_hour,
            lower(sh.period) AS starts_at, upper(sh.period) AS ends_at, sh.status, sh.is_ouen,
            sh.host_approved_at IS NOT NULL AS host_approved, sh.home_approved_at IS NOT NULL AS home_approved,
            sh.rejected_note, sh.cast_response, sh.cast_response_note,
            EXISTS (SELECT 1 FROM shift_cancel_requests r WHERE r.shift_id = sh.id AND r.status = 'pending') AS cancel_pending,
            coalesce((SELECT jsonb_agg(jsonb_build_object('from', b.starts_at, 'to', b.ends_at) ORDER BY b.starts_at)
                        FROM bookings b
                       WHERE b.cast_id = sh.cast_id AND b.shop_id = sh.shop_id AND booking_status_occupies(b.status)
                         AND tstzrange(b.starts_at, b.ends_at, '[)') && sh.period), '[]'::jsonb) AS booked
       FROM shifts sh
       JOIN shops s ON s.id = sh.shop_id
       JOIN shops hs ON hs.id = sh.home_shop_id
      WHERE sh.cast_id = $1 AND sh.period && tstzrange($2, $3, '[)')
      ORDER BY lower(sh.period), sh.created_at`,
    [castId, from, to, locale],
  );
  return rows.map((r) => ({
    shiftId: r.id,
    shopId: r.shop_id,
    shopName: r.shop_name,
    homeShopName: r.home_shop_name,
    dayCutoffHour: r.day_cutoff_hour,
    from: r.starts_at,
    to: r.ends_at,
    status: r.status,
    isOuen: r.is_ouen,
    hostApproved: r.host_approved,
    homeApproved: r.home_approved,
    rejectedNote: r.rejected_note,
    castResponse: r.cast_response,
    castResponseNote: r.cast_response_note,
    cancelPending: r.cancel_pending,
    booked: r.booked.map((b) => ({ from: new Date(b.from), to: new Date(b.to) })),
  }));
}

export type ShopChoice = { id: string; name: string; openMinute: number; closeMinute: number; dayCutoffHour: number; isHome: boolean };

/** 可申请出勤的店：本法人全部店（所属店以外＝応援申请，需两店店长确认）。所属店排第一。 */
export async function listShopChoices(viewer: CastViewer, locale: Locale = DEFAULT_LOCALE): Promise<ShopChoice[]> {
  const rows = await query<{
    id: string;
    name: string;
    open_minute: number;
    close_minute: number;
    day_cutoff_hour: number;
    is_home: boolean;
  }>(
    `SELECT s.id, fs_l10n(s.name, s.name_zh, $3) AS name, s.open_minute, s.close_minute, s.day_cutoff_hour, s.id = c.home_shop_id AS is_home
       FROM casts c JOIN shops s ON s.corporation_id = c.corporation_id
      WHERE c.id = $1 AND c.corporation_id = $2
      ORDER BY (s.id = c.home_shop_id) DESC, s.slug`,
    [viewer.castId, viewer.corporationId, locale],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    openMinute: r.open_minute,
    closeMinute: r.close_minute,
    dayCutoffHour: r.day_cutoff_hour,
    isHome: r.is_home,
  }));
}

/** 本人提交出勤申请（申请中；店长确认后才在客人端显示）。 */
export async function requestMyShift(
  c: PoolClient,
  viewer: CastViewer,
  input: { shopId: string; businessDate: string; start: string; end: string },
  now = new Date(),
): Promise<{ shiftId: string; isOuen: boolean }> {
  const shop = (await listShopChoices(viewer)).find((s) => s.id === input.shopId);
  if (!shop) throw new CastPortalError("unknown_shop");
  const parsed = parseShiftInput(input, shop, now, businessDateOf(now, shop.dayCutoffHour));
  if (!parsed.ok) throw new CastPortalError(parsed.error);
  return requestShift(c, {
    castId: viewer.castId,
    shopId: shop.id,
    startsAt: parsed.startsAt,
    endsAt: parsed.endsAt,
    enteredBy: viewer.id,
  });
}

/** 锁定并确认班次属于本人；不是本人的一律当作不存在。 */
async function lockOwnShift(c: PoolClient, viewer: CastViewer, shiftId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(shiftId)) throw new CastPortalError("not_own_shift");
  const rows = await call(c, "SELECT id FROM shifts WHERE id = $1 AND cast_id = $2 FOR UPDATE", [shiftId, viewer.castId]);
  if (rows.length === 0) throw new CastPortalError("not_own_shift");
}

/** 撤回尚未生效的申请（申请中/冻结）。 */
export async function withdrawMyShift(c: PoolClient, viewer: CastViewer, shiftId: string) {
  await lockOwnShift(c, viewer, shiftId);
  await withdrawShiftRequest(c, shiftId);
}

/** 请假解除后重新申请被冻结的班次。 */
export async function resubmitMyShift(c: PoolClient, viewer: CastViewer, shiftId: string) {
  await lockOwnShift(c, viewer, shiftId);
  await resubmitFrozenShift(c, shiftId);
}

/** 申请取消已生效的班次（走店长审批链；応援需两店）。 */
export async function requestMyShiftCancel(c: PoolClient, viewer: CastViewer, shiftId: string, reason: string) {
  await lockOwnShift(c, viewer, shiftId);
  return requestShiftCancel(c, shiftId, viewer.id, reason);
}

/** 対応援班次确认 / 提出异议。 */
export async function respondMyOuen(
  c: PoolClient,
  viewer: CastViewer,
  shiftId: string,
  response: "acknowledged" | "objected",
  note: string | null,
) {
  await lockOwnShift(c, viewer, shiftId);
  await respondToOuenShift(c, shiftId, viewer.castId, response, note);
}

// ───────────────────────── 当班任务 ─────────────────────────

/** 女孩端显示的订单状态：仮予約（未确认）不进任务列表——未确定不派遣（§0.4）。 */
export const TASK_STATUSES = ["confirmed", "dispatched", "in_service", "completed"] as const satisfies readonly BookingStatus[];

export type MyTask = {
  bookingId: string;
  bookingNo: number;
  shopName: string;
  isOuen: boolean;
  status: (typeof TASK_STATUSES)[number];
  startsAt: Date;
  endsAt: Date;
  /** 无店舗型的派遣エリア名（店舗型为 null）。不含地址 */
  areaName: string | null;
  lines: { kind: LineKind; label: string }[];
  declined: { reasonKind: "safety" | "health" | "other"; at: Date } | null;
};

/** 本人某营业日的任务（跨店；每店按自己的切换时刻划营业日）。 */
export async function listMyTasks(castId: string, businessDate: string, locale: Locale = DEFAULT_LOCALE): Promise<MyTask[]> {
  const rows = await query<{
    id: string;
    booking_no: string;
    shop_name: string;
    is_ouen: boolean;
    status: MyTask["status"];
    starts_at: Date;
    ends_at: Date;
    area_name: string | null;
    lines: MyTask["lines"];
    decline_kind: "safety" | "health" | "other" | null;
    declined_at: Date | null;
  }>(
    `SELECT b.id, b.booking_no, fs_l10n(s.name, s.name_zh, $4) AS shop_name, b.is_ouen, b.status, b.starts_at, b.ends_at,
            fs_l10n(a.name, a.name_zh, $4) AS area_name,
            (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', l->>'kind', 'label', fs_l10n(l->>'label', l->>'labelZh', $4))), '[]'::jsonb)
               FROM jsonb_array_elements(q.lines) l
              WHERE l->>'kind' IN ('course', 'nomination', 'cast_fee', 'option', 'extension')) AS lines,
            d.reason_kind AS decline_kind, d.declined_at
       FROM bookings b
       JOIN shops s ON s.id = b.shop_id
       JOIN price_quotes q ON q.id = b.price_quote_id
       LEFT JOIN shop_dispatch_areas a ON a.id = b.dispatch_area_id
       LEFT JOIN cast_task_declines d ON d.booking_id = b.id
      WHERE b.cast_id = $1 AND b.status = ANY($3::booking_status[])
        AND b.starts_at >= ($2::date + make_interval(hours => s.day_cutoff_hour)) AT TIME ZONE 'Asia/Tokyo'
        AND b.starts_at <  ($2::date + 1 + make_interval(hours => s.day_cutoff_hour)) AT TIME ZONE 'Asia/Tokyo'
      ORDER BY b.starts_at`,
    [castId, businessDate, TASK_STATUSES, locale],
  );
  return rows.map((r) => ({
    bookingId: r.id,
    bookingNo: Number(r.booking_no),
    shopName: r.shop_name,
    isOuen: r.is_ouen,
    status: r.status,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    areaName: r.area_name,
    lines: r.lines,
    declined: r.decline_kind && r.declined_at ? { reasonKind: r.decline_kind, at: r.declined_at } : null,
  }));
}

/** 辞退自己的一单（安全上の理由など）：给勤務店店员生成待办，订单状态由店员处理。 */
export async function declineMyTask(
  c: PoolClient,
  viewer: CastViewer,
  bookingId: string,
  reasonKind: "safety" | "health" | "other",
  note: string | null,
): Promise<number> {
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) throw new CastPortalError("not_own_booking");
  const [row] = await castCall<{ id: string }>(c, "SELECT cast_decline_task($1, $2, $3, $4, $5) AS id", [
    bookingId,
    viewer.castId,
    viewer.id,
    reasonKind,
    note,
  ]);
  return Number(row.id);
}

// ───────────────────────── お知らせ（§8：任务与班次变更在女孩端内通知） ─────────────────────────

export type Notice =
  | { kind: "booking"; at: Date; bookingNo: number; shopName: string; startsAt: Date; toStatus: BookingStatus | null; event: string }
  | { kind: "shift"; at: Date; shopName: string; from: Date; event: "confirmed" | "rejected" | "cancelled" | "frozen" | "cancel_rejected" };

/** 最近的变更（订单状态/改期、班次生效/驳回/取消/冻结），新的在前。只含时刻、店名与状态。 */
export async function listMyNotices(castId: string, since: Date, locale: Locale = DEFAULT_LOCALE, limit = 20): Promise<Notice[]> {
  const bookingRows = await query<{
    at: Date;
    booking_no: string;
    shop_name: string;
    starts_at: Date;
    to_status: BookingStatus | null;
    kind: string;
  }>(
    `SELECT e.at, b.booking_no, fs_l10n(s.name, s.name_zh, $4) AS shop_name, b.starts_at, e.to_status, e.kind
       FROM booking_events e JOIN bookings b ON b.id = e.booking_id JOIN shops s ON s.id = b.shop_id
      WHERE b.cast_id = $1 AND e.at >= $2
        AND (e.kind = 'reschedule' OR e.to_status IN ('confirmed', 'dispatched', 'cancelled_by_customer',
             'cancelled_by_store', 'rejected', 'no_show'))
      ORDER BY e.at DESC LIMIT $3`,
    [castId, since, limit, locale],
  );
  const shiftRows = await query<{ at: Date; shop_name: string; starts_at: Date; event: "confirmed" | "rejected" | "cancelled" | "frozen" | "cancel_rejected" }>(
    `SELECT x.at, fs_l10n(s.name, s.name_zh, $4) AS shop_name, lower(sh.period) AS starts_at, x.event
       FROM shifts sh JOIN shops s ON s.id = sh.shop_id
       CROSS JOIN LATERAL (
         SELECT greatest(sh.host_approved_at, sh.home_approved_at) AS at, 'confirmed' AS event
          WHERE sh.status = 'confirmed' AND greatest(sh.host_approved_at, sh.home_approved_at) > sh.created_at
         UNION ALL SELECT sh.rejected_at, 'rejected' WHERE sh.status = 'rejected'
         UNION ALL SELECT r.host_approved_at, 'cancelled' FROM shift_cancel_requests r
                    WHERE r.shift_id = sh.id AND r.status = 'approved'
         UNION ALL SELECT r.rejected_at, 'cancel_rejected' FROM shift_cancel_requests r
                    WHERE r.shift_id = sh.id AND r.status = 'rejected'
         UNION ALL SELECT a.created_at, 'frozen' FROM cast_absences a
                    WHERE sh.status = 'frozen' AND a.cast_id = sh.cast_id AND a.period && sh.period
       ) x
      WHERE sh.cast_id = $1 AND x.at >= $2
      ORDER BY x.at DESC LIMIT $3`,
    [castId, since, limit, locale],
  );
  const notices: Notice[] = [
    ...bookingRows.map((r) => ({
      kind: "booking" as const,
      at: r.at,
      bookingNo: Number(r.booking_no),
      shopName: r.shop_name,
      startsAt: r.starts_at,
      toStatus: r.to_status,
      event: r.kind,
    })),
    ...shiftRows.map((r) => ({ kind: "shift" as const, at: r.at, shopName: r.shop_name, from: r.starts_at, event: r.event })),
  ];
  return notices.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}

// ───────────────────────── 报酬 ─────────────────────────

export type MyContract = {
  version: number;
  effectiveFrom: Date;
  rules: { lineKind: LineKind; rateBp: number; fixedYen: number }[];
} | null;

/** 现在生效的本人合同（バック口径）。 */
export async function getMyContract(castId: string): Promise<MyContract> {
  const [row] = await query<{
    version: number;
    effective_from: Date;
    rules: { lineKind: LineKind; rateBp: number; fixedYen: number }[];
  }>(
    `SELECT k.version, k.effective_from,
            coalesce((SELECT jsonb_agg(jsonb_build_object('lineKind', r.line_kind, 'rateBp', r.rate_bp, 'fixedYen', r.fixed_yen)
                                       ORDER BY r.line_kind)
                        FROM cast_contract_rules r WHERE r.contract_id = k.id), '[]'::jsonb) AS rules
       FROM cast_contracts k
      WHERE k.cast_id = $1 AND k.effective_from <= now()
      ORDER BY k.effective_from DESC, k.version DESC LIMIT 1`,
    [castId],
  );
  return row ? { version: row.version, effectiveFrom: row.effective_from, rules: row.rules } : null;
}


// ───────────── 公开资料（修改走 content/submissions.ts 的审核流程） ─────────────

export type MyProfile = {
  stageName: string;
  age: number | null;
  heightCm: number | null;
  catchCopy: string | null;
  profilePublic: boolean;
};

/** 本人当前的公开资料（只读；修改申请见 submitProfileChange） */
export async function getMyProfile(castId: string): Promise<MyProfile | null> {
  const [r] = await query<{
    stage_name: string;
    age: number | null;
    height_cm: number | null;
    catch_copy: string | null;
    profile_public: boolean;
  }>(`SELECT stage_name, age, height_cm, catch_copy, profile_public FROM casts WHERE id = $1`, [castId]);
  if (!r) return null;
  return { stageName: r.stage_name, age: r.age, heightCm: r.height_cm, catchCopy: r.catch_copy, profilePublic: r.profile_public };
}

// ───────────── 应用内提醒（女孩端 PWA；不接推送服务，页面打开时轮询） ─────────────

export type MyAlertState = {
  /** 今后 14 天内已确定的任务（只有 id 与时刻，无客人信息） */
  tasks: { bookingId: string; startsAt: Date }[];
  /** 等待本人回答的応援班次 */
  ouenPending: { shiftId: string; from: Date }[];
};

/** 提醒用的最小数据：客户端拿 id 集合与上次比较，新出现的就提醒。 */
export async function getMyAlertState(castId: string, now = new Date()): Promise<MyAlertState> {
  const [tasks, ouen] = await Promise.all([
    query<{ id: string; starts_at: Date }>(
      `SELECT b.id, b.starts_at FROM bookings b
        WHERE b.cast_id = $1 AND b.status = ANY($2::booking_status[])
          AND b.ends_at > $3 AND b.starts_at < $3 + interval '14 days'
          AND NOT EXISTS (SELECT 1 FROM cast_task_declines d WHERE d.booking_id = b.id)
        ORDER BY b.starts_at LIMIT 100`,
      [castId, ["confirmed", "dispatched"], now],
    ),
    query<{ id: string; starts_at: Date }>(
      `SELECT sh.id, lower(sh.period) AS starts_at FROM shifts sh
        WHERE sh.cast_id = $1 AND sh.cast_response = 'pending' AND sh.status IN ('requested', 'confirmed')
          AND upper(sh.period) > $2
        ORDER BY lower(sh.period) LIMIT 50`,
      [castId, now],
    ),
  ]);
  return {
    tasks: tasks.map((r) => ({ bookingId: r.id, startsAt: r.starts_at })),
    ouenPending: ouen.map((r) => ({ shiftId: r.id, from: r.starts_at })),
  };
}
