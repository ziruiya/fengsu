import { query, withTransaction } from "../db";
import { hasRole, type SessionUser } from "../authz";

/**
 * 本部用店间分账报表（计划书 §15.4；docs/cross-shop-dispatch.md §报表）。
 *   - 结算矩阵：所属店 × 勤務店 的单数、营收（记勤務店）、バック合计——读 report_inter_shop_matrix（结算分录，含冲正）
 *   - 応援出勤：所属店 × 勤務店 的出勤人次与人数（期间内去重）——与 report_ouen_attendance 同口径
 * 画面只给本部（hq）与财务（finance）；CSV 导出是单独授权（只给 finance），每次导出写 audit_logs。
 * 是否真的做店间分账由客户拍板（§12）；这里只把数据留全。
 */

export const REPORT_VIEW_ROLES = ["hq", "finance"] as const;
export const REPORT_EXPORT_ROLES = ["finance"] as const;

export const canViewInterShopReport = (u: SessionUser) => hasRole(u, REPORT_VIEW_ROLES);
export const canExportInterShopReport = (u: SessionUser) => hasRole(u, REPORT_EXPORT_ROLES);

export type ShopRef = { id: string; name: string; nameZh?: string | null; slug: string };

export type InterShopRow = {
  homeShopId: string;
  workingShopId: string;
  /** 所属店 = 勤務店：本店女孩在本店接的单（对照用） */
  isOuen: boolean;
  bookings: number;
  revenueYen: number;
  backYen: number;
  ouenShifts: number;
  ouenCasts: number;
};

export type InterShopReport = {
  from: string;
  to: string;
  shops: ShopRef[];
  rows: InterShopRow[];
  totals: { ouenBookings: number; ouenRevenueYen: number; ouenBackYen: number; ouenShifts: number };
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_RANGE_DAYS = 366;

export function validRange(from: string, to: string): boolean {
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return false;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) && a <= b && (b - a) / 86_400_000 < MAX_RANGE_DAYS;
}

/** 无权或日期不合法返回 null */
export async function getInterShopReport(viewer: SessionUser, from: string, to: string): Promise<InterShopReport | null> {
  if (!canViewInterShopReport(viewer) || !validRange(from, to)) return null;
  const shops = await query<ShopRef>(
    `SELECT id, name, name_zh AS "nameZh", slug FROM shops WHERE corporation_id = $1 ORDER BY slug`,
    [viewer.corporationId],
  );
  const raw = await query<{
    home_shop_id: string;
    working_shop_id: string;
    bookings: number;
    revenue_yen: string;
    back_yen: string;
    ouen_shifts: number;
    ouen_casts: number;
  }>(
    `WITH m AS (
       SELECT home_shop_id, working_shop_id, sum(bookings)::int AS bookings,
              sum(revenue_yen) AS revenue_yen, coalesce(sum(back_yen), 0) AS back_yen
         FROM report_inter_shop_matrix WHERE business_date BETWEEN $2::date AND $3::date
        GROUP BY 1, 2
     ), a AS (
       -- 与 report_ouen_attendance 同口径（勤務店营业日、已确认的応援班次），但人数按整个期间去重
       SELECT sh.home_shop_id, sh.shop_id AS working_shop_id, count(*)::int AS shifts, count(DISTINCT sh.cast_id)::int AS casts
         FROM shifts sh JOIN shops s ON s.id = sh.shop_id
        WHERE sh.is_ouen AND sh.status = 'confirmed'
          AND (fs_business_day_start(lower(sh.period), s.day_cutoff_hour) AT TIME ZONE 'Asia/Tokyo')::date
              BETWEEN $2::date AND $3::date
        GROUP BY 1, 2
     )
     SELECT coalesce(m.home_shop_id, a.home_shop_id) AS home_shop_id,
            coalesce(m.working_shop_id, a.working_shop_id) AS working_shop_id,
            coalesce(m.bookings, 0) AS bookings, coalesce(m.revenue_yen, 0) AS revenue_yen,
            coalesce(m.back_yen, 0) AS back_yen, coalesce(a.shifts, 0) AS ouen_shifts, coalesce(a.casts, 0) AS ouen_casts
       FROM m FULL JOIN a ON a.home_shop_id = m.home_shop_id AND a.working_shop_id = m.working_shop_id
       JOIN shops hs ON hs.id = coalesce(m.home_shop_id, a.home_shop_id)
       JOIN shops ws ON ws.id = coalesce(m.working_shop_id, a.working_shop_id)
      WHERE hs.corporation_id = $1 AND ws.corporation_id = $1
      ORDER BY hs.slug, ws.slug`,
    [viewer.corporationId, from, to],
  );
  const rows: InterShopRow[] = raw.map((r) => ({
    homeShopId: r.home_shop_id,
    workingShopId: r.working_shop_id,
    isOuen: r.home_shop_id !== r.working_shop_id,
    bookings: r.bookings,
    revenueYen: Number(r.revenue_yen),
    backYen: Number(r.back_yen),
    ouenShifts: r.ouen_shifts,
    ouenCasts: r.ouen_casts,
  }));
  const ouen = rows.filter((r) => r.isOuen);
  return {
    from,
    to,
    shops,
    rows,
    totals: {
      ouenBookings: ouen.reduce((n, r) => n + r.bookings, 0),
      ouenRevenueYen: ouen.reduce((n, r) => n + r.revenueYen, 0),
      ouenBackYen: ouen.reduce((n, r) => n + r.backYen, 0),
      ouenShifts: ouen.reduce((n, r) => n + r.ouenShifts, 0),
    },
  };
}

const csvCell = (v: string | number) => {
  const s = String(v);
  // 公式注入防护：以 = + - @ 开头的文本前置单引号
  const safe = /^[=+\-@\t\r]/.test(s) && typeof v === "string" ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function interShopReportCsv(r: InterShopReport): string {
  const name = new Map(r.shops.map((s) => [s.id, s.name]));
  const lines = [
    ["期間開始", "期間終了", "所属店", "勤務店", "区分", "件数", "売上(円)", "バック(円)", "応援出勤(回)", "応援人数"],
    ...r.rows.map((x) => [
      r.from,
      r.to,
      name.get(x.homeShopId) ?? x.homeShopId,
      name.get(x.workingShopId) ?? x.workingShopId,
      x.isOuen ? "応援" : "自店",
      x.bookings,
      x.revenueYen,
      x.backYen,
      x.ouenShifts,
      x.ouenCasts,
    ]),
  ];
  // Excel で文字化けしないよう BOM 付き UTF-8、CRLF
  return "﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** CSV 导出：仅财务（finance）；导出内容不含个人信息，但每次仍写审计（§10 导出单独授权并留痕） */
export async function exportInterShopReportCsv(viewer: SessionUser, from: string, to: string): Promise<string | null> {
  if (!canExportInterShopReport(viewer)) return null;
  const report = await getInterShopReport(viewer, from, to);
  if (!report) return null;
  await withTransaction(async (c) => {
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, detail)
       VALUES ($1, 'report.inter_shop.export', 'report', 'inter_shop', $2)`,
      [viewer.id, JSON.stringify({ from, to, rows: report.rows.length })],
    );
  });
  return interShopReportCsv(report);
}
