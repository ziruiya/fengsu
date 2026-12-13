/**
 * 全站日语单语言（2026-12-13 用户定版：删除中文版与语言切换，全站只留日语）。
 * 用法与客人端 URL 方案见 docs/i18n.md。此文件不含服务端依赖，客户端组件也可引用。
 */

export const LOCALES = ["ja"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "ja";

/** HTML lang / hreflang 值 */
export const HTML_LANG: Record<Locale, string> = { ja: "ja" };

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/**
 * 定义一组文案（现只有日语，日文为唯一源）。
 * 文案可以是字符串，或带参数、返回字符串的函数。
 */
export function defineMessages<T>(m: { ja: T }): Record<Locale, T> {
  return m;
}
