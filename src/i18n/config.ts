/**
 * 中日双语（主人 2026-12-12 要求，全站三端可切换）。日语为默认。
 * 用法与客人端 URL 方案见 docs/i18n.md。此文件不含服务端依赖，客户端组件也可引用。
 */

export const LOCALES = ["ja", "zh"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "ja";

/** 管理端・女孩端・登录页记住选择用的 Cookie（一年） */
export const LOCALE_COOKIE = "fs_lang";
export const LOCALE_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

/** HTML lang / hreflang 值（中文为简体） */
export const HTML_LANG: Record<Locale, string> = { ja: "ja", zh: "zh-Hans" };

/** 切换器上的显示名：各自用本语言写，谁都认得出 */
export const LOCALE_LABELS: Record<Locale, string> = { ja: "日本語", zh: "中文" };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/**
 * 定义一组按语言分的文案。日语是源：中文必须与日语结构完全相同（少键/多键/函数签名不符都会编译失败）。
 * 文案可以是字符串，或带参数、返回字符串的函数。
 */
export function defineMessages<T>(m: { ja: T; zh: NoInfer<T> }): Record<Locale, T> {
  return m;
}
