import { randomBytes } from "node:crypto";
import type { Queryable } from "./repo";
import { PricingError, type AppliedCoupon, type QuoteInput } from "./engine";
import { hashGuestToken, type BookingChannel } from "../booking/kernel";

export const COUPON_KINDS = ["fixed", "newcomer", "web", "immediate", "review"] as const;
export const COUPON_EXCLUSIONS = ["main_nomination", "repeat_cast"] as const;

export type CouponHolder = { memberId: string } | { guestBookingId: string; verifiedBookingIds?: string[] };
export type CouponSelection = {
  codes: readonly string[];
  declared: boolean;
  holder: CouponHolder | null;
  castId: string;
  channel: BookingChannel;
  bookingId?: string;
};

type Campaign = {
  id: string;
  title: string;
  kind: typeof COUPON_KINDS[number];
  discount_yen: number;
  stackable: boolean;
  exclusions: string[];
  declaration_required: boolean;
  public_claim: boolean;
  expires_at: Date;
};

const scope = "fs_coupon_in_scope(c, s)";
const unavailable = () => new PricingError("COUPON_UNAVAILABLE", "coupon is unavailable");

function holderParams(holder: CouponHolder | null) {
  return [holder && "memberId" in holder ? holder.memberId : null,
    holder && "guestBookingId" in holder ? holder.guestBookingId : null];
}

// 预约认领后同一张客券也出现在会员持券列表中。
const ownershipParams = (holder: CouponHolder | null) => {
  const [member] = holderParams(holder);
  return [member, holder && "guestBookingId" in holder ? holder.verifiedBookingIds ?? [holder.guestBookingId] : []];
};

const ownedBy = (member: string, guests: string) => `(cc.member_id = ${member} OR (cc.guest_booking_id IS NOT NULL AND owner.pii_anonymized_at IS NULL AND
  ((cc.guest_booking_id = ANY(${guests}::uuid[]) AND owner.member_id IS NULL) OR owner.member_id = ${member})))`;

export async function resolveCouponHolder(
  db: Queryable, shopId: string, memberId: string | null, tokens: readonly string[],
): Promise<CouponHolder | null> {
  const { rows: [member] } = await db.query<{ id: string }>(
    "SELECT m.id FROM members m JOIN shops s USING (corporation_id) WHERE s.id = $1 AND m.id = $2", [shopId, memberId],
  );
  if (member) return { memberId: member.id };
  if (!tokens.length) return null;
  const { rows: guests } = await db.query<{ id: string }>(
    `SELECT b.id FROM bookings b JOIN shops original ON original.id = b.shop_id
      JOIN shops target ON target.corporation_id = original.corporation_id
     WHERE target.id = $1 AND b.guest_token_hash = ANY($2::bytea[])
       AND b.pii_anonymized_at IS NULL AND b.member_id IS NULL
     ORDER BY b.created_at, b.id`, [shopId, tokens.map(hashGuestToken)],
  );
  return guests.length ? { guestBookingId: guests[0].id, verifiedBookingIds: guests.map((b) => b.id) } : null;
}

export async function listPublicCoupons(db: Queryable, shopId: string, now: Date) {
  const { rows } = await db.query<Campaign>(
    `SELECT c.* FROM coupon_campaigns c JOIN shops s ON s.id = $1 WHERE ${scope}
      AND c.public_claim AND c.starts_at <= $2 AND c.expires_at > $2
      AND (SELECT count(*) FROM coupon_codes cc WHERE cc.campaign_id = c.id) < c.total_limit
      ORDER BY c.expires_at, c.id`, [shopId, now],
  );
  return rows;
}

export async function listHeldCoupons(db: Queryable, shopId: string, holder: CouponHolder | null, now: Date) {
  if (!holder) return [];
  const { rows } = await db.query<{ code: string; title: string; declaration_required: boolean }>(
    `SELECT cc.code, c.title, c.declaration_required FROM coupon_codes cc JOIN coupon_campaigns c ON c.id = cc.campaign_id
      JOIN shops s ON s.id = $1 LEFT JOIN bookings owner ON owner.id = cc.guest_booking_id
      WHERE ${scope} AND c.starts_at <= $2 AND c.expires_at > $2 AND ${ownedBy("$3", "$4")}
        AND NOT EXISTS (SELECT 1 FROM coupon_redemptions r WHERE r.code_id = cc.id AND r.released_at IS NULL)
      ORDER BY c.expires_at, cc.code`, [shopId, now, ...ownershipParams(holder)],
  );
  return rows;
}

