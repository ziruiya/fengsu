import type { Metadata } from "next";
import { Suspense, cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getAreaPage, type AreaShopItem } from "@/server/guest/area";
import { getHomeShopCasts } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { itemListJsonLd, publicMetadata } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { formatGuestBusinessHours } from "@/lib/time/tokyo";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, CastCard, CastGrid, JsonLd, Loading } from "@/components/guest/ui";
import { LandingLinks } from "@/components/guest/LandingLinks";
import { IchinomiyaLanding } from "@/components/guest/IchinomiyaLanding";
import { isIchinomiyaLanding } from "@/server/guest/seo";

/**
 * 地区关键词落地页（「＜地域＞ 風俗」「＜地域＞ デリヘル」）。
 * 与店铺页的分工（canonical 互不稀释）：本页各自 canonical、自指地域关键词意图
 * （地域＋風俗/業種で探す客），店铺页自指店名意图；本页是「紹介＋本日出勤＋料金要点＋予約導線」，
 * 完整机能（7 日出勤表・料金全表・店舗情報）は店铺页に置く。
 */
const pageOf = cache((area: string, genre: string, locale: Locale) => getAreaPage(area, genre, new Date(), locale));

export async function generateMetadata({ params }: PageProps<"/[lang]/area/[area]/[genre]">): Promise<Metadata> {
  const locale = await localeOf(params);
  await connection();
  const { area, genre } = await params;
  const page = await pageOf(area, genre, locale);
  if (!page) return {};
  const t = guestMessages[locale].area.landing;
  const shops = page.shops.map((s) => s.name).join(commonMessages[locale].listSep);
  return publicMetadata({
    title: t.title(page.city, page.genre!, shops),
    description: t.description(page.prefecture, page.city, page.genre!, shops),
    path: `/area/${page.areaSlug}/${genre}`,
    locale,
  });
}

export default function AreaGenrePage(props: PageProps<"/[lang]/area/[area]/[genre]">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <AreaGenre {...props} />
    </Suspense>
  );
}

async function AreaGenre({ params }: PageProps<"/[lang]/area/[area]/[genre]">) {
  const locale = await localeOf(params);
  const { area, genre } = await params;
  await connection();
  const page = await pageOf(area, genre, locale);
  if (!page) notFound();
  const m = guestMessages[locale];
  const heading = m.area.landing.heading(page.city, page.genre!);
  const h1 = m.area.landing.seoHeading(page.city, page.genre!, page.shops.map((s) => s.name).join(commonMessages[locale].listSep));
  const sections = await Promise.all(
    page.shops.map(async (shop) => ({ shop, data: await getHomeShopCasts(shop, new Date(), locale) })),
  );
  return (
    <article className="space-y-8">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.top, path: "/" },
          { name: m.area.crumb(page.city), path: `/area/${page.areaSlug}` },
          { name: heading, path: `/area/${page.areaSlug}/${genre}` },
        ]}
      />
      <JsonLd
        data={itemListJsonLd(
          heading,
          sections.flatMap(({ data }) => data.cards.map((c) => ({ name: c.stageName, path: `/girl/${c.castId}` }))),
          locale,
        )}
      />
      <h1 className="pt-1 text-2xl font-bold">{h1}</h1>
      <p className="g-note">{m.area.resultCount(page.shops.length)}</p>
      {sections.map(({ shop, data }) => (
        <LandingShopSection key={shop.id} shop={shop} data={data} locale={locale} page={page} condenseAreas={isIchinomiyaLanding(page.areaSlug, page.genreSlug)} />
      ))}
      {isIchinomiyaLanding(page.areaSlug, page.genreSlug) && page.shops[0] && <IchinomiyaLanding shop={page.shops[0]} locale={locale} />}
      <LandingLinks title={m.area.byGenre} links={page.genreLinks} locale={locale} />
      <LandingLinks title={m.area.stations} links={page.stations} locale={locale} />
    </article>
  );
}

