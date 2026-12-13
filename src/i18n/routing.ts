import { DEFAULT_LOCALE, HTML_LANG, type Locale } from "./config";

/**
 * 客人端（公开页）的 URL 方案：全站日语单语言（2026-12-13 定版），URL 无语言前缀：
 *   /shop/komaki が正本。/ja/... 不存在（由 proxy 301 到无前缀），避免同一内容两个 URL。
 *   旧 /zh/... 路径已删除，无对应路由（404）。
 */

/** 路径不带语言前缀：locale 恒为默认语言（ja），path 原样返回 */
export function splitLocalePath(pathname: string): { locale: Locale; path: string } {
  return { locale: DEFAULT_LOCALE, path: pathname };
}

/** 站内路径 → 公开 URL 路径（单语言：原样返回，可带 ?query / #hash） */
export function localizedPath(path: string, locale: Locale): string {
  void locale; // 单语言：恒为日语 URL（保留参数兼容既有调用方）
  return path.startsWith("/") ? path : `/${path}`;
}

/**
 * 公开页 metadata.alternates：canonical 指向日语 URL，languages 只列日语与 x-default（日语）。
 * 用法：export async function generateMetadata(...) { return { alternates: publicAlternates("/shop/komaki", lang) } }
 * 需在根 layout 设 metadataBase（APP_BASE_URL）后输出为绝对 URL。
 */
export function publicAlternates(path: string, locale: Locale) {
  return {
    canonical: localizedPath(path, locale),
    languages: {
      [HTML_LANG.ja]: localizedPath(path, "ja"),
      "x-default": localizedPath(path, DEFAULT_LOCALE),
    },
  };
}
