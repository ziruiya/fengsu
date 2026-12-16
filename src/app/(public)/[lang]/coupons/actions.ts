"use server";

import { z } from "zod";
import { getCurrentMember } from "@/lib/auth/member-session";
import { guestCouponHolder } from "@/server/guest/coupon-credential";
import { getPublicShopBySlug } from "@/server/shops";
import { withTransaction } from "@/server/db";
import { issueCoupon } from "@/server/pricing/coupons";
import { PricingError } from "@/server/pricing/engine";
import { isLocale } from "@/i18n/config";
import { couponMessages } from "@/i18n/messages/coupons";
import type { CouponFormState } from "@/components/CouponForm";

export async function claimCoupon(lang: string, slug: string, campaign: string, _state: CouponFormState, f: FormData): Promise<CouponFormState> {
  const locale = isLocale(lang) ? lang : "ja";
  const t = couponMessages[locale];
  if (!z.uuid().safeParse(campaign).success) return { message: t.unavailable };
  const shop = await getPublicShopBySlug(slug, locale);
  if (!shop) return { message: t.unavailable };
  const member = await getCurrentMember();
  const proof = { ref: String(f.get("ref") ?? "").slice(0, 80), last4: String(f.get("last4") ?? "").slice(0, 8) };
  const holder = await guestCouponHolder(shop.id, member, proof);
  if (!holder) return { message: t.unavailable };
  try {
    const code = await withTransaction((c) => issueCoupon(c, shop.id, campaign, holder));
    return { ok: true, code, message: t.issued };
  } catch (error) {
    if (error instanceof PricingError) return { message: t.unavailable };
    throw error;
  }
}
