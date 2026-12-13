import type { MetadataRoute } from "next";
import type { Locale } from "@/i18n/config";
import type { SitemapVideo } from "@/server/content/submissions";

export type SitemapVideoEntry = NonNullable<MetadataRoute.Sitemap[number]["videos"]>[number];

/**
 * sitemap 的视频扩展条目组装（SEO 审计 2026-12-13），纯函数便于单测：
 * - thumbnail_loc 是必填项：用女孩本人的公开主写真；没有公开写真的女孩，其视频不入图（没有合法缩略图来源）。
 * - family_friendly 一律 "no"：出演者视频无法逐条自动分级，按保守口径标注
 *   （成人服务视频只应在 SafeSearch 关闭时展示；审计记录见 docs/research/seo-safesearch-audit-20261213.md）。
 * - content_loc 指向公开视频文件；该文件对搜索引擎爬虫开放抓取（媒体路由的爬虫豁免）。
 */
export function buildCastVideoEntries(
  videos: readonly SitemapVideo[],
  primaryPhotoSrc: ReadonlyMap<string, string>,
  locale: Locale,
  abs: (path: string) => string,
): Map<string, SitemapVideoEntry[]> {
  const out = new Map<string, SitemapVideoEntry[]>();
  for (const v of videos) {
    const thumb = primaryPhotoSrc.get(v.castId);
    if (!thumb) continue;
    const entry: SitemapVideoEntry = {
      title: `${v.stageName}（${v.shopName}）`,
      thumbnail_loc: abs(thumb),
      description:
        locale === "zh"
          ? `${v.stageName} 的个人资料视频（${v.shopName}）`
          : `${v.stageName}のプロフィール動画（${v.shopName}）`,
      content_loc: abs(`/media/p/${v.publicKey}/video`),
      ...(v.durationMs ? { duration: Math.max(1, Math.round(v.durationMs / 1000)) } : {}),
      ...(v.reviewedAt ? { publication_date: v.reviewedAt.toISOString() } : {}),
      family_friendly: "no",
    };
    out.set(v.castId, [...(out.get(v.castId) ?? []), entry]);
  }
  return out;
}
