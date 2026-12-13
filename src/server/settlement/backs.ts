import type { PoolClient } from "pg";
import { query } from "../db";
import { backDetailShopIds, hasRole, type SessionUser } from "../authz";
import { canReviewBacks } from "./back-reviews";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";

/**
 * バック（女孩本人报酬）明细——本部・经理用（计划书 §7.5、§15.4）。
 * 数据源是 booking_settlements（对応完了时数据库自动计提：营收记勤務店、バック按服务开始时生效的本人合同）。
 * 本模块只读汇总，外加一个「补算」：合同事后补登后，把「合同未登録で未計算」的计提冲正并重新计提
 * （分录只追加，不改写历史）。
 * 本部与经理看本法人；店铺角色只看本店女孩在本店的分录。
 */

export const canViewBacks = (u: SessionUser) => hasRole(u, ["hq", "finance"]) || backDetailShopIds(u).length > 0;
/** CSV 导出只给经理（与店间分账报表同口径），导出留痕 */
export const canExportBacks = (u: SessionUser) => hasRole(u, ["finance"]);

export const MAX_RANGE_DAYS = 366;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validRange(from: string, to: string): boolean {
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return false;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) && from >= "0001-01-01"
    && new Date(a).toISOString().slice(0, 10) === from && new Date(b).toISOString().slice(0, 10) === to
    && a <= b && (b - a) / 86400000 < MAX_RANGE_DAYS;
}

export type CastBackSummary = {
  castId: string;
  stageName: string;
  homeShopName: string;
  /** 净件数（冲正抵消） */
  bookings: number;
  ouenBookings: number;
  revenueYen: number;
  backYen: number;
  /** 有效计提中「没有合同、バック未计算」的件数 */
  pending: number;
};

