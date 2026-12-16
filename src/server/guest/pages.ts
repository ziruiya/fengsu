import "server-only";
import { cache } from "react";
import { getPool, query } from "../db";
import { getCastPrimaryPhotos, type PublicCastPhoto } from "../content/submissions";
import { getPublicShopBySlug, getShopById, getShopWeekBoard, type CastWeekRow, type PublicShopView } from "../shops";
import { publicShopSql, siteShopSlug } from "../site-shop";
import { businessDateOf } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { applyCastPrices, loadCastPriceOverrides } from "../pricing/cast-prices";
import { loadEffectivePriceBook } from "../pricing/repo";
import { fromPriceYen, getShopCastBadges, getShopDayTimetable, type CastBadge } from "./timetable";
import { selectHomeCards } from "@/lib/home-cards";

/** 同一请求里 layout / generateMetadata / page 共用一次查询 */
export const shopBySlug = cache(getPublicShopBySlug);

/**
 * 根パス店舗ページ（/girls 等、単店化 A 档 2026-12-17）が表示する「本站の店舗」。
 * SITE_SHOP_SLUG 設定時はその店舗；未設定時は公開店舗の先頭（slug 順、ホームの並びと同一口径）。
 */
export const siteShop = cache(async (locale: Locale = "ja"): Promise<PublicShopView | null> => {
  const slug = siteShopSlug();
  if (slug) return shopBySlug(slug, locale);
  // フォールバックは日付に触れない軽い照会にする（generateMetadata のプリレンダで new Date() を引かないため）
  const [row] = await query<{ slug: string }>(`SELECT s.slug FROM shops s WHERE ${publicShopSql("s")} ORDER BY s.slug LIMIT 1`);
  return row ? shopBySlug(row.slug, locale) : null;
});
export const shopRowById = cache(getShopById);

/** 同一请求里同店同日的时间表只算一次（available 页与女孩卡片徽章共用） */
const timetableCached = cache((shopId: string, date: string, nowMs: number) =>
  shopRowById(shopId).then((row) => getShopDayTimetable(row!, date, new Date(nowMs))),
);
export const shopDayTimetable = (shopId: string, date: string, now: Date) => timetableCached(shopId, date, now.getTime());

export type CastExtras = {
  bustCm: number | null;
  cup: string | null;
  waistCm: number | null;
  hipCm: number | null;
  shopComment: string | null;
  appealComment: string | null;
};

export async function getCastExtras(ids: string[], locale: Locale = "ja"): Promise<Map<string, CastExtras & { createdAt: Date }>> {
  if (ids.length === 0) return new Map();
  const rows = await query<{
    id: string;
    created_at: Date;
    bust_cm: number | null;
    cup: string | null;
    waist_cm: number | null;
    hip_cm: number | null;
    shop_comment: string | null;
    appeal_comment: string | null;
  }>(
    `SELECT id, created_at, bust_cm, cup, waist_cm, hip_cm, fs_l10n(shop_comment, shop_comment_zh, $2) AS shop_comment,
            fs_l10n(appeal_comment, appeal_comment_zh, $2) AS appeal_comment
       FROM casts WHERE id = ANY($1::uuid[])`,
    [ids, locale],
  );
  return new Map(
    rows.map((r) => [
      r.id,
      { createdAt: r.created_at, bustCm: r.bust_cm, cup: r.cup, waistCm: r.waist_cm, hipCm: r.hip_cm, shopComment: r.shop_comment, appealComment: r.appeal_comment },
    ]),
  );
}

export type ShopCastCard = CastWeekRow & {
  extras: CastExtras | undefined;
  badge: CastBadge;
  fromYen: number | null;
  photo: PublicCastPhoto | null;
  isNew: boolean;
};

const BADGE_ORDER: Record<CastBadge["kind"], number> = { next: 0, working: 1, tel: 2, closed: 3, off: 4 };

/**
 * 店铺的女孩卡片（女の子一覧/トップ）：本店所属 + 本周在本店有班的応援女孩。
 * 排序：今日还有空档者置顶（按次回时刻），其次工作中、TEL、受付終了、休み（§5.1）。
 */
