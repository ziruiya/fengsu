import "server-only";
import { canAccessSiteShop, type SessionUser } from "../authz";
import { getCastPrimaryPhotos } from "../content/submissions";
import { query, withTransaction } from "../db";
import { getSiteShop, siteCastCondition } from "../shops";
import { findByCredential, type Credential } from "./booking";
import type { Locale } from "@/i18n/config";

type ReviewCredential = Extract<Credential, { kind: "ref" }> | { kind: "member"; memberId: string; bookingNo: number; pin: string };
export type ReviewInput = { rating: number; body: string; scores: Record<string, number> };
export type ReviewState = "pending" | "approved" | "rejected";
export type ReviewStage = "shop" | "hq";

export function reviewDimensions(locale: Locale) {
  return query<{ code: string; label: string }>(
    "SELECT code, fs_l10n(name, name_zh, $1) AS label FROM review_dimensions WHERE enabled ORDER BY sort, code", [locale],
  );
}

export async function submitReview(credential: ReviewCredential, input: ReviewInput, locale: Locale = "ja") {
  const body = input.body.trim();
  const rated = (v: number) => Number.isInteger(v) && v >= 1 && v <= 5;
  if (!rated(input.rating) || !body || body.length > 2000 || Object.values(input.scores).some((v) => !rated(v))) return "invalid";
  return withTransaction(async (c) => {
    let id: string | undefined;
    if (credential.kind === "ref") {
      // Serialize attempts sharing either rate-limit key before verifying the credential.
      if (credential.clientKey) await c.query("SELECT pg_advisory_xact_lock(hashtextextended('fengsu.review_client:' || $1, 0))", [credential.clientKey.toString("hex")]);
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended('fengsu.review_ref:' || $1, 0))", [String(credential.bookingNo)]);
      const found = await findByCredential(c, credential, true, locale);
      if (found.ok) id = found.id;
    } else {
      const { rows } = await c.query<{ id: string }>(
        "SELECT id FROM bookings WHERE booking_no = $1 AND guest_pin = $2 AND member_id = $3 FOR UPDATE",
        [credential.bookingNo, credential.pin, credential.memberId],
      );
      id = rows[0]?.id;
    }
    if (!id) return "ineligible";
    const { rowCount: eligible } = await c.query(
      `SELECT 1 FROM bookings WHERE id = $1 AND status = 'completed'
        AND ($2::boolean OR pii_anonymized_at IS NULL)`, [id, credential.kind === "member"],
    );
    if (!eligible) return "ineligible";

    const { rows: dimensions } = await c.query<{ code: string }>(
      "SELECT code FROM review_dimensions WHERE enabled AND code = ANY($1::text[])", [Object.keys(input.scores)],
    );
    if (dimensions.length !== Object.keys(input.scores).length) return "invalid";

    const { rows: [review] } = await c.query<{ id: string }>(
      `INSERT INTO booking_reviews (booking_id, cast_id, shop_id, rating, body)
       SELECT id, cast_id, shop_id, $2, $3 FROM bookings WHERE id = $1 AND status = 'completed'
       ON CONFLICT (booking_id) DO NOTHING RETURNING id`, [id, input.rating, body],
    );
    if (!review) return "ineligible";
    await c.query(
      `INSERT INTO booking_review_scores (review_id, dimension_code, rating)
       SELECT $1, code, rating::smallint FROM jsonb_each_text($2::jsonb) AS s(code, rating)`, [review.id, JSON.stringify(input.scores)],
    );
    return "submitted";
  });
}

export async function reviewStatus(bookingId: string): Promise<ReviewState | null> {
  const [row] = await query<{ status: ReviewState }>(
    `SELECT CASE WHEN bool_or(NOT d.approved) THEN 'rejected'
                 WHEN count(*) FILTER (WHERE d.approved) = 2 THEN 'approved' ELSE 'pending' END AS status
       FROM booking_reviews r LEFT JOIN booking_review_decisions d ON d.review_id = r.id
      WHERE r.booking_id = $1 GROUP BY r.id`, [bookingId],
  );
  return row?.status ?? null;
}

export async function memberReviewStatuses(memberId: string) {
  const rows = await query<{ ref: string; status: ReviewState }>(
    `SELECT b.booking_no || '-' || b.guest_pin AS ref,
            CASE WHEN bool_or(NOT d.approved) THEN 'rejected'
                 WHEN count(*) FILTER (WHERE d.approved) = 2 THEN 'approved' ELSE 'pending' END AS status
       FROM bookings b JOIN booking_reviews r ON r.booking_id = b.id
       LEFT JOIN booking_review_decisions d ON d.review_id = r.id
      WHERE b.member_id = $1 GROUP BY b.id`, [memberId],
  );
  return new Map(rows.map((row) => [row.ref, row.status]));
}

