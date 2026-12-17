"use server";

import { redirect } from "next/navigation";
import { PHONE_ONLY_MODE } from "@/lib/features";
import { z } from "zod";
import { endMemberSession, getCurrentMember, startMemberSession } from "@/lib/auth/member-session";
import { normalizePhone, parseBookingRef, parseLast4 } from "@/lib/guest-booking";
import { clientIp } from "@/lib/request-meta";
import { isLocale, type Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { memberMessages } from "@/i18n/messages/member";
import { authenticateMember, memberCorporations, registerMember, setFavorite } from "@/server/members";
import { claimMemberBooking, clientKeyOf } from "@/server/guest/booking";
import { clearHits, isLimited, RATE_LIMITS, recordHit } from "@/server/security/rate-limit";

const input = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
};
const loginAccount = { ...RATE_LIMITS.loginPerAccount, bucket: "member_login_account" };
const loginClient = { ...RATE_LIMITS.loginPerClient, bucket: "member_login_client" };
const registration = { ...loginClient, bucket: "member_register_client" };
const claims = { bucket: "member_claim", max: 20, windowSeconds: 3600 };
const girlPath = (value: string) => z.uuid().safeParse(value).success ? `/girl/${value}` : "/member";

export async function memberAuthAction(locale: Locale, mode: "register" | "login", _: string | null, form: FormData): Promise<string> {
  if (!isLocale(locale)) locale = "ja";
  // 電話専営モード：会員登録・ログインは受け付けない
  if (PHONE_ONLY_MODE) redirect(localizedPath("/phone-guide", locale));
  const t = memberMessages[locale];
  const phone = normalizePhone(input(form, "phone").slice(0, 41));
  const password = input(form, "password");
  const ip = await clientIp();
  let id: string | null;
  if (mode === "register") {
    const name = input(form, "name").trim();
    const chosen = input(form, "corporation");
    const corpId = chosen || (await memberCorporations())[0]?.id;
    if (!phone || password.length < 8 || password.length > 128 || !name || name.length > 50 ||
        !z.uuid().safeParse(corpId).success || !corpId || await isLimited(registration, ip)) return t.registerFailed;
    await recordHit(registration, ip);
    const result = await registerMember({ phone, password, name, corporationId: corpId, smsCode: input(form, "smsCode").slice(0, 12) });
    if (result === "sms") return t.smsUnavailable;
    if (result === "invalid") return t.registerFailed;
    id = result.id;
  } else {
    if (!phone || !password || password.length > 128 ||
        await isLimited(loginAccount, phone) || await isLimited(loginClient, ip)) return t.loginFailed;
    id = await authenticateMember(phone, password);
    if (!id) {
      await Promise.all([recordHit(loginAccount, phone), recordHit(loginClient, ip)]);
      return t.loginFailed;
    }
    await clearHits(loginAccount, phone);
  }
  await startMemberSession(id);
  redirect(localizedPath(girlPath(input(form, "girl")), locale));
}

export async function logoutMemberAction(locale: Locale) {
  await endMemberSession();
  redirect(localizedPath("/member/login", isLocale(locale) ? locale : "ja"));
}

export async function claimMemberAction(locale: Locale, _: string | null, form: FormData): Promise<string> {
  if (!isLocale(locale)) locale = "ja";
  if (PHONE_ONLY_MODE) redirect(localizedPath("/phone-guide", locale));
  const member = await getCurrentMember();
  if (!member) redirect(localizedPath("/member/login", locale));
  const ref = parseBookingRef(input(form, "ref").slice(0, 40));
  const last4 = parseLast4(input(form, "last4").slice(0, 12));
  const failed = memberMessages[locale].claimFailed;
  if (!ref || !last4 || await isLimited(claims, member.id)) return failed;
  await recordHit(claims, member.id);
  if (!(await claimMemberBooking(member, { kind: "ref", ...ref, last4, clientKey: clientKeyOf(await clientIp()) }))) return failed;
  redirect(`${localizedPath("/member", locale)}?claimed=1`);
}

export async function favoriteAction(locale: Locale, castId: string, saved: boolean, fromMember = false) {
  if (PHONE_ONLY_MODE) return;
  if (!isLocale(locale)) locale = "ja";
  if (!z.uuid().safeParse(castId).success) return;
  const member = await getCurrentMember();
  if (!member) redirect(`${localizedPath("/member/login", locale)}?girl=${castId}`);
  await setFavorite(member.id, castId, saved === true);
  redirect(localizedPath(fromMember ? "/member" : girlPath(castId), locale));
}
