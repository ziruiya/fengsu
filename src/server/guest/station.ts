import "server-only";
import { query } from "../db";
import { getSiteShop, siteShopCondition, type PublicShopListItem } from "../shops";
import { publicShops } from "./area";
import { businessDateOf } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";

export type StationShop = PublicShopListItem & { walkMinutes: number | null };
export type LandingLink = { path: string; label: string };
export type StationPage = {
  slug: string;
  name: string;
  prefecture: string;
  city: string;
  genreSlug: string | null;
  genre: string | null;
  shops: StationShop[];
  /** 该站其他存在的駅×業種组合页（当前组合除外） */
  genreLinks: LandingLink[];
  /** 与本页店铺共用的其他车站（站间内链） */
  nearby: LandingLink[];
};

type StationRow = { id: string; slug: string; name: string; prefecture: string; city: string };

/**
 * 駅 / 駅×業種着陆页（§14.2）：该车站关联的公开店铺（店舗型＝徒歩分，無店舗型＝派遣可能）。
 * 没有公开店铺关联的车站、或业种组合不存在 → null（不生成空壳页）。
 */
export async function getStationPage(
  slug: string,
  genreSlug: string | null,
  now = new Date(),
  locale: Locale = "ja",
): Promise<StationPage | null> {
  const [st] = await query<StationRow>(
    `SELECT id, slug, fs_l10n(name, name_zh, $2) AS name, fs_l10n(prefecture, prefecture_zh, $2) AS prefecture,
            fs_l10n(city, city_zh, $2) AS city
       FROM stations WHERE slug = $1`,
    [slug, locale],
  );
  if (!st) return null;
  const links = await query<{ shop_id: string; walk_minutes: number | null }>(
    `SELECT shop_id, walk_minutes FROM shop_stations WHERE station_id = $1 ORDER BY sort`,
    [st.id],
  );
  const walk = new Map(links.map((l) => [l.shop_id, l.walk_minutes]));
  const atStation = (await publicShops(businessDateOf(now), locale)).filter((s) => walk.has(s.id));
  const shops = atStation
    .filter((s) => genreSlug === null || s.genreSlug === genreSlug)
    .map((s) => ({ ...s, walkMinutes: s.businessType === "store" ? (walk.get(s.id) ?? null) : null }))
    .sort((a, b) => (a.walkMinutes ?? 999) - (b.walkMinutes ?? 999));
  if (shops.length === 0) return null;
  const t = guestMessages[locale].station;
  const genres = new Map<string, string>();
  for (const s of atStation) if (s.genreSlug && s.genreSlug !== genreSlug) genres.set(s.genreSlug, s.genre);
  const nearby = await stationsOfShops(
    shops.map((s) => s.id),
    locale,
    st.id,
  );
  return {
    ...st,
    genreSlug,
    genre: genreSlug ? shops[0].genre : null,
    shops,
    genreLinks: [...genres].map(([g, name]) => ({ path: `/station/${st.slug}/${g}`, label: t.genreHeading(st.name, name) })),
    nearby: nearby.map((x) => ({ path: `/station/${x.slug}`, label: t.around(x.name) })),
  };
}

/** 这些店关联的车站（去重，按车站排序）。用于站间内链与エリア页「駅から探す」 */
export async function stationsOfShops(
  shopIds: string[],
  locale: Locale = "ja",
  excludeStationId: string | null = null,
): Promise<{ slug: string; name: string }[]> {
  if (shopIds.length === 0) return [];
  return query<{ slug: string; name: string }>(
    `SELECT st.slug, fs_l10n(st.name, st.name_zh, $2) AS name
       FROM stations st
      WHERE ($3::uuid IS NULL OR st.id <> $3)
        AND EXISTS (SELECT 1 FROM shop_stations ss WHERE ss.station_id = st.id AND ss.shop_id = ANY($1::uuid[]))
      ORDER BY st.sort, st.slug`,
    [shopIds, locale, excludeStationId],
  );
}

/** 存在的车站着陆页路径（sitemap / 店舗情報的导线） */
export async function listStationPaths(locale: Locale = "ja"): Promise<{ path: string; label: string }[]> {
  const site = await getSiteShop();
  const rows = await query<{ slug: string; name: string; genre_slug: string | null; genre: string }>(
    `SELECT DISTINCT st.slug, fs_l10n(st.name, st.name_zh, $1) AS name, s.genre_slug,
            fs_l10n(s.genre, s.genre_zh, $1) AS genre, st.sort
       FROM stations st JOIN shop_stations ss ON ss.station_id = st.id JOIN shops s ON s.id = ss.shop_id
      WHERE ${siteShopCondition("s", "$2")} ORDER BY st.sort, st.slug`,
    [locale, site?.id ?? null],
  );
  const t = guestMessages[locale].station;
  const out = new Map<string, string>();
  for (const r of rows) {
    out.set(`/station/${r.slug}`, t.around(r.name));
    if (r.genre_slug) out.set(`/station/${r.slug}/${r.genre_slug}`, t.genreHeading(r.name, r.genre));
  }
  return [...out].map(([path, label]) => ({ path, label }));
}

/** 某店关联的车站（店舗情報页显示「最寄り駅／派遣可能駅」） */
export async function listShopStations(
  shopId: string,
  locale: Locale = "ja",
): Promise<{ slug: string; name: string; walkMinutes: number | null }[]> {
  const rows = await query<{ slug: string; name: string; walk_minutes: number | null }>(
    `SELECT st.slug, fs_l10n(st.name, st.name_zh, $2) AS name, ss.walk_minutes FROM shop_stations ss JOIN stations st ON st.id = ss.station_id
      WHERE ss.shop_id = $1 ORDER BY ss.sort, st.sort`,
    [shopId, locale],
  );
  return rows.map((r) => ({ slug: r.slug, name: r.name, walkMinutes: r.walk_minutes }));
}
