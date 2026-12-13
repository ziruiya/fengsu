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
 * 以及中日 hreflang（日文无前缀为 x-default，中文 /zh）。path 传不带语言前缀的路径。
 */
export function publicMetadata(input: { title: string; description: string; path: string; locale: Locale }): Metadata {
  const url = localizedPath(input.path, input.locale);
  return {
    title: input.title,
    description: input.description,
    alternates: publicAlternates(input.path, input.locale),
    robots: publicRobots(),
    openGraph: {
      title: input.title,
      description: input.description,
      url,
      siteName: SITE_NAME,
      locale: input.locale === "zh" ? "zh_CN" : "ja_JP",
      type: "website",
    },
  };
}

/** proxy 写入的「去掉语言前缀的当前路径（含 query）」，给语言切换链接用 */
export const PUBLIC_PATH_HEADER = "x-fs-public-path";

/** JSON-LD 序列化：把 < 转义，防止数据里的字符串闭合 script 标签 */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