export async function getShopCastCards(shop: PublicShopView, now: Date, locale: Locale = "ja", fromDate?: string) {
  const today = businessDateOf(now, shop.dayCutoffHour);
  const [row, board, timetable, book] = await Promise.all([
    shopRowById(shop.id),
    getShopWeekBoard({ id: shop.id, day_cutoff_hour: shop.dayCutoffHour }, fromDate ?? today, 7, { publicOnly: true, locale }),
    shopDayTimetable(shop.id, today, now),
    loadEffectivePriceBook(getPool(), shop.id, now),
  ]);
  const ids = board.casts.map((c) => c.castId);
  const [badges, extras, photos, overrides] = await Promise.all([
    getShopCastBadges(row!, ids, now, timetable),
    getCastExtras(ids, locale),
    getCastPrimaryPhotos(ids),
    loadCastPriceOverrides(getPool(), shop.id, book ? ids : []),
  ]);
  const nowMs = now.getTime();
  const newcomerCutoff = nowMs - 30 * 24 * 60 * 60 * 1000;
  const cards: ShopCastCard[] = board.casts.map((c) => {
    const castExtras = extras.get(c.castId);
    const createdAt = castExtras?.createdAt.getTime();
    return {
      ...c,
      extras: castExtras,
      badge: badges.get(c.castId)!,
      fromYen: fromPriceYen(book && applyCastPrices(book, overrides.get(c.castId)), c.castId),
      photo: photos.get(c.castId) ?? null,
      isNew: createdAt !== undefined && createdAt >= newcomerCutoff && createdAt <= nowMs,
    };
  });
  cards.sort((a, b) => {
    const k = BADGE_ORDER[a.badge.kind] - BADGE_ORDER[b.badge.kind];
    if (k !== 0) return k;
    if (a.badge.kind === "next" && b.badge.kind === "next") return a.badge.at.getTime() - b.badge.at.getTime();
    return 0;
  });
  return { board, cards, timetable };
}

/** 首页每家店照片墙的展示定数（2026-12-13 用户亲令：每店至少 8 张） */
export const HOME_SHOP_CAST_COUNT = 8;

export type HomeShopCasts = {
  /** 展示用卡片：本日出勤优先，不足定数时以在籍女孩兜底（见 lib/home-cards） */
  cards: ShopCastCard[];
  /** 本日出勤人数（badge 非 off） */
  todayCount: number;
  /** 今すぐ会える（次回空档あり）人数 */
  standbyCount: number;
};

/** 首页店铺区块用：卡片选择＋真数字统计，与店铺页同源（getShopCastCards） */
export async function getHomeShopCasts(shop: PublicShopView, now: Date, locale: Locale = "ja"): Promise<HomeShopCasts> {
  const { cards } = await getShopCastCards(shop, now, locale);
  return {
    cards: selectHomeCards(cards, HOME_SHOP_CAST_COUNT),
    todayCount: cards.filter((c) => c.badge.kind !== "off").length,
    standbyCount: cards.filter((c) => c.badge.kind === "next").length,
  };
}


/**
 * 店長推薦枠（ピックアップ）：is_pickup の女孩を pickup_sort 順に。
 * 未設定の店では本日のカード先頭 4 件で代替（空枠を出さない）。
 */
export async function getPickupCasts(shop: PublicShopView, now: Date, locale: Locale = "ja"): Promise<ShopCastCard[]> {
  const { cards } = await getShopCastCards(shop, now, locale);
  const rows = await query<{ id: string }>(
    `SELECT id FROM casts WHERE home_shop_id = $1 AND is_pickup AND profile_public ORDER BY pickup_sort, sort, stage_name`,
    [shop.id],
  );
  const order = new Map(rows.map((r, i) => [r.id, i]));
  const picked = cards
    .filter((c) => order.has(c.castId))
    .sort((a, b) => (order.get(a.castId) ?? 0) - (order.get(b.castId) ?? 0));
  return picked.length > 0 ? picked.slice(0, 8) : cards.slice(0, 4);
}
