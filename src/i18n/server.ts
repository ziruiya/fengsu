import "server-only";
import { DEFAULT_LOCALE, type Locale } from "./config";

/**
 * 管理端・女孩端・登录页的当前语言：全站日语单语言（2026-12-13 定版），
 * 不再有 Cookie 切换，恒为日语。客人端（公开页）语言由 URL 决定（见 routing.ts）。
 */
export async function getLocale(): Promise<Locale> {
  return DEFAULT_LOCALE;
}
