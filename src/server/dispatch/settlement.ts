import type { PoolClient } from "pg";
import { query } from "../db";
import { backDetailShopIds, canAccessShop, hasRole, type SessionUser } from "../authz";
import type { BackReviewStatus } from "../settlement/back-reviews";
import type { LineKind } from "../pricing/engine";
import { call } from "./shifts";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";

/**
 * 营收、バック、店间分账（计划书 §15.4、§7.5）与受入店的可见范围（§15.5 权限）。
 *   - 订单完了时数据库自动写结算分录（booking_settlements）：营收记勤務店，所属店取订单上的快照，
 *     バック按服务开始时生效的本人合同（cast_contracts）计算，不因応援换店换公式。
 *   - 已结算的单不改写：冲正（反向分录）后可重新计提。
 *   - 读取一律带查看者：受入店只看本店的单；バック明细跨店只给本人、本部、经理。
 */

// ───────────────────────── 合同（バック口径） ─────────────────────────

export type ContractRule = { lineKind: LineKind; rateBp?: number; fixedYen?: number };

/** 登记女孩本人合同的新版本（只追加；从 effectiveFrom 起对新完了的单生效）。返回合同 id。 */
export async function addCastContract(
  c: PoolClient,
  castId: string,
  effectiveFrom: Date,
  rules: ContractRule[],
  opts: { note?: string | null; createdBy?: string | null } = {},
): Promise<string> {
  const [row] = await call<{ id: string }>(
    c,
    `INSERT INTO cast_contracts (cast_id, version, effective_from, note, created_by)
     SELECT $1, coalesce(max(version), 0) + 1, $2, $3, $4 FROM cast_contracts WHERE cast_id = $1
     RETURNING id`,
    [castId, effectiveFrom, opts.note ?? null, opts.createdBy ?? null],
  );
  for (const r of rules) {
    await call(c, `INSERT INTO cast_contract_rules (contract_id, line_kind, rate_bp, fixed_yen) VALUES ($1,$2,$3,$4)`, [
      row.id,
      r.lineKind,
      r.rateBp ?? 0,
      r.fixedYen ?? 0,
    ]);
  }
  return row.id;
}

/** 冲正一条计提（写反向分录，原分录不动）。返回冲正分录 id。 */
export async function reverseSettlement(c: PoolClient, settlementId: number, note: string): Promise<number> {
  const [row] = await call<{ id: string }>(c, "SELECT settlement_reverse($1, $2) AS id", [settlementId, note]);
  return Number(row.id);
}

/** 对已完了且没有有效计提的单重新计提（如冲正后、事后补登合同）。已有有效计提时返回 null。 */
export async function accrueSettlement(c: PoolClient, bookingId: string): Promise<number | null> {
  const [row] = await call<{ id: string | null }>(c, "SELECT settlement_accrue($1) AS id", [bookingId]);
  return row.id === null ? null : Number(row.id);
}

// ───────────────────────── 读取（带查看者权限） ─────────────────────────

const REPORT_ROLES = ["manager", "hq", "finance"] as const;

export type BackStatementLine = {
  settlementId: number;
  entryKind: "accrual" | "reversal";
  bookingId: string;
  reviewStatus: BackReviewStatus;
  businessDate: string;
  workingShopName: string;
  isOuen: boolean;
  revenueYen: number;
  backYen: number | null;
  /** labelZh：快照里的中文名（旧数据没有）。显示用 lineLabel(line, locale) */
  lines: { kind: LineKind | "adjustment"; label: string; labelZh?: string; amountYen: number; backYen: number }[];
};

/**
 * 某女孩的バック明细。本人、本部和经理可跨店查看；店铺角色只看本店女孩在本店的分录。
 */
