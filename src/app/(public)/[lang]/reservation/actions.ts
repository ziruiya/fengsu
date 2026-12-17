"use server";

import { PHONE_ONLY_MODE } from "@/lib/features";

import { refresh } from "next/cache";
import { cancelBooking, clientKeyOf, findByCredential, lookupBooking, type Credential, type GuestBookingView } from "@/server/guest/booking";
import { getPool } from "@/server/db";
import { reviewDimensions, reviewStatus, type ReviewState } from "@/server/guest/reviews";
import { parseBookingRef, parseLast4 } from "@/lib/guest-booking";
import { readGuestTokens } from "@/lib/guest-cookie";
import { clientIp } from "@/lib/request-meta";
import { isLocale, type Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";

/** 表单里的 hidden lang（ja / zh），决定结果与报错的语言 */
const localeOf = (formData: FormData): Locale => {
  const v = formData.get("lang");
  return isLocale(v) ? v : "ja";
};

export type LookupState = { view?: GuestBookingView; error?: string; ref?: string; last4?: string; notice?: string; review?: ReviewState | null; dimensions?: Awaited<ReturnType<typeof reviewDimensions>> } | undefined;

/** 限流用的来源：可信反向代理追加的客户端 IP（见 src/lib/request-meta.ts） */
async function clientKey() {
  return clientKeyOf(await clientIp());
}

async function refCredential(refInput: string, last4Input: string): Promise<Credential | null> {
  const ref = parseBookingRef(refInput);
  const last4 = parseLast4(last4Input);
  if (!ref || !last4) return null;
  return { kind: "ref", ...ref, last4, clientKey: await clientKey() };
}

/** 照会（intent=lookup）与照会结果上的取消（intent=cancel，再次凭「予約番号＋下4桁」验证，失败同样计入限流） */
export async function lookupAction(_prev: LookupState, formData: FormData): Promise<LookupState> {
  const locale = localeOf(formData);
  const t = guestMessages[locale];
  // 電話専営モード：ネット照会・キャンセルは受け付けない（確認はお電話で）
  if (PHONE_ONLY_MODE) return { error: t.lookup.inputError };
  const ref = String(formData.get("ref") ?? "");
  const last4 = String(formData.get("last4") ?? "");
  const cred = await refCredential(ref, last4);
  if (!cred) return { error: t.lookup.inputError, ref, last4 };
  if (formData.get("intent") === "cancel") {
    const c = await cancelBooking(cred, locale);
    if (c.ok) {
      refresh(); // 同一画面上「この端末でのご予約」也随之更新
      return { view: c.view, ref, last4, notice: t.lookup.cancelled };
    }
    const again = await lookupBooking(cred, locale);
    return { error: c.message, view: again.ok ? again.view : undefined, ref, last4 };
  }
  const r = await findByCredential(getPool(), cred, false, locale);
  if (!r.ok) return { error: r.error === "locked" ? t.errors.locked : t.errors.notFound, ref, last4 };
  if (r.view.status !== "completed") return { view: r.view, ref, last4 };
  const review = await reviewStatus(r.id);
  return { view: r.view, ref, last4, review, dimensions: review ? undefined : await reviewDimensions(locale) };
}

/** 本机（cookie 凭证）预约的取消 */
export async function cancelOwnAction(_prev: LookupState, formData: FormData): Promise<LookupState> {
  const locale = localeOf(formData);
  const t = guestMessages[locale];
  // 電話専営モード：ネットキャンセルは受け付けない（お電話で）
  if (PHONE_ONLY_MODE) return { error: t.lookup.inputError };
  const bookingRef = String(formData.get("bookingRef") ?? "");
  // 令牌不出服务端：逐个本机令牌找到对应那一件
  for (const token of await readGuestTokens()) {
    const r = await lookupBooking({ kind: "token", token }, locale);
    if (r.ok && r.view.bookingRef === bookingRef) {
      const c = await cancelBooking({ kind: "token", token }, locale);
      if (!c.ok) return { error: c.message, view: r.view };
      refresh();
      return { view: c.view, notice: t.lookup.cancelled };
    }
  }
  return { error: t.errors.notFound };
}
