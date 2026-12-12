import "server-only";
import type { PublicShopView } from "../shops";
import type { PriceListView } from "../pricing/display";
import { absoluteUrl } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { formatHourLabel } from "@/lib/time/tokyo";

/** 「地域＋業種＋店名」（14.1.3） */
export const shopTitleCore = (shop: PublicShopView) => `${shop.name}（${shop.city}・${shop.genre}）`;

/** 30 小时制营业时间 → schema.org 的 HH:MM（closes 小于 opens 表示跨日） */
const clock = (minute: number) => formatHourLabel(minute % (24 * 60));

/**
 * 店铺页 LocalBusiness JSON-LD（14.1.5）：只放页面上可见、且真实的信息。
 * 店舗型给到店地址；無店舗型不给地址（办公点/待机点不是到店地址），改给 areaServed。
 */
export function shopJsonLd(shop: PublicShopView, prices: PriceListView | null, locale: Locale = "ja") {
  const amounts = prices?.courses.map((c) => c.amountYen) ?? [];
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": absoluteUrl(`/shop/${shop.slug}#shop`),
    name: shop.name,
    url: absoluteUrl(localizedPath(`/shop/${shop.slug}`, locale)),
    inLanguage: locale === "zh" ? "zh-Hans" : "ja",
    telephone: shop.phone,
    openingHours: `Mo-Su ${clock(shop.openMinute)}-${clock(shop.closeMinute)}`,
    ...(amounts.length
      ? { priceRange: `¥${Math.min(...amounts).toLocaleString("ja-JP")}〜¥${Math.max(...amounts).toLocaleString("ja-JP")}` }
      : {}),
    ...(shop.location.mode === "address"
      ? {
          address: {
            "@type": "PostalAddress",
            addressCountry: "JP",
            addressRegion: shop.prefecture,
            addressLocality: shop.city,
            streetAddress: shop.location.address,
          },
        }
      : { areaServed: shop.location.areas.map((name) => ({ "@type": "Place", name })) }),
  };
}
