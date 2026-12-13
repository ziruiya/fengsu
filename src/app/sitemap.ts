import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { diaryPath, listSitemapDiaries } from "@/server/content/diaries";
import { getCastPrimaryPhotos, listSitemapVideos } from "@/server/content/submissions";
import { buildCastVideoEntries, type SitemapVideoEntry } from "@/lib/video-sitemap";
import { query } from "@/server/db";
import { listAreaPaths } from "@/server/guest/area";
import { listStationPaths } from "@/server/guest/station";
import { absoluteUrl } from "@/lib/site";
import { LOCALES, type Locale } from "@/i18n/config";
import { localizedPath, publicAlternates } from "@/i18n/routing";
import { publicCastSql, publicShopSql } from "@/server/site-shop";

/**
 * sitemap.xml（14.1.4）：每次请求按当前数据生成——新店、新女孩、新着陆页自动入图。
 * 只含公开内容页（预约流程/查询/筛选结果页不入图）。
 * 女孩页条目带视频扩展（公开中视频，family_friendly=no；无公开写真的女孩不入图，见 lib/video-sitemap）。
 * 中日两种语言的 URL 都列出，每条带 hreflang 互指（日文无前缀为 x-default，docs/i18n.md §4）。
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [shops, casts, areas, stations, diaries, sitemapVideos] = await Promise.all([
    query<{ slug: string }>(`SELECT s.slug FROM shops s WHERE ${publicShopSql("s")} ORDER BY s.slug`),
    query<{ id: string }>(
      `SELECT c.id FROM casts c JOIN shops s ON s.id = c.home_shop_id
        WHERE c.status = 'active' AND c.profile_public AND ${publicCastSql("c", "s")} ORDER BY c.home_shop_id, c.sort, c.stage_name`,
    ),
    listAreaPaths(),
    listStationPaths(),
    listSitemapDiaries(),
    listSitemapVideos(),
  ]);
  const entry = (
    path: string,
    changeFrequency: "hourly" | "daily" | "weekly",
    priority: number,
    videosFor?: (locale: Locale) => SitemapVideoEntry[] | undefined,
  ) =>
    LOCALES.map((locale) => {
      const videos = videosFor?.(locale);
      return {
        url: absoluteUrl(localizedPath(path, locale)),
        changeFrequency,
        priority,
        ...(videos?.length ? { videos } : {}),
        alternates: {
          languages: Object.fromEntries(
            Object.entries(publicAlternates(path, locale).languages).map(([lang, p]) => [lang, absoluteUrl(p)]),
          ),
        },
      };
    });
  // 视频扩展：缩略图用女孩公开主写真（按女孩批量取一次），按条目语言生成标题/描述
  const primaryPhotos = await getCastPrimaryPhotos([...new Set(sitemapVideos.map((v) => v.castId))]);
  const photoSrc = new Map([...primaryPhotos].map(([id, photo]) => [id, photo.src] as const));
  const videosByLocale = new Map(
    LOCALES.map((locale) => [locale, buildCastVideoEntries(sitemapVideos, photoSrc, locale, absoluteUrl)] as const),
  );
  return [
    ...entry("/", "daily", 1),
    ...areas.flatMap((a) => entry(a.path, "daily", 0.8)),
    ...stations.flatMap((a) => entry(a.path, "daily", 0.7)),
    ...shops.flatMap((s) => [
      ...entry(`/shop/${s.slug}`, "hourly", 0.9),
      ...entry(`/shop/${s.slug}/girls`, "hourly", 0.8),
      ...entry(`/shop/${s.slug}/schedule`, "hourly", 0.8),
      ...entry(`/shop/${s.slug}/price`, "weekly", 0.7),
      ...entry(`/shop/${s.slug}/info`, "weekly", 0.6),
    ]),
    ...diaries.flatMap((d) => entry(diaryPath(d.castId, d.id), "weekly", 0.6).map((item) => ({
      ...item,
      lastModified: d.publishedAt,
    }))),
    ...casts.flatMap((c) =>
      entry(`/girl/${c.id}`, "daily", 0.7, (locale) => videosByLocale.get(locale)?.get(c.id)),
    ),
  ];
}
