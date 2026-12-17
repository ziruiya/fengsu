import type { PoolClient } from "pg";
import { hasRole, type SessionUser } from "../authz";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { query } from "../db";

export const canReviewBacks = (viewer: SessionUser) => hasRole(viewer, ["hq"]);

export type BackReviewStatus = "pending" | "reviewed" | "settled";

type Reconciliation = {
  settlementId: string;
  bookingId: string;
  bookingNo: string;
  businessDate: string;
  workingShopName: string;
  entryKind: "accrual" | "reversal";
  reversesId: string | null;
  active: boolean;
  revenueYen: number;
  backYen: number | null;
  note: string | null;
  contract: { id: string; version: number; effectiveFrom: string } | null;
  lines: { kind: string; label: string; labelZh?: string; amountYen: number; rateBp?: number; fixedYen?: number; backYen: number }[];
  payments: { id: string; kind: "receive" | "refund"; method: string; amountYen: number }[];
};

export type BackReview = {
  id: string;
  period: string;
  revision: number;
  status: BackReviewStatus;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  entries: Reconciliation[];
};

/** 日期筛选相交的整月复核单，只含本站分录（单店化 B-2）。单条查询让分录、版本与 revision 来自同一快照。 */
export async function listBackReviews(
  viewer: SessionUser, castId: string, from: string, to: string, locale: Locale = DEFAULT_LOCALE,
  shopId: string,
): Promise<BackReview[]> {
  if (!hasRole(viewer, ["hq", "finance"])) return [];
  return query<BackReview>(
    `SELECT r.id, to_char(r.period_start, 'YYYY-MM') AS period, r.revision,
            CASE WHEN r.locked_at IS NOT NULL THEN 'settled'
                 WHEN r.reviewed_at IS NOT NULL THEN 'reviewed' ELSE 'pending' END AS status,
            u.display_name AS "reviewedBy", r.reviewed_at AS "reviewedAt",
            jsonb_agg(jsonb_build_object(
              'settlementId', st.id::text, 'bookingId', b.id, 'bookingNo', b.booking_no::text,
              'businessDate', st.business_date, 'workingShopName', fs_l10n(s.name, s.name_zh, $5),
              'entryKind', st.entry_kind, 'reversesId', st.reverses_id::text,
              'active', st.entry_kind = 'accrual' AND NOT EXISTS (SELECT 1 FROM booking_settlements rev WHERE rev.reverses_id = st.id),
              'revenueYen', st.revenue_yen, 'backYen', st.back_yen, 'note', st.note, 'lines', st.back_lines,
              'contract', CASE WHEN k.id IS NOT NULL THEN jsonb_build_object(
                'id', k.id, 'version', k.version, 'effectiveFrom', k.effective_from) END,
              'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id', p.id::text, 'kind', p.kind, 'method', p.method, 'amountYen', p.amount_yen
              ) ORDER BY p.id), '[]'::jsonb) FROM booking_payments p
              WHERE p.booking_id = b.id AND p.shop_id = st.working_shop_id)
            ) ORDER BY st.business_date, b.booking_no, st.id) AS entries
       FROM back_reviews r
       JOIN casts ca ON ca.id = r.cast_id
       JOIN back_review_entries e ON e.review_id = r.id
       JOIN booking_settlements st ON st.id = e.settlement_id
       JOIN bookings b ON b.id = st.booking_id
       JOIN shops s ON s.id = st.working_shop_id
       LEFT JOIN cast_contracts k ON k.id = st.contract_id
       LEFT JOIN users u ON u.id = r.reviewed_by
      WHERE r.cast_id = $1 AND ca.corporation_id = $2 AND st.working_shop_id = $6
        AND r.period_start BETWEEN date_trunc('month', $3::date::timestamp)::date AND $4::date
      GROUP BY r.id, u.display_name
      ORDER BY r.period_start DESC, r.id DESC`,
    [castId, viewer.corporationId, from, to, locale, shopId],
  );
}

async function auditBackChange(
  c: PoolClient, viewer: SessionUser, shopId: string, action: string, reviewId: string, detail: object,
) {
  await c.query(
    `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
     VALUES ($1, $2, $3, 'back_review', $4, $5)`,
    [viewer.id, shopId, action, reviewId, JSON.stringify(detail)],
  );
}

