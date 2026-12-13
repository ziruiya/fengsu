import "server-only";
import { cache } from "react";
import { listPublicShops, type PublicShopListItem } from "../shops";
import { businessDateOf } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";
import { stationsOfShops, type LandingLink } from "./station";

/** 同一请求内首页 / 着陆页 / 导线共用一次店铺列表查询 */
export const publicShops = cache(listPublicShops);

export type AreaPage = {
  areaSlug: string;
  genreSlug: string | null;
  prefecture: string;
  city: string;
  genre: string | null;
  shops: PublicShopListItem[];
  /** 同エリア其他存在的エリア×業種组合页（当前组合除外） */
  genreLinks: LandingLink[];
  /** 本页店铺关联的车站着陆页 */
  stations: LandingLink[];
};

/**
 * エリア / エリア×業種着陆页（§14.2 长尾结构）。只有真实存在公开店铺的组合才有页面（禁止空壳页）。
 */
export async function getAreaPage(
  areaSlug: string,
  genreSlug: string | null,
  now = new Date(),
  locale: Locale = "ja",
): Promise<AreaPage | null> {
  const all = await publicShops(businessDateOf(now), locale);
  const shops = all.filter((s) => s.areaSlug === areaSlug && (genreSlug === null || s.genreSlug === genreSlug));
  if (shops.length === 0) return null;
  const m = guestMessages[locale];
  const city = shops[0].city;
  const genres = new Map<string, string>();
  for (const s of all) if (s.areaSlug === areaSlug && s.genreSlug && s.genreSlug !== genreSlug) genres.set(s.genreSlug, s.genre);
  const stations = await stationsOfShops(
    shops.map((s) => s.id),
    locale,
  );
  return {
    areaSlug,
    genreSlug,
    prefecture: shops[0].prefecture,
    city,
    genre: genreSlug ? shops[0].genre : null,
    shops,
    genreLinks: [...genres].map(([g, name]) => ({ path: `/area/${areaSlug}/${g}`, label: m.area.genreTitle(city, name) })),
    stations: stations.map((x) => ({ path: `/station/${x.slug}`, label: m.station.around(x.name) })),
  };
}

/** 所有存在的着陆页路径（sitemap / 首页导线用） */
export async function listAreaPaths(now = new Date(), locale: Locale = "ja"): Promise<{ path: string; label: string }[]> {
  const shops = await publicShops(businessDateOf(now), locale);
  const t = guestMessages[locale].area;
  const out = new Map<string, string>();
  for (const s of shops) {
    if (!s.areaSlug) continue;
    out.set(`/area/${s.areaSlug}`, t.label(s.prefecture, s.city));
    if (s.genreSlug) out.set(`/area/${s.areaSlug}/${s.genreSlug}`, t.genreTitle(s.city, s.genre));
  }
  return [...out].map(([path, label]) => ({ path, label }));
}
