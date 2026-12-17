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
import { getSiteShop, siteCastCondition, siteShopCondition } from "@/server/shops";
import { latestOf } from "@/lib/seo-sitemap";
import { columnArticlesForSite } from "@/lib/column";
import {
  castLastModified,
  couponsLastModified,
  girlsLastModified,
  priceLastModified,
  scheduleLastModified,
} from "@/server/guest/sitemap-data";

/**
 * sitemap.xml（14.1.4）：每次请求按当前数据生成——本站的新女孩、新着陆页自动入图（单店化 B-3：只含本站）。
 * 只含公开内容页（预约流程/查询/筛选结果页不入图）。
 * 女孩页条目带视频扩展（公开中视频，family_friendly=no；无公开写真的女孩不入图，见 lib/video-sitemap）。
 * 只列日语 URL（无前缀），每条带 hreflang（x-default＝日语，2026-12-13 单语言定版）。
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const siteId = (await getSiteShop())?.id ?? null;
  const [shops, casts, areas, stations, diaries, sitemapVideos, scheduleAt, priceAt, girlsAt, couponsAt, castAt] =
    await Promise.all([
    query<{ slug: string }>(`SELECT s.slug FROM shops s WHERE ${siteShopCondition("s", "$1")} ORDER BY s.slug`, [siteId]),
    query<{ id: string }>(
      `SELECT c.id FROM casts c JOIN shops s ON s.id = c.home_shop_id
        WHERE c.status = 'active' AND c.profile_public AND ${siteCastCondition("c", "s", "$1")} ORDER BY c.home_shop_id, c.sort, c.stage_name`,
      [siteId],
    ),
    listAreaPaths(),
    listStationPaths(),
    listSitemapDiaries(),
    listSitemapVideos(),
    scheduleLastModified(),
    priceLastModified(),
    girlsLastModified(),
    couponsLastModified(),
    castLastModified(),
  ]);
  const siteSlug = (await getSiteShop())?.slug ?? null;
  const siteColumnArticles = columnArticlesForSite(siteSlug);
  const entry = (
    path: string,
    changeFrequency: "hourly" | "daily" | "weekly",
    priority: number,
    videosFor?: (locale: Locale) => SitemapVideoEntry[] | undefined,
    // 実データの更新時刻のみ（SEO A13/A14）。無ければ lastmod 自体を出さない。
    lastModified?: Date,
  ) =>
    LOCALES.map((locale) => {
      const videos = videosFor?.(locale);
      return {
        url: absoluteUrl(localizedPath(path, locale)),
        changeFrequency,
        priority,
        ...(lastModified ? { lastModified } : {}),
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
    ...areas.flatMap((a) => entry(a.path, "daily", 0.8)),
    ...stations.flatMap((a) => entry(a.path, "daily", 0.7)),
    // 店铺トップはトップ（/）に統合（単店化 A 档 2026-12-17）：公開店舗があれば根パス 6 件を 1 組だけ出す
    ...(shops.length > 0
      ? [
          // トップは出勤・女の子・日記の最新実更新を反映。店舗情報は実時刻が無いので lastmod 省略（A14）。
          ...entry("/", "daily", 1, undefined, latestOf(scheduleAt, girlsAt, ...diaries.map((d) => d.publishedAt))),
          ...entry("/girls", "hourly", 0.8, undefined, girlsAt ?? undefined),
          // 出勤页 lastmod は shifts の実作成/承認時刻のみ（A13、構築時刻で偽造しない）
          ...entry("/schedule", "hourly", 0.8, undefined, scheduleAt ?? undefined),
          ...entry("/price", "weekly", 0.7, undefined, priceAt ?? undefined),
          ...entry("/coupons", "weekly", 0.6, undefined, couponsAt ?? undefined),
          ...entry("/info", "weekly", 0.6),
          ...(siteColumnArticles.length > 0 ? entry("/column", "weekly", 0.6) : []),
        ]
      : []),
    ...diaries.flatMap((d) => entry(diaryPath(d.castId, d.id), "weekly", 0.6).map((item) => ({
      ...item,
      lastModified: d.publishedAt,
    }))),
    ...siteColumnArticles.flatMap((a) => entry(`/column/${a.slug}`, "weekly", 0.6, undefined, a.publishedDate)),
    ...casts.flatMap((c) =>
      entry(`/girl/${c.id}`, "daily", 0.7, (locale) => videosByLocale.get(locale)?.get(c.id), castAt.get(c.id)),
    ),
  ];
}