export async function listPublicReviews(scope: { castId: string } | { shopId: string }, page: number, locale: Locale = "ja") {
  const column = "castId" in scope ? "cast_id" : "shop_id";
  const id = "castId" in scope ? scope.castId : scope.shopId;
  const site = await getSiteShop();
  const [result] = await query<{ count: number; average: number | null; reviews: {
    id: string; rating: number; body: string; shop: string; cast: string; dimensions: { label: string; rating: number }[];
  }[] }>(
    // B-3 返工：所属店非公开（演示店）的女孩，其评价正文/评分不进客人端列表与均分（count/average 同口径）
    `WITH reviews AS MATERIALIZED (
       SELECT r.* FROM public_booking_reviews r
         JOIN casts c ON c.id = r.cast_id JOIN shops home ON home.id = c.home_shop_id
        WHERE r.${column} = $1 AND ${siteCastCondition("c", "home", "$4")}),
      page AS (SELECT * FROM reviews ORDER BY created_at DESC, id DESC LIMIT 10 OFFSET $2),
      entries AS (
        SELECT p.*, fs_l10n(s.name, s.name_zh, $3) AS shop, c.stage_name AS cast_name,
          ARRAY(SELECT jsonb_build_object('label', fs_l10n(d.name, d.name_zh, $3), 'rating', rs.rating)
                  FROM booking_review_scores rs JOIN review_dimensions d ON d.code = rs.dimension_code
                 WHERE rs.review_id = p.id ORDER BY d.sort, d.code) AS dimensions
        FROM page p JOIN shops s ON s.id = p.shop_id JOIN casts c ON c.id = p.cast_id
      )
      SELECT count(*)::int AS count, round(avg(rating), 1)::float AS average,
        ARRAY(SELECT jsonb_build_object('id', id, 'rating', rating, 'body', body, 'shop', shop, 'cast', cast_name, 'dimensions', dimensions)
                FROM entries ORDER BY created_at DESC, id DESC) AS reviews FROM reviews`,
    [id, (page - 1) * 10, locale, site?.id ?? null],
  );
  return result;
}

export async function getShopCastRanking(shopId: string, limit = 5) {
  const entries = await query<{ castId: string; stageName: string; count: number; average: number }>(
    `SELECT r.cast_id AS "castId", c.stage_name AS "stageName",
            count(*)::int AS count, round(avg(r.rating), 1)::float AS average
       FROM public_booking_reviews r JOIN casts c ON c.id = r.cast_id
       JOIN shops home ON home.id = c.home_shop_id
      WHERE r.shop_id = $1 AND c.status = 'active' AND c.profile_public
        AND ${siteCastCondition("c", "home", "$1")}
      GROUP BY r.cast_id, c.stage_name
      ORDER BY count DESC, average DESC, r.cast_id ASC LIMIT $2`,
    [shopId, limit],
  );
  const photos = await getCastPrimaryPhotos(entries.map((entry) => entry.castId));
  return entries.map((entry) => ({ ...entry, photo: photos.get(entry.castId) ?? null }));
}

/** 单店化 B-2：两阶段都只处理本站评价（shop 必传本站 scope）。 */
const canReview = (user: SessionUser, stage: ReviewStage, shop: { id: string; corporationId: string }) =>
  canAccessSiteShop(user, shop, stage === "hq" ? ["hq"] : ["manager"]);

export async function listReviewQueue(user: SessionUser, stage: ReviewStage, shop: { id: string; corporationId: string }) {
  if (!canReview(user, stage, shop)) return [];
  return query<{ id: string; stage_name: string; rating: number; body: string }>(
    `SELECT r.id, c.stage_name, r.rating, r.body
       FROM booking_reviews r JOIN shops s ON s.id = r.shop_id JOIN casts c ON c.id = r.cast_id
      WHERE s.corporation_id = $1 AND s.id = $2
        AND NOT EXISTS (SELECT 1 FROM booking_review_decisions d WHERE d.review_id = r.id AND (d.stage = $3 OR NOT d.approved))
      ORDER BY r.created_at, r.id`, [user.corporationId, shop.id, stage],
  );
}

export async function decideReview(user: SessionUser, stage: ReviewStage, id: string, approved: boolean, reasonInput: string, shop: { id: string; corporationId: string }) {
  const reason = reasonInput.trim();
  if (!canReview(user, stage, shop) || (!approved && (!reason || reason.length > 500))) return false;
  return withTransaction(async (c) => {
    const { rows: [row] } = await c.query<{ shop_id: string }>(
      `SELECT r.shop_id FROM booking_reviews r JOIN shops s ON s.id = r.shop_id
        WHERE r.id = $1 AND s.corporation_id = $2 AND s.id = $3 FOR UPDATE OF r`,
      [id, user.corporationId, shop.id],
    );
    if (!row) return false;
    const decision = await c.query(
      `INSERT INTO booking_review_decisions (review_id, stage, approved, reason, actor_user_id)
       SELECT $1, $2, $3, $4, $5
       WHERE NOT EXISTS (SELECT 1 FROM booking_review_decisions WHERE review_id = $1 AND (NOT approved OR actor_user_id = $5))
       ON CONFLICT (review_id, stage) DO NOTHING`, [id, stage, approved, approved ? null : reason, user.id],
    );
    if (!decision.rowCount) return false;
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
       VALUES ($1, $2, $3, 'booking_review', $4, jsonb_build_object('stage', $5::text, 'reason', $6::text))`,
      [user.id, row.shop_id, approved ? "review.approve" : "review.reject", id, stage, approved ? null : reason],
    );
    return true;
  });
}

