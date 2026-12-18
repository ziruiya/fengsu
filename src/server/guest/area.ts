import "server-only";
import { cache } from "react";
import { listPublicShops, type PublicShopListItem } from "../shops";
import { businessDateOf } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";
import { stationsOfShops, type LandingLink } from "./station";
import { getShopPriceList } from "../pricing/display";

/** 同一请求内首页 / 着陆页 / 导线共用一次店铺列表查询 */
export const publicShops = cache(listPublicShops);

/** 区域页店铺卡的确定信息（Dot P0 对账）：最安コース価格 + 本エリアへの交通費（算出できない場合は null で行ごと出さない） */
export type AreaShopItem = PublicShopListItem & {
  minCourseYen: number | null;
  areaFeeYen: number | null;
};

export type AreaPage = {
  areaSlug: string;
  genreSlug: string | null;
  prefecture: string;
  city: string;
  genre: string | null;
  shops: AreaShopItem[];
  /** 同エリア其他存在的エリア×業種组合页（当前组合除外） */
  genreLinks: LandingLink[];
  /** 本页店铺关联的车站着陆页 */
  stations: LandingLink[];
};

/**
 * エリア / エリア×業種着陆页（§14.2 长尾结构）。只有真实存在公开店铺的组合才有页面（禁止空壳页）。
 */
/**
 * 派遣エリア着陆页の別名（豊田・三好店批 2026-12-17）：店舗の主エリア slug とは別に、
 * 実派遣エリアである市への着陆页を 1 枚だけ許す。対象店舗が本站に出ていない場合は null（空壳页禁止は維持）。
 */
const AREA_PAGE_ALIASES: Record<string, { shopSlug: string; city: string }> = {
  miyoshi: { shopSlug: "nukihime", city: "みよし市" },
  ogaki: { shopSlug: "yukihime", city: "大垣市" },
  // 名古屋・ラブジュエリー店批 2026-12-18：主エリア nagoya（名古屋市）への副着陆页として名駅エリアを 1 枚許す。
  meieki: { shopSlug: "lovejewelry", city: "名古屋市" },
};

export async function getAreaPage(
  areaSlug: string,
  genreSlug: string | null,
  now = new Date(),
  locale: Locale = "ja",
): Promise<AreaPage | null> {
  const all = await publicShops(businessDateOf(now), locale);
  let shops = all.filter((s) => s.areaSlug === areaSlug && (genreSlug === null || s.genreSlug === genreSlug));
  const alias = AREA_PAGE_ALIASES[areaSlug];
  if (shops.length === 0 && alias) {
    shops = all.filter((s) => s.slug === alias.shopSlug && (genreSlug === null || s.genreSlug === genreSlug));
  }
  if (shops.length === 0) return null;
  const m = guestMessages[locale];
  const city = shops[0].areaSlug === areaSlug ? shops[0].city : (alias?.city ?? shops[0].city);
  const genres = new Map<string, string>();
  for (const s of all) if (s.areaSlug === areaSlug && s.genreSlug && s.genreSlug !== genreSlug) genres.set(s.genreSlug, s.genre);
  const stations = await stationsOfShops(
    shops.map((s) => s.id),
    locale,
  );
  const priced: AreaShopItem[] = await Promise.all(
    shops.map(async (s) => {
      const list = await getShopPriceList(s.id, now, locale).catch(() => null);
      const amounts = list?.courses.map((c) => c.amountYen) ?? [];
      const fee = list?.areaFees.find((a) => a.name === s.city);
      return {
        ...s,
        minCourseYen: amounts.length ? Math.min(...amounts) : null,
        areaFeeYen: fee ? fee.amountYen : null,
      };
    }),
  );
  return {
    areaSlug,
    genreSlug,
    prefecture: shops[0].prefecture,
    city,
    genre: genreSlug ? shops[0].genre : null,
    shops: priced,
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
    for (const [aliasSlug, alias] of Object.entries(AREA_PAGE_ALIASES)) {
      if (alias.shopSlug !== s.slug) continue;
      out.set(`/area/${aliasSlug}`, t.label(s.prefecture, alias.city));
      if (s.genreSlug) out.set(`/area/${aliasSlug}/${s.genreSlug}`, t.genreTitle(alias.city, s.genre));
    }
  }
  return [...out].map(([path, label]) => ({ path, label }));
}