export async function getCastBackStatement(
  viewer: SessionUser,
  castId: string,
  fromDate: string,
  toDate: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<BackStatementLine[] | null> {
  const self = viewer.castId === castId && hasRole(viewer, ["cast"]);
  const shopIds = self || hasRole(viewer, ["hq", "finance"]) ? null : backDetailShopIds(viewer);
  if (shopIds?.length === 0) return null;
  const rows = await query<{
    id: string;
    entry_kind: BackStatementLine["entryKind"];
    review_status: BackReviewStatus;
    booking_id: string;
    business_date: string;
    shop_name: string;
    is_ouen: boolean;
    revenue_yen: number;
    back_yen: number | null;
    back_lines: BackStatementLine["lines"];
  }>(
    `SELECT st.id, st.entry_kind, st.booking_id, to_char(st.business_date, 'YYYY-MM-DD') AS business_date,
            fs_l10n(s.name, s.name_zh, $5) AS shop_name, st.is_ouen, st.revenue_yen, st.back_yen, st.back_lines,
            CASE WHEN r.locked_at IS NOT NULL THEN 'settled'
                 WHEN r.reviewed_at IS NOT NULL THEN 'reviewed' ELSE 'pending' END AS review_status
       FROM booking_settlements st
       JOIN shops s ON s.id = st.working_shop_id
       JOIN casts c ON c.id = st.cast_id
       JOIN back_review_entries e ON e.settlement_id = st.id
       JOIN back_reviews r ON r.id = e.review_id
      WHERE st.cast_id = $1 AND c.corporation_id = $2 AND st.business_date BETWEEN $3::date AND $4::date
        AND ($6::uuid[] IS NULL OR (c.home_shop_id = ANY($6) AND st.working_shop_id = c.home_shop_id AND st.home_shop_id = c.home_shop_id))
      ORDER BY st.business_date, st.id`,
    [castId, viewer.corporationId, fromDate, toDate, locale, shopIds],
  );
  if (shopIds && rows.length === 0) return null;
  return rows.map((r) => ({
    reviewStatus: r.review_status,
    settlementId: Number(r.id),
    entryKind: r.entry_kind,
    bookingId: r.booking_id,
    businessDate: r.business_date,
    workingShopName: r.shop_name,
    isOuen: r.is_ouen,
    revenueYen: r.revenue_yen,
    backYen: r.back_yen,
    lines: r.back_lines,
  }));
}

export type ShopDailyRow = {
  businessDate: string;
  bookings: number;
  ouenBookings: number;
  revenueYen: number;
  backYen: number | null;
  backPending: number;
};

/** 勤務店日报（営收归勤務店）。店长看本店，本部/经理看本法人任一店；无权返回 null。 */
export async function getShopDailyReport(
  viewer: SessionUser,
  shop: { id: string; corporationId: string },
  fromDate: string,
  toDate: string,
): Promise<ShopDailyRow[] | null> {
  if (!canAccessShop(viewer, shop, REPORT_ROLES)) return null;
  const rows = await query<{
    business_date: string;
    bookings: number;
    ouen_bookings: number;
    revenue_yen: string;
    back_yen: string | null;
    back_pending: number;
  }>(
    `SELECT to_char(business_date, 'YYYY-MM-DD') AS business_date, bookings, ouen_bookings, revenue_yen, back_yen, back_pending
       FROM report_shop_daily WHERE shop_id = $1 AND business_date BETWEEN $2::date AND $3::date
      ORDER BY business_date`,
    [shop.id, fromDate, toDate],
  );
  return rows.map((r) => ({
    businessDate: r.business_date,
    bookings: r.bookings,
    ouenBookings: r.ouen_bookings,
    revenueYen: Number(r.revenue_yen),
    backYen: r.back_yen === null ? null : Number(r.back_yen),
    backPending: r.back_pending,
  }));
}

export type OuenOutRow = { businessDate: string; workingShopId: string; workingShopName: string; shifts: number; casts: number; bookings: number };

/**
 * 所属店视角：本店女孩去别店応援的人次与单数（§15.6 ③「所属店报表能单独查到応援人次」）。
 * 只给出勤人次与单数，不含受入店的营收明细。
 */
export async function getOuenOutReport(
  viewer: SessionUser,
  homeShop: { id: string; corporationId: string },
  fromDate: string,
  toDate: string,
): Promise<OuenOutRow[] | null> {
  if (!canAccessShop(viewer, homeShop, REPORT_ROLES)) return null;
  const rows = await query<{
    business_date: string;
    working_shop_id: string;
    name: string;
    shifts: number;
    casts: number;
    bookings: number;
  }>(
    `SELECT to_char(a.business_date, 'YYYY-MM-DD') AS business_date, a.working_shop_id, s.name, a.shifts, a.casts,
            coalesce(m.bookings, 0) AS bookings
       FROM report_ouen_attendance a
       JOIN shops s ON s.id = a.working_shop_id
       LEFT JOIN report_inter_shop_matrix m
         ON m.home_shop_id = a.home_shop_id AND m.working_shop_id = a.working_shop_id AND m.business_date = a.business_date
      WHERE a.home_shop_id = $1 AND a.business_date BETWEEN $2::date AND $3::date
      ORDER BY a.business_date, s.slug`,
    [homeShop.id, fromDate, toDate],
  );
  return rows.map((r) => ({
    businessDate: r.business_date,
    workingShopId: r.working_shop_id,
    workingShopName: r.name,
    shifts: r.shifts,
    casts: r.casts,
    bookings: r.bookings,
  }));
}

export type InterShopCell = {
  homeShopId: string;
  workingShopId: string;
  bookings: number;
  revenueYen: number;
  backYen: number | null;
};

/** 店间结算矩阵（所属店 × 勤務店）。只给本部/经理；是否真分账由客户拍板，数据先留全。 */
export async function getInterShopMatrix(viewer: SessionUser, fromDate: string, toDate: string): Promise<InterShopCell[] | null> {
  if (!hasRole(viewer, ["hq", "finance"])) return null;
  const rows = await query<{
    home_shop_id: string;
    working_shop_id: string;
    bookings: number;
    revenue_yen: string;
    back_yen: string | null;
  }>(
    `SELECT m.home_shop_id, m.working_shop_id, sum(m.bookings)::int AS bookings, sum(m.revenue_yen) AS revenue_yen,
            sum(m.back_yen) AS back_yen
       FROM report_inter_shop_matrix m JOIN shops s ON s.id = m.working_shop_id
      WHERE s.corporation_id = $1 AND m.business_date BETWEEN $2::date AND $3::date
      GROUP BY m.home_shop_id, m.working_shop_id`,
    [viewer.corporationId, fromDate, toDate],
  );
  return rows.map((r) => ({
    homeShopId: r.home_shop_id,
    workingShopId: r.working_shop_id,
    bookings: r.bookings,
    revenueYen: Number(r.revenue_yen),
    backYen: r.back_yen === null ? null : Number(r.back_yen),
  }));
}

export type CastTaskAtShop = {
  bookingId: string;
  bookingNo: number;
  status: string;
  startsAt: Date;
  endsAt: Date;
  lines: { kind: LineKind; label: string }[];
};

/**
 * 店员视角：某女孩当日在「本店」的任务（时间、コース・オプション名、状态）。
 * 受入店看応援女孩时只能拿到本店的单——她在其他店的预约、金额与报酬一律不出（§15.5 权限）。
 */
export async function listCastTasksAtShop(
  viewer: SessionUser,
  shop: { id: string; corporationId: string; dayCutoffHour: number },
  castId: string,
  businessDate: string,
): Promise<CastTaskAtShop[] | null> {
  if (!canAccessShop(viewer, shop)) return null;
  const rows = await query<{
    id: string;
    booking_no: string;
    status: string;
    starts_at: Date;
    ends_at: Date;
    lines: { kind: LineKind; label: string }[];
  }>(
    `SELECT b.id, b.booking_no, b.status, b.starts_at, b.ends_at,
            (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', l->>'kind', 'label', l->>'label')), '[]'::jsonb)
               FROM jsonb_array_elements(q.lines) l WHERE l->>'kind' IN ('course', 'option', 'extension')) AS lines
       FROM bookings b JOIN price_quotes q ON q.id = b.price_quote_id
      WHERE b.shop_id = $1 AND b.cast_id = $2
        AND b.starts_at >= ($3::date + make_interval(hours => $4)) AT TIME ZONE 'Asia/Tokyo'
        AND b.starts_at <  ($3::date + 1 + make_interval(hours => $4)) AT TIME ZONE 'Asia/Tokyo'
      ORDER BY b.starts_at`,
    [shop.id, castId, businessDate, shop.dayCutoffHour],
  );
  return rows.map((r) => ({
    bookingId: r.id,
    bookingNo: Number(r.booking_no),
    status: r.status,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    lines: r.lines,
  }));
}
