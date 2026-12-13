import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { diaryPath, listSitemapDiaries } from "@/server/content/diaries";
import { query } from "@/server/db";
import { listAreaPaths } from "@/server/guest/area";
import { listStationPaths } from "@/server/guest/station";
import { absoluteUrl } from "@/lib/site";
import { LOCALES } from "@/i18n/config";
import { localizedPath, publicAlternates } from "@/i18n/routing";

/**
 * sitemap.xml（14.1.4）：每次请求按当前数据生成——新店、新女孩、新着陆页自动入图。
 * 只含公开内容页（预约流程/查询/筛选结果页不入图）。
 * 中日两种语言的 URL 都列出，每条带 hreflang 互指（日文无前缀为 x-default，docs/i18n.md §4）。
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [shops, casts, areas, stations, diaries] = await Promise.all([
    query<{ slug: string }>(`SELECT slug FROM shops WHERE is_public ORDER BY slug`),
    query<{ id: string }>(
      `SELECT c.id FROM casts c JOIN shops s ON s.id = c.home_shop_id
        WHERE c.status = 'active' AND c.profile_public AND s.is_public ORDER BY c.home_shop_id, c.sort, c.stage_name`,
    ),
    listAreaPaths(),
    listStationPaths(),
    listSitemapDiaries(),
  ]);
  const entry = (path: string, changeFrequency: "hourly" | "daily" | "weekly", priority: number) =>
    LOCALES.map((locale) => ({
      url: absoluteUrl(localizedPath(path, locale)),
      changeFrequency,
      priority,
      alternates: {
        languages: Object.fromEntries(
          Object.entries(publicAlternates(path, locale).languages).map(([lang, p]) => [lang, absoluteUrl(p)]),
        ),
      },
    }));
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
    ...casts.flatMap((c) => entry(`/girl/${c.id}`, "daily", 0.7)),
  ];
}