/** 发放上限按实际发出的券计数。锁活动行，串行检查库存与每人限领。 */
export async function issueCoupon(
  db: Queryable, shopId: string, campaignId: string, holder: CouponHolder, actorId: string | null = null,
) {
  const { rows: [campaign] } = await db.query<Campaign & { total_limit: number; person_limit: number }>(
    `SELECT c.* FROM coupon_campaigns c JOIN shops s ON s.id = $1 WHERE ${scope}
       AND c.id = $2 AND c.expires_at > clock_timestamp()
       AND ($3::uuid IS NOT NULL OR (c.public_claim AND c.starts_at <= clock_timestamp())) FOR UPDATE OF c`,
    [shopId, campaignId, actorId],
  );
  if (!campaign) throw unavailable();
  const [member, guest] = holderParams(holder);
  const { rows: [owner] } = await db.query<{ member_id: string | null; phone: string }>(
    `SELECT m.id AS member_id, m.phone FROM members m JOIN shops s USING (corporation_id) WHERE s.id = $1 AND m.id = $2
     UNION ALL
     SELECT b.member_id, b.customer_phone AS phone FROM bookings b JOIN shops original ON original.id = b.shop_id
       JOIN shops target ON target.corporation_id = original.corporation_id
      WHERE target.id = $1 AND b.id = $3 AND b.pii_anonymized_at IS NULL
        AND ($4::uuid IS NULL OR original.id = target.id OR EXISTS (
          SELECT 1 FROM user_roles ur WHERE ur.user_id = $4 AND ur.role = 'hq'))`,
    [shopId, member, guest, actorId],
  );
  if (!owner) throw unavailable();
  const memberId = owner.member_id;
  const { rows: [counts] } = await db.query<{ total: number; person: number }>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE ${ownedBy("$2", "$3")} OR (
         $4 <> '' AND (owner.customer_phone = $4 OR m.phone = $4)
       ))::int AS person
       FROM coupon_codes cc LEFT JOIN bookings owner ON owner.id = cc.guest_booking_id
       LEFT JOIN members m ON m.id = cc.member_id
      WHERE cc.campaign_id = $1`,
    [campaignId, memberId, guest ? [guest] : [], owner.phone],
  );
  if (counts.total >= campaign.total_limit || counts.person >= campaign.person_limit) throw unavailable();
  const code = randomBytes(18).toString("base64url");
  await db.query(
    "INSERT INTO coupon_codes (campaign_id, code, member_id, guest_booking_id, issued_by) VALUES ($1,$2,$3,$4,$5)",
    [campaignId, code, memberId, memberId ? null : guest, actorId],
  );
  return code;
}

export async function resolveCoupons(
  db: Queryable, shopId: string, input: QuoteInput, at: Date, selection?: CouponSelection,
): Promise<AppliedCoupon[]> {
  if (!selection?.codes.length && !selection?.bookingId) return [];
  const { codes, declared, holder, castId, channel, bookingId } = selection;
  if (new Set(codes).size !== codes.length) throw unavailable();
  const { rows } = await db.query<Campaign & { code_id: string; active: boolean }>(
    `SELECT c.*, cc.id AS code_id, r.id IS NOT NULL AS active
      FROM coupon_codes cc JOIN coupon_campaigns c ON c.id = cc.campaign_id
      JOIN shops s ON s.id = $1 LEFT JOIN bookings owner ON owner.id = cc.guest_booking_id
      LEFT JOIN coupon_redemptions r ON r.code_id = cc.id AND r.released_at IS NULL
     WHERE ${scope} AND (
       ($6::uuid IS NOT NULL AND r.booking_id = $6)
       OR (cc.code = ANY($5::text[]) AND ${ownedBy("$3", "$4")} AND c.starts_at <= $2 AND c.expires_at > $2)
     ) ORDER BY cc.id`, [shopId, at, ...ownershipParams(holder), [...codes], bookingId ?? null],
  );
  if (!bookingId && rows.length !== codes.length) throw unavailable();
  const coupons = rows.filter((c) => bookingId || declared || !c.declaration_required);
  if (!coupons.length) return [];
  const historyHolder = bookingId ? await bookingCouponHolder(db, bookingId) : holder;
  const { rows: [state] } = await db.query<{ repeat_cast: boolean; newcomer: boolean; immediate: boolean }>(
    `SELECT EXISTS (
         SELECT 1 FROM bookings b JOIN shops original ON original.id = b.shop_id
          WHERE original.corporation_id = s.corporation_id AND b.status = 'completed' AND b.cast_id = ca.id
            AND (b.member_id = $5 OR EXISTS (
              SELECT 1 FROM bookings verified WHERE verified.id = ANY($6::uuid[])
                AND verified.pii_anonymized_at IS NULL AND
                  (b.id = verified.id OR (b.customer_phone IS NOT NULL AND b.customer_phone = verified.customer_phone))
            ))
       ) AS repeat_cast,
       ca.created_at <= $4 AND ca.created_at > $4::timestamptz - interval '30 days' AS newcomer,
       (fs_coupon_immediate(s.id, ca.id, $3, $4) OR EXISTS (SELECT 1 FROM bookings b
         WHERE b.id = $7 AND b.cast_id = ca.id AND b.starts_at = $3)) AS immediate
       FROM shops s JOIN casts ca ON ca.corporation_id = s.corporation_id
       WHERE s.id = $1 AND ca.id = $2`,
    [shopId, castId, input.startAt, at, ...ownershipParams(historyHolder), bookingId ?? null],
  );
  if (!state) throw unavailable();
  return coupons.map((c) => {
    if ((!bookingId && c.active) ||
        c.exclusions.some((rule) => {
          if (rule === "main_nomination") return input.nomination === "main";
          if (rule === "repeat_cast") return !historyHolder || state.repeat_cast;
          return true;
        }) ||
        (c.kind === "newcomer" && !state.newcomer) ||
        (c.kind === "web" && channel !== "web") ||
        (c.kind === "immediate" && !state.immediate)) throw unavailable();
    return { id: c.code_id, title: c.title, discountYen: c.discount_yen, stackable: c.stackable };
  });
}

async function bookingCouponHolder(db: Queryable, bookingId: string): Promise<CouponHolder> {
  const { rows: [booking] } = await db.query<{ member_id: string | null }>(
    "SELECT member_id FROM bookings WHERE id = $1", [bookingId],
  );
  return booking?.member_id ? { memberId: booking.member_id } : { guestBookingId: bookingId };
}
