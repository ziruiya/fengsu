"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "@/i18n/config";

const safePath = (p: string | null | undefined) =>
  p && p.startsWith("/") && !p.startsWith("//") && !p.includes("\\") ? p : null;

/**
 * 语言切换（管理端・女孩端・登录页）：写 Cookie 后回到原页面。
 * 回到哪里：表单里的 back（站内相对路径）→ 同站 Referer 的路径 → "/"。
 */
export async function setLocaleAction(formData: FormData): Promise<void> {
  const lang = formData.get("lang");
  if (isLocale(lang)) {
    (await cookies()).set(LOCALE_COOKIE, lang, {
      path: "/",
      maxAge: LOCALE_COOKIE_MAX_AGE,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }
  let back = safePath(formData.get("back") as string | null);
  if (!back) {
    const h = await headers();
    try {
      const ref = new URL(h.get("referer") ?? "");
      if (ref.host === h.get("host")) back = safePath(ref.pathname + ref.search);
    } catch {
      // Referer 缺失或不合法：回首页
    }
  }
  redirect(back ?? "/");
}
