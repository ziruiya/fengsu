import "server-only";
import { cookies } from "next/headers";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from "./config";

/**
 * 管理端・女孩端・登录页的当前语言：Cookie（切换器写入）→ 默认日语。
 * 不看 Accept-Language：店员与女孩的画面语言要稳定，由本人选择。
 * 客人端（公开页）不要用这个——语言由 URL 决定（见 routing.ts）。
 */
export async function getLocale(): Promise<Locale> {
  const v = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(v) ? v : DEFAULT_LOCALE;
}
