import "server-only";
import type { PublicCastProfile, PublicShopView } from "../shops";
import type { PriceListView } from "../pricing/display";
import { absoluteUrl } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { formatHourLabel } from "@/lib/time/tokyo";

/** 小牧着地页専用ブロックの表示条件（SEO 着地批 2026-12-16）：komaki×delihel のときだけ。他地域に薄い量産を作らない。 */
export const KOMAKI_AREA_SLUG = "komaki";
export const KOMAKI_GENRE_SLUG = "delihel";
export const isKomakiLanding = (areaSlug: string, genreSlug: string | null): boolean =>
  areaSlug === KOMAKI_AREA_SLUG && genreSlug === KOMAKI_GENRE_SLUG;

/** FAQPage JSON-LD：ページ内可視の FAQ と一致するものだけを渡すこと（クローキング回避） */
export function faqJsonLd(faqs: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

/** 「地域＋業種＋店名」（14.1.3） */
export const shopTitleCore = (shop: PublicShopView) => `${shop.name}（${shop.city}・${shop.genre}）`;

/** 30 小时制营业时间 → schema.org 的 HH:MM（closes 小于 opens 表示跨日） */
const clock = (minute: number) => formatHourLabel(minute % (24 * 60));

/**
 * 店铺页 LocalBusiness JSON-LD（14.1.5）：只放页面上可见、且真实的信息。
 * 店舗型给到店地址；無店舗型不给详细地址（办公点/待机点不是到店地址），只给到市级的 PostalAddress（都道府県＋市区町村，不含 streetAddress/postalCode），并给 areaServed。
 */
export function shopJsonLd(shop: PublicShopView, prices: PriceListView | null, locale: Locale = "ja") {
  const amounts = prices?.courses.map((c) => c.amountYen) ?? [];
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": absoluteUrl(`/shop/${shop.slug}#shop`),
    name: shop.name,
    url: absoluteUrl(localizedPath(`/shop/${shop.slug}`, locale)),
    inLanguage: "ja",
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
      : {
          address: {
            "@type": "PostalAddress",
            addressCountry: "JP",
            addressRegion: shop.prefecture,
            addressLocality: shop.city,
          },
          areaServed: shop.location.areas.map((name) => ({ "@type": "Place", name })),
        }),
  };
}

/**
 * Girl page JSON-LD (Gemini SEO reconciliation 2026-12-13): ProfilePage + Person + shift Events.
 * Only page-visible facts: shift Events mirror the 7-day schedule table on the page;
 * dispatch shops have no address, so Event location carries only the shop name and shop URL.
 */
export function castJsonLd(cast: PublicCastProfile, imageUrl: string | null, locale: Locale = 'ja') {
  const castUrl = absoluteUrl(localizedPath('/girl/' + cast.castId, locale));
  const shopUrl = absoluteUrl(localizedPath('/shop/' + cast.homeShop.slug, locale));
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ProfilePage',
        '@id': castUrl + '#profile',
        url: castUrl,
        inLanguage: 'ja',
        mainEntity: {
          '@type': 'Person',
          '@id': castUrl + '#cast',
          name: cast.stageName,
          url: castUrl,
          ...(imageUrl ? { image: imageUrl } : {}),
          worksFor: {
            '@type': 'LocalBusiness',
            '@id': absoluteUrl('/shop/' + cast.homeShop.slug + '#shop'),
            name: cast.homeShop.name,
            url: shopUrl,
          },
        },
      },
      ...cast.shifts.map((s) => ({
        '@type': 'Event',
        name: cast.stageName + ' (' + s.shopName + ')',
        startDate: s.from.toISOString(),
        endDate: s.to.toISOString(),
        eventStatus: 'https://schema.org/EventScheduled',
        location: {
          '@type': 'Place',
          name: s.shopName,
          url: absoluteUrl(localizedPath('/shop/' + s.shopSlug, locale)),
        },
        performer: { '@id': castUrl + '#cast' },
      })),
    ],
  };
}
