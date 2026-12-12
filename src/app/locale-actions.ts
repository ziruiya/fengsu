"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "@/i18n/config";
import { safeInternalPath as safePath } from "@/lib/request-meta";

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
  let back = safePath(formData.get("back"));
  if (!back) {
    const h = await headers();
    try {
      const ref = new URL(h.get("referer") ?? "");
      if (ref.host === h.get("host")) back = safePath(ref.pathname + ref.search);
    } catch {
      // Referer 缺失或不合法：回首页
    }
  }
  redirect(dropResultCodes(back ?? "/"));
}

/** 操作结果码（?ok= / ?err=）是一次性的提示，切换语言后不再重复显示 */
function dropResultCodes(path: string): string {
  const url = new URL(path, "http://x");
  url.searchParams.delete("ok");
  url.searchParams.delete("err");
  return `${url.pathname}${url.search}${url.hash}`;
}
