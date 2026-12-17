"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireShopAccess } from "@/lib/auth/session";
import { hasRole } from "@/server/authz";
import { withTransaction } from "@/server/db";
import { COUPON_EXCLUSIONS, COUPON_KINDS, issueCoupon } from "@/server/pricing/coupons";
import { PricingError } from "@/server/pricing/engine";
import { couponMessages } from "@/i18n/messages/coupons";
import { getLocale } from "@/i18n/server";
import { parseLocalTokyo } from "../prices/form";
import type { CouponFormState } from "@/components/CouponForm";
import { notifyIndexNowSoon } from "@/server/indexnow";

const campaignInput = z.object({
  title: z.string().trim().min(1).max(100),
  kind: z.enum(COUPON_KINDS),
  discount: z.coerce.number().int().min(1).max(10_000_000),
  total: z.coerce.number().int().min(1).max(1_000_000),
  perPerson: z.coerce.number().int().min(1).max(1_000_000),
  exclusions: z.array(z.enum(COUPON_EXCLUSIONS)),
});

export async function createCampaign(shopId: string, _state: CouponFormState, f: FormData): Promise<CouponFormState> {
  const { user, shop } = await requireShopAccess(shopId, ["manager", "hq"]);
  const t = couponMessages[await getLocale()];
  const parsed = campaignInput.safeParse({
    title: f.get("title"), kind: f.get("kind"), discount: f.get("discount"), total: f.get("total"),
    perPerson: f.get("perPerson"), exclusions: f.getAll("exclusions"),
  });
  const allShops = f.has("allShops");
  const extraShops = z.array(z.uuid()).max(100).safeParse(f.getAll("shops"));
  const isPublic = f.has("public");
  const dates = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  const start = dates.safeParse(f.get("start"));
  const expiry = dates.safeParse(f.get("expiry"));
  if (!parsed.success || !start.success || !expiry.success || !extraShops.success || ((allShops || extraShops.data.length > 0) && !hasRole(user, ["hq"]))) {
    return { message: t.unavailable };
  }
  const input = parsed.data;
  let from: Date | null;
  let to: Date | null;
  try {
    from = parseLocalTokyo(start.data);
    to = parseLocalTokyo(expiry.data);
  } catch {
    return { message: t.unavailable };
  }
  if (!from || !to || to <= from || to <= new Date() || input.perPerson > input.total || (input.kind === "review" && isPublic)) {
    return { message: t.unavailable };
  }
  const included = [...new Set(extraShops.data.filter((id) => id !== shop.id))];
  const created = await withTransaction(async (c) => {
    if (!allShops && included.length) {
      const { rows } = await c.query("SELECT id FROM shops WHERE corporation_id = $1 AND id = ANY($2::uuid[])", [shop.corporation_id, included]);
      if (rows.length !== included.length) return false;
    }
    const { rows: [campaign] } = await c.query<{ id: string }>(
      `INSERT INTO coupon_campaigns (corporation_id, shop_id, title, kind, discount_yen, stackable, exclusions,
          declaration_required, public_claim, starts_at, expires_at, total_limit, person_limit, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [shop.corporation_id, allShops ? null : shop.id, input.title, input.kind, input.discount,
        f.has("stackable"), input.exclusions, f.has("declare"), isPublic, from, to, input.total, input.perPerson, user.id],
    );
    if (!allShops && included.length) {
      await c.query("INSERT INTO coupon_campaign_shops (campaign_id, shop_id) SELECT $1, unnest($2::uuid[])",
        [campaign.id, included]);
    }
    return true;
  });
  if (!created) return { message: t.unavailable };
  if (isPublic) notifyIndexNowSoon(["/", "/coupons"]); // SEO A20：公開クーポンのみ通知
  revalidatePath(`/admin/shops/${shop.id}/coupons`);
  return { ok: true, message: t.created };
}

export async function issueCampaign(shopId: string, _state: CouponFormState, f: FormData): Promise<CouponFormState> {
  const { user, shop } = await requireShopAccess(shopId, ["manager", "hq"]);
  const t = couponMessages[await getLocale()];
  const campaign = z.uuid().safeParse(f.get("campaign"));
  const phone = String(f.get("phone") ?? "").replace(/[\s-]/g, "");
  const bookingNo = String(f.get("booking") ?? "").trim();
  if (!campaign.success || (!!phone === !!bookingNo) || (phone && !/^0\d{9,10}$/.test(phone)) ||
      (bookingNo && !/^\d{1,16}$/.test(bookingNo))) return { message: t.unavailable };
  try {
    const code = await withTransaction(async (c) => {
      if (phone) {
        const { rows: [member] } = await c.query<{ id: string }>(
          "SELECT id FROM members WHERE corporation_id = $1 AND phone = $2", [shop.corporation_id, phone],
        );
        return member ? issueCoupon(c, shop.id, campaign.data, { memberId: member.id }, user.id) : null;
      }
      const { rows: [booking] } = await c.query<{ id: string }>(
        `SELECT b.id FROM bookings b JOIN shops s ON s.id = b.shop_id
          WHERE b.booking_no = $1 AND s.corporation_id = $2 AND ($3::boolean OR b.shop_id = $4)`,
        [bookingNo, shop.corporation_id, hasRole(user, ["hq"]), shop.id],
      );
      return booking ? issueCoupon(c, shop.id, campaign.data, { guestBookingId: booking.id }, user.id) : null;
    });
    if (!code) return { message: t.unavailable };
    revalidatePath(`/admin/shops/${shop.id}/coupons`);
    return { ok: true, message: t.issued, code };
  } catch (error) {
    if (error instanceof PricingError) return { message: t.unavailable };
    throw error;
  }
}
