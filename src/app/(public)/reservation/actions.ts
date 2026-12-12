"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import {
  cancelBooking,
  clientKeyOf,
  LOCKED_MESSAGE,
  lookupBooking,
  NOT_FOUND_MESSAGE,
  type Credential,
  type GuestBookingView,
} from "@/server/guest/booking";
import { parseBookingRef, parseLast4 } from "@/lib/guest-booking";
import { readGuestTokens } from "@/lib/guest-cookie";

export type LookupState = { view?: GuestBookingView; error?: string; ref?: string; last4?: string; notice?: string } | undefined;

/** 限流用的来源：反向代理传入的客户端 IP（部署时确认代理会覆盖 x-forwarded-for） */
async function clientKey() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  return clientKeyOf(ip);
}

async function refCredential(refInput: string, last4Input: string): Promise<Credential | null> {
  const ref = parseBookingRef(refInput);
  const last4 = parseLast4(last4Input);
  if (!ref || !last4) return null;
  return { kind: "ref", ...ref, last4, clientKey: await clientKey() };
}

/** 照会（intent=lookup）与照会结果上的取消（intent=cancel，再次凭「予約番号＋下4桁」验证，失败同样计入限流） */
export async function lookupAction(_prev: LookupState, formData: FormData): Promise<LookupState> {
  const ref = String(formData.get("ref") ?? "");
  const last4 = String(formData.get("last4") ?? "");
  const cred = await refCredential(ref, last4);
  if (!cred) return { error: "予約番号（例：1024-7391）と電話番号の下4桁を入力してください。", ref, last4 };
  if (formData.get("intent") === "cancel") {
    const c = await cancelBooking(cred);
    if (c.ok) {
      refresh(); // 同一画面上「この端末でのご予約」也随之更新
      return { view: c.view, ref, last4, notice: "キャンセルしました。" };
    }
    const again = await lookupBooking(cred);
    return { error: c.message, view: again.ok ? again.view : undefined, ref, last4 };
  }
  const r = await lookupBooking(cred);
  if (!r.ok) return { error: r.error === "locked" ? LOCKED_MESSAGE : NOT_FOUND_MESSAGE, ref, last4 };
  return { view: r.view, ref, last4 };
}

/** 本机（cookie 凭证）预约的取消 */
export async function cancelOwnAction(_prev: LookupState, formData: FormData): Promise<LookupState> {
  const bookingRef = String(formData.get("bookingRef") ?? "");
  // 令牌不出服务端：逐个本机令牌找到对应那一件
  for (const token of await readGuestTokens()) {
    const r = await lookupBooking({ kind: "token", token });
    if (r.ok && r.view.bookingRef === bookingRef) {
      const c = await cancelBooking({ kind: "token", token });
      if (!c.ok) return { error: c.message, view: r.view };
      refresh();
      return { view: c.view, notice: "キャンセルしました。" };
    }
  }
  return { error: NOT_FOUND_MESSAGE };
}
