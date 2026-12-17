import type { Metadata } from "next";
import type { Locale } from "@/i18n/config";
import { localizedPath, publicAlternates } from "@/i18n/routing";

/**
 * 站点级 SEO 配置（计划书 §14.1）。全部走环境变量，改配置不改代码：
 * - SITE_INDEXABLE=true 才允许搜索引擎收录公开页（默认 false：试点期全站 noindex、robots 全禁）。
 *   robots.txt 在构建时生成，切换后需重新构建/部署。
 * - APP_BASE_URL：正本域名（canonical / sitemap / JSON-LD 的绝对 URL；www/非 www、http/https 只留这一个）。
 * - SITE_NAME：集团站名（title 后缀）。
 */
export const SITE_NAME = process.env.SITE_NAME || "テストグループ（開発環境）";

export function siteIndexable(): boolean {
  return process.env.SITE_INDEXABLE === "true";
}

/** 開発環境バッジ（layout の devBadge）の表示可否：公開運用態（SITE_INDEXABLE=true）では表示しない */
export function showDevBadge(): boolean {
  return !siteIndexable();
}

export function baseUrl(): URL {
  return new URL(process.env.APP_BASE_URL || "http://localhost:3000");
}

export function absoluteUrl(path: string): string {
  return new URL(path, baseUrl()).toString();
}

/** 公开内容页：开关打开才 index；预约流程/查询/管理/女孩端/登录一律 noindex（14.1.4） */
export const publicRobots = (): Metadata["robots"] =>
  siteIndexable() ? { index: true, follow: true } : { index: false, follow: false };
export const privateRobots: Metadata["robots"] = { index: false, follow: false };

/** 不对外收录的路径（robots.txt 与 sitemap 共用） */
export const PRIVATE_PATHS = ["/admin", "/cast", "/login", "/reserve", "/reservation", "/zh/reserve", "/zh/reservation", "/member", "/zh/member"];

/**
 * 公开页的 metadata：唯一 title、description、canonical（筛选参数页 canonical 到正本页，14.1.8），
 * 以及 hreflang（日文无前缀为 x-default）。path 传不带语言前缀的路径。
 */
/**
 * title 二重付加の解消（SEO 小修 F4）：根 layout の title テンプレは `%s | ${SITE_NAME}`。
 * 単店モードでは SITE_NAME＝店名なので、既に店名（＝SITE_NAME）を含む title に接尾辞を付けると店名が二重になる。
 * その場合は absolute にしてテンプレを bypass する。店名を含まない title は文字列のまま返し、
 * テンプレ（多店モードではグループ名接尾辞）が従来どおり効く。
 */
export function resolvePublicTitle(title: string, siteName: string = SITE_NAME): Metadata["title"] {
  const name = siteName?.trim();
  return name && title.includes(name) ? { absolute: title } : title;
}

export function publicMetadata(input: { title: string; description: string; path: string; locale: Locale }): Metadata {
  const url = localizedPath(input.path, input.locale);
  return {
    title: resolvePublicTitle(input.title),
    description: input.description,
    alternates: publicAlternates(input.path, input.locale),
    robots: publicRobots(),
    openGraph: {
      title: input.title,
      description: input.description,
      url,
      siteName: SITE_NAME,
      locale: "ja_JP",
      type: "website",
    },
  };
}

/**
 * BreadcrumbList JSON-LD（SEO 着地批 2026-12-16）：与可见的 Breadcrumbs 组件的项目一一对应。
 * path 传不带语言前缀的路径，内部按 locale 生成绝对 URL。
 */
export function breadcrumbJsonLd(items: { name: string; path: string }[], locale: Locale) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: absoluteUrl(localizedPath(it.path, locale)),
    })),
  };
}

/**
 * robots.txt のホスト別出し分け（SEO 着地批 2026-12-16、纯函数・単体テスト対象）。
 * - SITE_INDEXABLE≠true：全ホスト全 Disallow（现行挙動）。
 * - indexable かつ リクエストホストが APP_BASE_URL のホストと一致：公開ルール（allow＋PRIVATE_PATHS＋sitemap）。
 * - indexable でも別ホスト（demo 等）：全 Disallow（重複コンテンツ・誤収録防止）。
 * - hostHeader が無い・空・空白のみの場合も全 Disallow（fail-open にしない：ホスト不明は公開しない）。
 */
export function buildRobotsTxt(hostHeader: string | null | undefined): string {
  const denyAll = "User-agent: *\nDisallow: /\n";
  if (!siteIndexable()) return denyAll;
  const canonicalHost = baseUrl().host.toLowerCase();
  const host = hostHeader?.trim().toLowerCase();
  if (!host) return denyAll;
  if (host !== canonicalHost) return denyAll;
  const lines = [
    "User-agent: *",
    "Allow: /",
    ...PRIVATE_PATHS.map((p) => `Disallow: ${p}`),
    "",
    `Sitemap: ${absoluteUrl("/sitemap.xml")}`,
    // 画像 sitemap（SEO A8）：image:title を出すため主 sitemap と分けて宣言する
    `Sitemap: ${absoluteUrl("/sitemap-images.xml")}`,
    "",
  ];
  return lines.join("\n");
}

/**
 * ItemList JSON-LD（SEO A10）：一覧ページ（女の子一覧・エリア店舗一覧）の可視リストと一致させる。
 * Review / AggregateRating は付けない（偽造評価の禁止、清单 C 组）。
 */
export function itemListJsonLd(name: string, items: { name: string; path: string }[], locale: Locale) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: items.length,
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      url: absoluteUrl(localizedPath(it.path, locale)),
    })),
  };
}

/** JSON-LD 序列化：把 < 转义，防止数据里的字符串闭合 script 标签 */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