/** 期间内（勤務店营业日）按女孩汇总。本法人全部女孩中有分录的人。 */
export async function listCastBackSummary(
  viewer: SessionUser,
  from: string,
  to: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<CastBackSummary[] | null> {
  if (!canViewBacks(viewer) || !validRange(from, to)) return null;
  const shopIds = hasRole(viewer, ["hq", "finance"]) ? null : backDetailShopIds(viewer);
  const rows = await query<{
    cast_id: string;
    stage_name: string;
    home_shop_name: string;
    bookings: number;
    ouen_bookings: number;
    revenue_yen: string;
    back_yen: string;
    pending: number;
  }>(
    `WITH live AS (
       -- 有效计提：没有被冲正的 accrual
       SELECT a.* FROM booking_settlements a
        WHERE a.entry_kind = 'accrual'
          AND NOT EXISTS (SELECT 1 FROM booking_settlements r WHERE r.reverses_id = a.id)
     )
     SELECT c.id AS cast_id, c.stage_name,
            fs_l10n(hs.name, hs.name_zh, $4) AS home_shop_name,
            sum(CASE st.entry_kind WHEN 'accrual' THEN 1 ELSE -1 END)::int AS bookings,
            sum(CASE WHEN st.is_ouen THEN CASE st.entry_kind WHEN 'accrual' THEN 1 ELSE -1 END ELSE 0 END)::int AS ouen_bookings,
            sum(st.revenue_yen)::bigint AS revenue_yen,
            coalesce(sum(st.back_yen), 0)::bigint AS back_yen,
            (SELECT count(*)::int FROM live l
              WHERE l.cast_id = c.id AND l.back_yen IS NULL AND l.business_date BETWEEN $2::date AND $3::date
                AND ($5::uuid[] IS NULL OR (l.working_shop_id = c.home_shop_id AND l.home_shop_id = c.home_shop_id))) AS pending
       FROM booking_settlements st
       JOIN casts c ON c.id = st.cast_id
       JOIN shops hs ON hs.id = c.home_shop_id
      WHERE c.corporation_id = $1 AND st.business_date BETWEEN $2::date AND $3::date
        AND ($5::uuid[] IS NULL OR (c.home_shop_id = ANY($5) AND st.working_shop_id = c.home_shop_id AND st.home_shop_id = c.home_shop_id))
      GROUP BY c.id, c.stage_name, hs.name, hs.name_zh, c.sort
      ORDER BY hs.name, c.sort, c.stage_name`,
    [viewer.corporationId, from, to, locale, shopIds],
  );
  return rows.map((r) => ({
    castId: r.cast_id,
    stageName: r.stage_name,
    homeShopName: r.home_shop_name,
    bookings: r.bookings,
    ouenBookings: r.ouen_bookings,
    revenueYen: Number(r.revenue_yen),
    backYen: Number(r.back_yen),
    pending: r.pending,
  }));
}

/**
 * 补算：期间内「无合同未计算」的有效计提，若现在已有覆盖该单服务开始时刻的合同，则冲正并重新计提。
 * 返回补算件数。仍无合同的单保持原样（下次再补）。
 */
export async function recomputePendingBacks(
  c: PoolClient,
  viewer: SessionUser,
  from: string,
  to: string,
): Promise<number> {
  if (!canReviewBacks(viewer)) throw new Error("forbidden");
  if (!validRange(from, to)) throw new RangeError("bad range");
  await c.query("SELECT fs_set_actor($1, 'staff', 'system')", [viewer.id]);
  const { rows } = await c.query<{ id: string; contract_id: string }>(
    `SELECT a.id, k.id AS contract_id
       FROM booking_settlements a
       JOIN casts ca ON ca.id = a.cast_id
       JOIN bookings b ON b.id = a.booking_id
       JOIN LATERAL (
         SELECT id FROM cast_contracts WHERE cast_id = a.cast_id AND effective_from <= b.starts_at
          ORDER BY effective_from DESC, version DESC LIMIT 1
       ) k ON true
      WHERE ca.corporation_id = $1 AND a.entry_kind = 'accrual' AND a.back_yen IS NULL AND b.status = 'completed'
        AND a.business_date BETWEEN $2::date AND $3::date
        AND NOT EXISTS (SELECT 1 FROM booking_settlements r WHERE r.reverses_id = a.id)
      ORDER BY b.id
      FOR UPDATE OF b`,
    [viewer.corporationId, from, to],
  );
  const corrected: { accrualId: string; reversalId: string; replacementId: string }[] = [];
  const reason = "契約登録後の再計算 / 补登合同后重算";
  for (const row of rows) {
    // 等待订单锁期间可能已有另一事务补算；在新的语句快照中重查。
    const { rowCount } = await c.query("SELECT 1 FROM booking_settlements WHERE reverses_id = $1", [row.id]);
    if (rowCount) continue;
    const { rows: [reversal] } = await c.query<{ id: string }>("SELECT settlement_reverse($1, $2) AS id", [row.id, reason]);
    // 沿用原报价、营业日与门店快照，避免事后修改切日时刻影响归属。
    const { rows: [replacement] } = await c.query<{ id: string }>(
      `INSERT INTO booking_settlements (booking_id, entry_kind, business_date, working_shop_id, home_shop_id, cast_id,
                                        price_quote_id, revenue_yen, contract_id, back_yen, back_lines, note, created_by)
       SELECT a.booking_id, 'accrual', a.business_date, a.working_shop_id, a.home_shop_id, a.cast_id,
              a.price_quote_id, a.revenue_yen, $2, f.back_yen, f.back_lines, $3, $4
         FROM booking_settlements a JOIN price_quotes q ON q.id = a.price_quote_id
         CROSS JOIN LATERAL fs_compute_back($2, q.lines) f
        WHERE a.id = $1 RETURNING id`,
      [row.id, row.contract_id, reason, viewer.id],
    );
    corrected.push({ accrualId: row.id, reversalId: reversal.id, replacementId: replacement.id });
  }
  if (corrected.length) {
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, detail)
       VALUES ($1, 'settlement.back_recompute', 'report', 'backs', $2)`,
      [viewer.id, JSON.stringify({ from, to, count: corrected.length, reason, entries: corrected })],
    );
  }
  return corrected.length;
}

/** CSV（经理导出）：女孩×期间汇总。导出留痕。金额为整数円。 */
export async function exportBacksCsv(viewer: SessionUser, from: string, to: string, locale: Locale): Promise<string | null> {
  if (!canExportBacks(viewer) || !validRange(from, to)) return null;
  const rows = (await listCastBackSummary(viewer, from, to, locale))!;
  await query(
    `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, detail)
     VALUES ($1, 'report.backs.export', 'report', 'backs', $2)`,
    [viewer.id, JSON.stringify({ from, to, rows: rows.length })],
  );
  const esc = (v: string | number) => {
    const s = String(v);
    // CSV 注入防护：以 = + - @ 开头的文本前加 '
    const safe = /^[=+\-@\t\r]/.test(s) && typeof v === "string" ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = ["cast_id", "stage_name", "home_shop", "bookings", "ouen_bookings", "revenue_yen", "back_yen", "pending"];
  const lines = rows.map((r) =>
    [r.castId, r.stageName, r.homeShopName, r.bookings, r.ouenBookings, r.revenueYen, r.backYen, r.pending].map(esc).join(","),
  );
  return [`# ${from}..${to}`, header.join(","), ...lines].join("\r\n") + "\r\n";
}