/** 调用方必须开事务，状态变更与审计同进退。 */
export async function transitionBackReview(
  c: PoolClient, viewer: SessionUser, reviewId: string, revision: number, step: "review" | "lock",
  shopId: string,
): Promise<void> {
  if (!canReviewBacks(viewer)) throw new Error("forbidden");
  // 单独锁住批次行后再读分录，避免和新增分录竞争时读到旧快照。
  const { rows: [review] } = await c.query<{ reviewed_at: Date | null }>(
    `SELECT r.reviewed_at FROM back_reviews r JOIN casts ca ON ca.id = r.cast_id
      WHERE r.id = $1 AND ca.corporation_id = $2 AND r.revision = $3 AND r.locked_at IS NULL
        -- 单店化：批次分录必须全部属于本站才可复核/锁定（fail-closed）
        AND EXISTS (SELECT 1 FROM back_review_entries e JOIN booking_settlements st ON st.id = e.settlement_id
                     WHERE e.review_id = r.id AND st.working_shop_id = $4)
        AND NOT EXISTS (SELECT 1 FROM back_review_entries e JOIN booking_settlements st ON st.id = e.settlement_id
                         WHERE e.review_id = r.id AND st.working_shop_id <> $4)
      FOR UPDATE OF r`,
    [reviewId, viewer.corporationId, revision, shopId],
  );
  if (!review || (step === "review" ? review.reviewed_at !== null : review.reviewed_at === null)) {
    throw new Error("invalid review state");
  }
  if (step === "review") {
    const { rowCount } = await c.query(
      `SELECT 1 FROM back_review_entries e JOIN booking_settlements st ON st.id = e.settlement_id
        WHERE e.review_id = $1 AND st.entry_kind = 'accrual' AND st.back_yen IS NULL
          AND NOT EXISTS (SELECT 1 FROM booking_settlements rev WHERE rev.reverses_id = st.id)
        LIMIT 1`, [reviewId],
    );
    if (rowCount) throw new Error("back not calculated");
    await c.query("UPDATE back_reviews SET reviewed_by = $2, reviewed_at = clock_timestamp() WHERE id = $1", [reviewId, viewer.id]);
  } else {
    await c.query("UPDATE back_reviews SET locked_by = $2, locked_at = clock_timestamp() WHERE id = $1", [reviewId, viewer.id]);
  }
  await auditBackChange(c, viewer, shopId, step === "review" ? "settlement.back_review" : "settlement.back_lock", reviewId, { revision });
}

/** 同合同的人工更正：原计提冲正，用原规则快照及人工差额另记更正计提。 */
export async function correctBackAccrual(
  c: PoolClient, viewer: SessionUser, settlementId: string, backYen: number, rawReason: string,
  shopId: string,
): Promise<void> {
  if (!canReviewBacks(viewer)) throw new Error("forbidden");
  const reason = rawReason.trim();
  if (!Number.isInteger(backYen) || backYen < 0 || backYen > 2147483647 || !reason || reason.length > 500) {
    throw new RangeError("invalid back correction");
  }
  const { rows: [source] } = await c.query<{ review_id: string; back_yen: number }>(
    `SELECT e.review_id, st.back_yen
       FROM booking_settlements st
       JOIN back_review_entries e ON e.settlement_id = st.id
       JOIN casts ca ON ca.id = st.cast_id
       JOIN bookings b ON b.id = st.booking_id
      WHERE st.id = $1 AND ca.corporation_id = $2 AND st.working_shop_id = $3
        AND st.entry_kind = 'accrual' AND st.back_yen IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM booking_settlements rev WHERE rev.reverses_id = st.id)
      FOR UPDATE OF b`,
    [settlementId, viewer.corporationId, shopId],
  );
  if (!source || source.back_yen === backYen) throw new Error("invalid correction source");
  await c.query("SELECT fs_set_actor($1, 'staff', 'system')", [viewer.id]);
  const { rows: [reversal] } = await c.query<{ id: string }>("SELECT settlement_reverse($1, $2) AS id", [settlementId, reason]);
  const { rows: [replacement] } = await c.query<{ id: string }>(
    `INSERT INTO booking_settlements (booking_id, entry_kind, business_date, working_shop_id, home_shop_id, cast_id,
                                      price_quote_id, revenue_yen, contract_id, back_yen, back_lines, note, created_by)
     SELECT st.booking_id, 'accrual', st.business_date, st.working_shop_id, st.home_shop_id, st.cast_id,
            st.price_quote_id, st.revenue_yen, st.contract_id, $2::int,
            lines.original || jsonb_build_array(jsonb_build_object(
              'kind', 'adjustment', 'label', '手動調整', 'labelZh', '人工调整',
              'amountYen', 0, 'backYen', $2::int::bigint - lines.original_yen
            )), $3, $4
       FROM booking_settlements st
       CROSS JOIN LATERAL (
         SELECT coalesce(jsonb_agg(line ORDER BY ord), '[]'::jsonb) AS original,
                coalesce(sum((line->>'backYen')::bigint), 0) AS original_yen
           FROM jsonb_array_elements(st.back_lines) WITH ORDINALITY AS l(line, ord)
          WHERE line->>'kind' <> 'adjustment'
       ) lines
      WHERE st.id = $1 RETURNING id`,
    [settlementId, backYen, reason, viewer.id],
  );
  await auditBackChange(c, viewer, shopId, "settlement.back_correct", source.review_id, {
    settlementId, reversalId: reversal.id, replacementId: replacement.id, fromYen: source.back_yen, toYen: backYen, reason,
  });
}
