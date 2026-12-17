import type { PoolClient } from "pg";
import { query } from "../db";
import { backDetailShopIds, hasRole, type SessionUser } from "../authz";
import type { BackReviewStatus } from "./back-reviews";
import type { LineKind } from "../pricing/engine";
import { call } from "../shifts";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";

/**
 * バック合同与明细（计划书 §15.4、§7.5）。
 *   - 订单完了时数据库自动写结算分录（booking_settlements）：营收记本店，
 *     バック按服务开始时生效的本人合同（cast_contracts）计算。
 *   - 已结算的单不改写：冲正（反向分录）后可重新计提。
 *   - 读取一律带查看者：店铺角色只看本店女孩在本店的分录；本人、本部、经理看全部。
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

export type BackStatementLine = {
  settlementId: number;
  entryKind: "accrual" | "reversal";
  bookingId: string;
  reviewStatus: BackReviewStatus;
  businessDate: string;
  workingShopName: string;
  revenueYen: number;
  backYen: number | null;
  /** labelZh：快照里的中文名（旧数据没有）。显示用 lineLabel(line, locale) */
  lines: { kind: LineKind | "adjustment"; label: string; labelZh?: string; amountYen: number; backYen: number }[];
};

/**
 * 某女孩的バック明细。本人、本部和经理可查看全部；店铺角色只看本店女孩在本店的分录。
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
    revenue_yen: number;
    back_yen: number | null;
    back_lines: BackStatementLine["lines"];
  }>(
    `SELECT st.id, st.entry_kind, st.booking_id, to_char(st.business_date, 'YYYY-MM-DD') AS business_date,
            fs_l10n(s.name, s.name_zh, $5) AS shop_name, st.revenue_yen, st.back_yen, st.back_lines,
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
    revenueYen: r.revenue_yen,
    backYen: r.back_yen,
    lines: r.back_lines,
  }));
}
