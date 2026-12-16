import { DiaryList } from "@/components/guest/DiaryList";
import { getCurrentMember } from "@/lib/auth/member-session";
import { listDiaries } from "@/server/content/diaries";
import { RankingList } from "@/components/guest/RankingList";
import { getShopCastRanking } from "@/server/guest/reviews";
import { listPublicCoupons } from "@/server/pricing/coupons";
import { getPool } from "@/server/db";
import { PublicReviews } from "@/components/guest/PublicReviews";
import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopPriceList } from "@/server/pricing/display";
import { getPickupCasts, getShopCastCards, shopBySlug } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { shopJsonLd } from "@/server/guest/seo";
import { publicMetadata } from "@/lib/site";
import { formatBusinessHours } from "@/lib/time/tokyo";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { AvailabilityStrip, Breadcrumbs, CampaignStrip, CastCard, CastGrid, JsonLd, Loading, ShopTabs } from "@/components/guest/ui";
import { ShopHero } from "@/components/guest/shop/ShopHero";
import { ConceptSection } from "@/components/guest/shop/ConceptSection";
import { PickupSection } from "@/components/guest/shop/PickupSection";
import { PriceBill } from "@/components/guest/shop/PriceBill";
import { homeNavLabel, isSingleShopSite } from "@/server/site-shop";

export async function generateMetadata({ params }: PageProps<"/[lang]/shop/[slug]">): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await shopBySlug((await params).slug, locale);
  if (!shop) return {};
  const t = guestMessages[locale].shop;
  return publicMetadata({
    title: t.seoTitle(shop.name, shop.city, shop.genre, shop.areaLabel),
    description: t.seoDescription(shop.city, shop.genre, shop.name, formatBusinessHours(shop.openMinute, shop.closeMinute)),
    path: `/shop/${shop.slug}`,
    locale,
  });
}

export default function ShopTopPage({ params, searchParams }: PageProps<"/[lang]/shop/[slug]">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <ShopTop params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ShopTop({ params, searchParams }: PageProps<"/[lang]/shop/[slug]">) {
  const locale = await localeOf(params);
  const { slug } = await params;
  await connection();
  const shop = await shopBySlug(slug, locale);
  if (!shop) notFound();
  const now = new Date();
  const [{ cards }, prices, ranking, campaigns, member, pickup] = await Promise.all([
    getShopCastCards(shop, now, locale),
    getShopPriceList(shop.id, now, locale),
    getShopCastRanking(shop.id),
    listPublicCoupons(getPool(), shop.id, now),
    getCurrentMember(),
    getPickupCasts(shop, now, locale),
  ]);
  const diaries = await listDiaries(cards.map((c) => c.castId), member?.id, 5);
  const photos = new Map(cards.flatMap(({ castId, photo }) => photo ? [[castId, photo] as const] : []));
  const todays = cards.filter((c) => c.badge.kind !== "off");
  const m = guestMessages[locale];
  const t = m.shop;
  const yen = commonMessages[locale].yen;
  const href = (p: string) => localizedPath(p, locale);
  const maxDiscount = campaigns.length > 0 ? Math.max(...campaigns.map((c) => c.discount_yen)) : 0;

  return (
    <article className="space-y-11">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: homeNavLabel(m.nav), path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
        ]}
      />
      <JsonLd data={shopJsonLd(shop, prices, locale)} />
      <ShopHero shop={shop} locale={locale} heading={isSingleShopSite() ? t.seoHeading(shop.city, shop.genre, shop.name) : undefined} />
      <AvailabilityStrip
        todayCount={todays.length}
        standbyCount={todays.filter((c) => c.badge.kind === "next").length}
        workingCount={todays.filter((c) => c.badge.kind === "working").length}
        href={href(`/shop/${shop.slug}/schedule`)}
        locale={locale}
      />
      <ShopTabs slug={shop.slug} current="top" locale={locale} />

      <ConceptSection shop={shop} locale={locale} />

      <PickupSection cards={pickup} shop={shop} locale={locale} />

      <section>
        <h2 className="g-h2">{t.today(todays.length)}</h2>
        {todays.length === 0 ? (
          <p className="g-info">{t.todayEmpty}</p>
        ) : (
          <CastGrid>
            {todays.map((c) => (
              <CastCard
                key={c.castId}
                card={c}
                shopName={shop.name}
                cutoffHour={shop.dayCutoffHour}
                showOuenBadge={shop.showOuenBadge}
                locale={locale}
              />
            ))}
          </CastGrid>
        )}
        <p className="mt-3 text-sm">
          <Link href={href(`/shop/${shop.slug}/schedule`)} className="g-link">
            {t.seeSchedule}
          </Link>
        </p>
      </section>

      <CampaignStrip campaigns={campaigns} slug={shop.slug} locale={locale} />

      <DiaryList entries={diaries} locale={locale} photos={photos} />

      <section>
        <h2 className="g-h2">{t.priceExcerpt}</h2>
        {prices ? (
          <PriceBill prices={prices} locale={locale} />
        ) : (
          <p className="g-info">{t.pricePreparing}</p>
        )}
        <p className="mt-3 text-sm">
          <Link href={href(`/shop/${shop.slug}/price`)} className="g-link">
            {t.priceDetail}
          </Link>
        </p>
      </section>

      {campaigns.length > 0 && (
        <section aria-label={t.couponHeading}>
          <h2 className="font-display text-[25px] leading-[34px] font-bold">{t.couponHeading}</h2>
          <p className="mt-3.5 text-[24px] leading-[30px] font-semibold tabular-nums">
            {yen(maxDiscount)} OFF
          </p>
          <p className="mt-3 text-sm">
            <Link href={href(`/shop/${shop.slug}/coupons`)} className="g-link">
              {t.couponSeeConditions}
            </Link>
          </p>
        </section>
      )}

      {ranking.length > 0 && (
        <section>
          <h2 className="g-h2">{t.ranking.heading}</h2>
          <RankingList entries={ranking} locale={locale} />
        </section>
      )}

      <section>
        <h2 className="g-h2">{t.infoHeading}</h2>
        <dl className="g-dl">
          <dt>{t.hours}</dt>
          <dd>{formatBusinessHours(shop.openMinute, shop.closeMinute)}</dd>
          <dt>{t.phone}</dt>
          <dd>{shop.phone}</dd>
          <dt>{shop.location.mode === "address" ? t.address : t.dispatchArea}</dt>
          <dd>
            {shop.location.mode === "address"
              ? shop.location.address
              : shop.location.areas.join(commonMessages[locale].listSep) || t.preparing}
          </dd>
        </dl>
        <p className="mt-3 text-sm">
          <Link href={href(`/shop/${shop.slug}/info`)} className="g-link">
            {t.infoDetail}
          </Link>
        </p>
      </section>

      <PublicReviews locale={locale} scope={{ shopId: shop.id }} path={href(`/shop/${slug}`)} page={(await searchParams).reviews} />
    </article>
  );
}
