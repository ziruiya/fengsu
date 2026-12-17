"use server";

import { PHONE_ONLY_MODE } from "@/lib/features";

import { guestCouponHolder } from "@/server/guest/coupon-credential";
import { getPublicShopBySlug } from "@/server/shops";
import { getCurrentMember } from "@/lib/auth/member-session";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  previewBooking,
  submitBooking,
  type PreviewResult,
  type SubmitResult,
} from "@/server/guest/booking";
import { clientIp } from "@/lib/request-meta";
import { isLimited, RATE_LIMITS, recordHit } from "@/server/security/rate-limit";
import { NOMINATION_CODES } from "@/server/pricing/engine";
import { normalizePhone } from "@/lib/guest-booking";
import { rememberGuestToken } from "@/lib/guest-cookie";
import { isLocale, type Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";

const RefSchema = z.object({ shopSlug: z.string().max(100), cast: z.string().max(40), start: z.string().max(40) });
const SelectionSchema = z.object({
  courseId: z.uuid(),
  extensionMinutes: z.number().int().min(0).max(600),
  nomination: z.enum(NOMINATION_CODES),
  optionIds: z.array(z.uuid()).max(50),
  dispatchAreaId: z.uuid().nullable(),
  venue: z.object({
    kind: z.enum(["hotel", "home", "other"]),
    name: z.string().max(200),
    address: z.string().max(300),
  }).nullable(),
  firstVisit: z.boolean(),
  partySize: z.number().int().min(1).max(20).optional(),
  couponCodes: z.array(z.string().regex(/^[A-Za-z0-9_-]{24}$/)).max(10).optional(),
  couponDeclared: z.boolean().optional(),
  couponProof: z.object({ ref: z.string().max(80), last4: z.string().max(8) }).optional(),
  points: z.number().int().min(0).max(2_147_483_647).optional(),
});
const ContactSchema = z.object({
  phone: z.string().max(40),
  name: z.string().trim().max(50),
  note: z.string().trim().max(500),
});

const localeFrom = (v: unknown): Locale => (isLocale(v) ? v : "ja");
const invalid = (locale: Locale) => ({ ok: false as const, message: guestMessages[locale].reserve.invalidInput });

export async function previewAction(ref: unknown, selection: unknown, lang: unknown): Promise<PreviewResult> {
  const locale = localeFrom(lang);
  // 電話専営モード：ネット予約のプレビューは受け付けない
  if (PHONE_ONLY_MODE) return invalid(locale);
  const r = RefSchema.safeParse(ref);
  const s = SelectionSchema.safeParse(selection);
  if (!r.success || !s.success) return invalid(locale);
  const member = await getCurrentMember();
  const shop = s.data.couponCodes?.length ? await getPublicShopBySlug(r.data.shopSlug, locale) : null;
  const holder = shop ? await guestCouponHolder(shop.id, member, s.data.couponProof) : null;
  return previewBooking(r.data, s.data, new Date(), locale, member, holder);
}

export async function submitAction(
  ref: unknown,
  selection: unknown,
  contact: unknown,
  idempotencyKey: unknown,
  lang: unknown,
): Promise<Extract<SubmitResult, { ok: false }>> {
  const locale = localeFrom(lang);
  // 電話専営モード：ネット予約の送信は受け付けない
  if (PHONE_ONLY_MODE) return invalid(locale);
  const r = RefSchema.safeParse(ref);
  const s = SelectionSchema.safeParse(selection);
  const c = ContactSchema.safeParse(contact);
  const key = z.uuid().safeParse(idempotencyKey);
  if (!r.success || !s.success || !c.success || !key.success) return invalid(locale);
  const phone = normalizePhone(c.data.phone);
  if (!phone) return { ok: false, message: guestMessages[locale].reserve.phoneInvalid };
  const ip = await clientIp();
  if (await isLimited(RATE_LIMITS.bookingPerClient, ip)) return { ok: false, message: guestMessages[locale].errors.tooManySubmits };
  const contactData = { phone, name: c.data.name || null, note: c.data.note || null };
  const member = await getCurrentMember();
  const shop = s.data.couponCodes?.length ? await getPublicShopBySlug(r.data.shopSlug, locale) : null;
  const holder = shop ? await guestCouponHolder(shop.id, member, s.data.couponProof) : null;
  const result = await submitBooking(r.data, s.data, contactData, key.data, new Date(), locale, member, holder);
  if (!result.ok) return result;
  await recordHit(RATE_LIMITS.bookingPerClient, ip);
  // 令牌只进 httpOnly cookie，不回传给浏览器脚本；完成页凭它显示（URL 里不带任何预约信息）
  if (result.guestToken) await rememberGuestToken(result.guestToken);
  redirect(localizedPath("/reserve/complete", locale));
}
