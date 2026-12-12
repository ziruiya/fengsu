import "server-only";
import { cache } from "react";
import { listPublicShops, type PublicShopListItem } from "../shops";
import { businessDateOf } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";

/** 同一请求内首页 / 着陆页 / 导线共用一次店铺列表查询 */
export const publicShops = cache(listPublicShops);

export type AreaPage = { areaSlug: string; genreSlug: string | null; prefecture: string; city: string; genre: string | null; shops: PublicShopListItem[] };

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
  return {
    areaSlug,
    genreSlug,
    prefecture: shops[0].prefecture,
    city: shops[0].city,
    genre: genreSlug ? shops[0].genre : null,
    shops,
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
