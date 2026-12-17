import { existsSync } from "node:fs";
import { join } from "node:path";
import { connection } from "next/server";
import { absoluteUrl, siteIndexable } from "@/lib/site";
import { buildImageSitemapXml, type ImageSitemapEntry } from "@/lib/seo-sitemap";
import { query } from "@/server/db";
import { castImageSitemapEntries } from "@/server/guest/sitemap-data";
import { getSiteShop, siteShopCondition } from "@/server/shops";

/**
 * 画像 sitemap（SEO A8）：女の子写真＋店舗主视觉。
 * Next の MetadataRoute.Sitemap は image:title を出力できないため別ルートにし、
 * robots.txt で主 sitemap と並べて宣言する（sitemap index は作らない——
 * 宣言箇所が robots の1箇所で済み、GSC へも個別に提出できるため）。
 * 非公開運用（SITE_INDEXABLE≠true）では 404（demo 等を索引させない）。
 */
export async function GET(): Promise<Response> {
  await connection();
  if (!siteIndexable()) {
    return new Response("Not Found", { status: 404, headers: { "cache-control": "no-store" } });
  }
  const siteId = (await getSiteShop())?.id ?? null;
  const shops = await query<{ slug: string; name: string; city: string; genre: string }>(
    `SELECT s.slug, s.name, s.city, s.genre FROM shops s WHERE ${siteShopCondition("s", "$1")} ORDER BY s.slug`,
    [siteId],
  );
  const entries: ImageSitemapEntry[] = [];
  if (shops.length > 0) {
    const images: ImageSitemapEntry["images"] = [];
    for (const shop of shops) {
      // 店舗分支の主视觉 campaign-banner があればそれを先頭に（main には無いファイル）
      if (existsSync(join(process.cwd(), "public", "shops", shop.slug, "campaign-banner.jpg"))) {
        images.push({
          loc: absoluteUrl(`/shops/${shop.slug}/campaign-banner.jpg`),
          title: `${shop.city}・${shop.genre}「${shop.name}」のキャンペーン`,
        });
      }
      images.push(
        {
          loc: absoluteUrl(`/shops/${shop.slug}/hero.jpg`),
          title: `${shop.city}・${shop.genre}「${shop.name}」のトップ写真`,
        },
        {
          loc: absoluteUrl(`/shops/${shop.slug}/concept.jpg`),
          title: `${shop.city}の${shop.name}コンセプト写真`,
        },
      );
    }
    entries.push({ loc: absoluteUrl("/"), images });
  }
  entries.push(...(await castImageSitemapEntries()));
  return new Response(buildImageSitemapXml(entries), {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
