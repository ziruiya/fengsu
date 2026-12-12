import { DEFAULT_LOCALE, HTML_LANG, type Locale } from "./config";

/**
 * 客人端（公开页）的语言 URL 方案（SEO：每个 URL 只有一种语言，可被分别收录）：
 *   日语（默认）＝无前缀：/shop/komaki   中文＝/zh 前缀：/zh/shop/komaki
 *   /ja/... 不存在（由 proxy 301 到无前缀），避免同一内容两个 URL。
 * 管理端・女孩端・登录页不走 URL，用 Cookie 记住选择（不收录，URL 保持一套）。
 */

/** 带前缀的语言（默认语言不带前缀） */
export const PREFIXED_LOCALES = ["zh"] as const satisfies readonly Locale[];

/** "/zh/shop/x" → { locale: "zh", path: "/shop/x" }；无前缀 → 默认语言 */
export function splitLocalePath(pathname: string): { locale: Locale; path: string } {
  for (const l of PREFIXED_LOCALES) {
    if (pathname === `/${l}`) return { locale: l, path: "/" };
    if (pathname.startsWith(`/${l}/`)) return { locale: l, path: pathname.slice(l.length + 1) };
  }
  return { locale: DEFAULT_LOCALE, path: pathname };
}

/** 无语言的站内路径 → 该语言的公开 URL 路径（可带 ?query / #hash） */
export function localizedPath(path: string, locale: Locale): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  const { path: bare } = splitLocalePath(p.split(/[?#]/)[0]);
  const rest = p.slice(p.split(/[?#]/)[0].length);
  if (locale === DEFAULT_LOCALE) return bare + rest;
  return (bare === "/" ? `/${locale}` : `/${locale}${bare}`) + rest;
}

/**
 * 公开页 metadata.alternates：canonical 指向本语言 URL，languages 列出全部语言与 x-default（日语）。
 * 用法：export async function generateMetadata(...) { return { alternates: publicAlternates("/shop/komaki", lang) } }
 * 需在根 layout 设 metadataBase（APP_BASE_URL）后输出为绝对 URL。
 */
export function publicAlternates(path: string, locale: Locale) {
  return {
    canonical: localizedPath(path, locale),
    languages: {
      [HTML_LANG.ja]: localizedPath(path, "ja"),
      [HTML_LANG.zh]: localizedPath(path, "zh"),
      "x-default": localizedPath(path, DEFAULT_LOCALE),
    },
  };
}
