import "server-only";
import { query } from "../db";
import { type PublicShopListItem } from "../shops";
import { publicShops } from "./area";
import { businessDateOf } from "@/lib/time/tokyo";

export type StationShop = PublicShopListItem & { walkMinutes: number | null };
export type StationPage = {
  slug: string;
  name: string;
  prefecture: string;
  city: string;
  genreSlug: string | null;
  genre: string | null;
  shops: StationShop[];
};

type StationRow = { id: string; slug: string; name: string; prefecture: string; city: string };

/**
 * 駅 / 駅×業種着陆页（§14.2）：该车站关联的公开店铺（店舗型＝徒歩分，無店舗型＝派遣可能）。
 * 没有公开店铺关联的车站、或业种组合不存在 → null（不生成空壳页）。
 */
export async function getStationPage(slug: string, genreSlug: string | null, now = new Date()): Promise<StationPage | null> {
  const [st] = await query<StationRow>(`SELECT id, slug, name, prefecture, city FROM stations WHERE slug = $1`, [slug]);
  if (!st) return null;
  const links = await query<{ shop_id: string; walk_minutes: number | null }>(
    `SELECT shop_id, walk_minutes FROM shop_stations WHERE station_id = $1 ORDER BY sort`,
    [st.id],
  );
  const walk = new Map(links.map((l) => [l.shop_id, l.walk_minutes]));
  const shops = (await publicShops(businessDateOf(now)))
    .filter((s) => walk.has(s.id) && (genreSlug === null || s.genreSlug === genreSlug))
    .map((s) => ({ ...s, walkMinutes: s.businessType === "store" ? (walk.get(s.id) ?? null) : null }))
    .sort((a, b) => (a.walkMinutes ?? 999) - (b.walkMinutes ?? 999));
  if (shops.length === 0) return null;
  return { ...st, genreSlug, genre: genreSlug ? shops[0].genre : null, shops };
}

/** 存在的车站着陆页路径（sitemap / 店舗情報的导线） */
export async function listStationPaths(): Promise<{ path: string; label: string }[]> {
  const rows = await query<{ slug: string; name: string; genre_slug: string | null; genre: string }>(
    `SELECT DISTINCT st.slug, st.name, s.genre_slug, s.genre, st.sort
       FROM stations st JOIN shop_stations ss ON ss.station_id = st.id JOIN shops s ON s.id = ss.shop_id
      WHERE s.is_public ORDER BY st.sort, st.slug`,
  );
  const out = new Map<string, string>();
  for (const r of rows) {
    out.set(`/station/${r.slug}`, `${r.name}周辺`);
    if (r.genre_slug) out.set(`/station/${r.slug}/${r.genre_slug}`, `${r.name}の${r.genre}`);
  }
  return [...out].map(([path, label]) => ({ path, label }));
}

/** 某店关联的车站（店舗情報页显示「最寄り駅／派遣可能駅」） */
export async function listShopStations(shopId: string): Promise<{ slug: string; name: string; walkMinutes: number | null }[]> {
  const rows = await query<{ slug: string; name: string; walk_minutes: number | null }>(
    `SELECT st.slug, st.name, ss.walk_minutes FROM shop_stations ss JOIN stations st ON st.id = ss.station_id
      WHERE ss.shop_id = $1 ORDER BY ss.sort, st.sort`,
    [shopId],
  );
  return rows.map((r) => ({ slug: r.slug, name: r.name, walkMinutes: r.walk_minutes }));
}