function LandingShopSection({
  shop,
  data,
  locale,
  page,
  condenseAreas = false,
}: {
  shop: AreaShopItem;
  data: Awaited<ReturnType<typeof getHomeShopCasts>>;
  locale: Locale;
  page: { prefecture: string; city: string; genre: string | null };
  /** 一宮着地页：地名清单は IchinomiyaLanding の「派遣エリア案内」に集約し、ここでは全域表記にする（深審批 2026-12-17） */
  condenseAreas?: boolean;
}) {
  const m = guestMessages[locale];
  const t = m.area.landing;
  const href = (p: string) => localizedPath(p, locale);
  const areas =
    shop.location.mode === "dispatch"
      ? condenseAreas
        ? `${page.city}全域・周辺エリア`
        : shop.location.areas.join(commonMessages[locale].listSep)
      : shop.location.address;
  return (
    <section aria-label={shop.name} className="space-y-4">
      <h2 className="g-h2">
        <Link href={href(`/`)} className="hover:text-accent">
          {shop.name}
        </Link>
      </h2>
      <p className="text-sm leading-relaxed">
        {t.intro(
          page.prefecture,
          page.city,
          page.genre!,
          shop.name,
          areas,
          formatGuestBusinessHours(shop.openMinute, shop.closeMinute),
        )}
      </p>
      {!condenseAreas && shop.location.mode === "dispatch" && shop.location.areas.length > 0 && (
        <p className="text-sm">
          <span className="font-bold">{t.dispatchAreas}：</span>
          {shop.location.areas.join(commonMessages[locale].listSep)}
        </p>
      )}
      <div>
        <h3 className="mb-2 text-sm font-bold">
          {t.todayHeading}
          {data.todayCount > 0 && <span className="ml-2 text-accent">{m.shopList.standby(data.standbyCount)}</span>}
        </h3>
        {data.cards.length === 0 ? (
          <p className="g-info">{m.shop.girlsEmpty}</p>
        ) : (
          <CastGrid>
            {data.cards.map((c) => (
              <CastCard
                key={c.castId}
                card={c}
                shopName={shop.name}
                shopCity={page.city}
                cutoffHour={shop.dayCutoffHour}
                locale={locale}
              />
            ))}
          </CastGrid>
        )}
      </div>
      <dl className="g-dl">
        <dt>{t.priceHeading}</dt>
        <dd className="tabular-nums">
          {shop.minCourseYen != null
            ? `${commonMessages[locale].yen(shop.minCourseYen)}〜`
            : m.shop.pricePreparing}
          {shop.areaFeeYen != null &&
            ` ・ ${m.shopList.areaFee(page.city)} ${
              shop.areaFeeYen === 0 ? m.price.free : commonMessages[locale].yen(shop.areaFeeYen)
            }`}
        </dd>
      </dl>
      <p className="flex flex-wrap gap-2 text-sm">
        <Link href={href(`/schedule`)} className="inline-flex min-h-11 items-center rounded-full bg-accent px-4 py-2 font-bold text-white hover:opacity-90">
          {t.reserve}
        </Link>
        <Link href={href(`/`)} className="inline-flex min-h-11 items-center rounded-full border px-4 py-2 hover:border-accent/50 hover:text-accent">
          {t.shopTop}
        </Link>
        <Link href={href(`/price`)} className="inline-flex min-h-11 items-center rounded-full border px-4 py-2 hover:border-accent/50 hover:text-accent">
          {m.shopList.links.price}
        </Link>
        <Link href={href(`/girls`)} className="inline-flex min-h-11 items-center rounded-full border px-4 py-2 hover:border-accent/50 hover:text-accent">
          {m.shop.related.girls(shop.name)}
        </Link>
        <Link href={href(`/coupons`)} className="inline-flex min-h-11 items-center rounded-full border px-4 py-2 hover:border-accent/50 hover:text-accent">
          {m.shop.related.coupons(shop.name)}
        </Link>
        <Link href={href(`/info`)} className="inline-flex min-h-11 items-center rounded-full border px-4 py-2 hover:border-accent/50 hover:text-accent">
          {m.shop.related.info(shop.name)}
        </Link>
      </p>
    </section>
  );
}
