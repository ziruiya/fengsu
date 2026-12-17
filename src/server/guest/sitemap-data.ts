import "server-only";
import { query } from "../db";
import { getSiteShop, siteCastCondition, siteShopCondition } from "../shops";
import { absoluteUrl } from "@/lib/site";
import type { ImageSitemapEntry } from "@/lib/seo-sitemap";

/**
 * sitemap 用の実更新時刻と画像一覧（SEO A8/A13/A14）。
 * 全てデータ層の実時刻：出勤＝shifts の作成/承認時刻、料金＝price_books の公開時刻、
 * 女の子＝content_submissions の承認時刻、クーポン＝キャンペーン開始時刻。
 * 構築時刻や now() は使わない。取消など時刻列が無い更新は反映できない（既知の限界）。
 */

async function maxAt(sql: string, siteId: string | null): Promise<Date | null> {
  const [row] = await query<{ at: Date | null }>(sql, [siteId]);
  return row?.at ?? null;
}

/** 本站 shop_id（单店化 B-3：sitemap 只含本站内容；本站未公开/不存在时为 null，查询恒空） */
async function siteId(): Promise<string | null> {
  return (await getSiteShop())?.id ?? null;
}

/** /schedule の lastmod：公開店舗の確定出勤のうち最新の作成/承認時刻 */
export async function scheduleLastModified(): Promise<Date | null> {
  return maxAt(
    `SELECT max(greatest(sh.created_at, sh.host_approved_at)) AS at
       FROM shifts sh JOIN shops s ON s.id = sh.shop_id
      WHERE sh.status = 'confirmed' AND ${siteShopCondition("s", "$1")}`,
    await siteId(),
  );
}

/** /price の lastmod：現在有効な料金表の公開時刻 */
export async function priceLastModified(): Promise<Date | null> {
  return maxAt(
    `SELECT max(pb.published_at) AS at
       FROM price_books pb JOIN shops s ON s.id = pb.shop_id
      WHERE pb.status = 'published' AND pb.effective_from <= now() AND ${siteShopCondition("s", "$1")}`,
    await siteId(),
  );
}

/** /girls の lastmod：公開中の女の子のプロフィール/写真の最新承認時刻 */
export async function girlsLastModified(): Promise<Date | null> {
  return maxAt(
    `SELECT max(cs.reviewed_at) AS at
       FROM content_submissions cs
       JOIN casts c ON c.id = cs.cast_id
       JOIN shops s ON s.id = c.home_shop_id
      WHERE cs.status = 'approved' AND c.status = 'active' AND c.profile_public
        AND ${siteCastCondition("c", "s", "$1")}`,
    await siteId(),
  );
}

/** /coupons の lastmod：公開中キャンペーンの開始時刻（内容が現れた実時刻） */
export async function couponsLastModified(): Promise<Date | null> {
  return maxAt(
    `SELECT max(cc.starts_at) AS at
       FROM coupon_campaigns cc
       JOIN shops s ON s.corporation_id = cc.corporation_id
      WHERE cc.public_claim AND cc.starts_at <= now() AND cc.expires_at > now()
        AND (cc.shop_id IS NULL OR cc.shop_id = s.id)
        AND ${siteShopCondition("s", "$1")}`,
    await siteId(),
  );
}

/** 女の子個人ページの lastmod（承認時刻と確定出勤時刻の新しい方） */
export async function castLastModified(): Promise<Map<string, Date>> {
  const rows = await query<{ id: string; at: Date | null }>(
    `SELECT c.id,
            greatest(
              (SELECT max(cs.reviewed_at) FROM content_submissions cs
                WHERE cs.cast_id = c.id AND cs.status = 'approved'),
              (SELECT max(greatest(sh.created_at, sh.host_approved_at))
                 FROM shifts sh WHERE sh.cast_id = c.id AND sh.status = 'confirmed')
            ) AS at
       FROM casts c JOIN shops s ON s.id = c.home_shop_id
      WHERE c.status = 'active' AND c.profile_public AND ${siteCastCondition("c", "s", "$1")}`,
    [await siteId()],
  );
  return new Map(rows.filter((r) => r.at).map((r) => [r.id, r.at as Date] as const));
}

type CastPhotoRow = {
  cast_id: string;
  stage_name: string;
  shop_name: string;
  city: string;
  public_key: string;
  caption: string | null;
  variants: Record<string, { w: number; h: number }>;
};

/** 画像 sitemap 用：公開中の女の子写真（最大サイズの派生図を指す） */
export async function castImageSitemapEntries(): Promise<ImageSitemapEntry[]> {
  const rows = await query<CastPhotoRow>(
    `SELECT p.cast_id, c.stage_name, s.name AS shop_name, s.city, p.public_key, p.caption, p.variants
       FROM public_cast_photos p
       JOIN casts c ON c.id = p.cast_id
       JOIN shops s ON s.id = c.home_shop_id
      WHERE c.status = 'active' AND c.profile_public AND ${siteCastCondition("c", "s", "$1")}
      ORDER BY p.cast_id, p.sort, p.reviewed_at, p.submission_id`,
    [await siteId()],
  );
  const byCast = new Map<string, ImageSitemapEntry>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    const variant = row.variants.w1280 ? "w1280" : row.variants.w640 ? "w640" : "w320";
    const n = (counts.get(row.cast_id) ?? 0) + 1;
    counts.set(row.cast_id, n);
    const entry = byCast.get(row.cast_id) ?? { loc: absoluteUrl(`/girl/${row.cast_id}`), images: [] };
    entry.images.push({
      loc: absoluteUrl(`/media/p/${row.public_key}/${variant}.webp`),
      title: row.caption ?? `${row.city}・${row.shop_name} ${row.stage_name}の写真 ${n}`,
    });
    byCast.set(row.cast_id, entry);
  }
  return [...byCast.values()];
}
