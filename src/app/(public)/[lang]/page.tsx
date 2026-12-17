import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { listAreaPaths, publicShops } from "@/server/guest/area";
import { listStationPaths } from "@/server/guest/station";
import { getHomeShopCasts, getPickupCasts, getShopCastCards, siteShop } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { businessDateOf } from "@/lib/time/tokyo";
import { absoluteUrl, publicMetadata, SITE_NAME } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { guestUiMessages } from "@/i18n/messages/guest-ui";
import { PHONE_ONLY_MODE, shopPhoneDisplay, shopPhoneTelHref } from "@/lib/features";
import { AvailabilityStrip, CampaignStrip, JsonLd, Loading, ShopTabs } from "@/components/guest/ui";
import { DiaryList } from "@/components/guest/DiaryList";
import { getCurrentMember } from "@/lib/auth/member-session";
import { listLatestDiaries } from "@/server/content/diaries";
import { getCastPrimaryPhotos } from "@/server/content/submissions";
import { HomeShopSection } from "@/components/guest/HomeShopSection";
import { HomeCoverHead, HomeCoverVisual } from "@/components/guest/HomeCover";
import { HomeIntro } from "@/components/guest/HomeIntro";
import { ShopInfoTable } from "@/components/guest/ShopInfoTable";
import { ShopChrome } from "@/components/guest/shop/ShopChrome";
import { ConceptSection } from "@/components/guest/shop/ConceptSection";
import { PickupSection } from "@/components/guest/shop/PickupSection";
import { PriceBill } from "@/components/guest/shop/PriceBill";
import { ShopInfoBar } from "@/components/guest/shop/ShopInfoBar";
import { ShopNotice } from "@/components/guest/shop/ShopNotice";
import { RankingList } from "@/components/guest/RankingList";
import { PublicReviews } from "@/components/guest/PublicReviews";
import { getShopPriceList } from "@/server/pricing/display";
import { columnArticlesForSite, columnHeadingForSite } from "@/lib/column";
import { getShopCastRanking } from "@/server/guest/reviews";
import { listPublicCoupons } from "@/server/pricing/coupons";
import { getPool } from "@/server/db";
import { shopJsonLd } from "@/server/guest/seo";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const locale = await localeOf(params);
  const t = guestMessages[locale].home;
  // プリレンダをブロックしないため DB を引かず、インスタンス固定の slug（env）で上書きを引く
  const ov = t.overrides[process.env.SITE_SHOP_SLUG as keyof typeof t.overrides];
  // 单店：首页就是本店的门面，标题只用站名，不写「店舗一覧」
  const title = ov ? ov.seoTitle(SITE_NAME) : t.seoTitle(SITE_NAME);
  const description = ov ? ov.seoDescription(SITE_NAME) : t.seoDescription(SITE_NAME);
  return {
    ...publicMetadata({ title, description, path: "/", locale }),
    // 首页标题不加模板后缀（已含站名）
    title: { absolute: title },
  };
}

export default async function HomePage({ params, searchParams }: PageProps<"/[lang]">) {
  const locale = await localeOf(params);
  const m = guestMessages[locale];
  return (
    <div className="space-y-11">
      <Suspense fallback={<Loading />}>
        <ShopList locale={locale} searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <PhoneCtaCard locale={locale} />
      </Suspense>
    </div>
  );
}

/** 首页下部の導線カード：電話専営時は本站店舗の番号（按店）で発信カードにする */
async function PhoneCtaCard({ locale }: { locale: Locale }) {
  const m = guestMessages[locale];
  if (!PHONE_ONLY_MODE) {
    return (
      <Link
        href={localizedPath("/reservation", locale)}
        className="g-card flex min-h-14 items-center justify-between px-4 text-sm font-bold hover:border-accent/50"
      >
        {m.nav.lookup}
        <span aria-hidden="true" className="text-gold">
          ›
        </span>
      </Link>
    );
  }
  const site = await siteShop(locale).catch(() => null);
  return (
    <a
      href={shopPhoneTelHref(site?.phone)}
      className="g-card flex min-h-14 items-center justify-between px-4 text-sm font-bold hover:border-accent/50"
    >
      {guestUiMessages[locale].actionBar.call}（{shopPhoneDisplay(site?.phone)}）
      <span aria-hidden="true" className="text-gold">
        ›
      </span>
    </a>
  );
}

async function ShopList({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: PageProps<"/[lang]">["searchParams"];
}) {
  await connection();
  const t = guestMessages[locale].home;
  // 首页「今日出勤人数」按默认切换时刻 6:00 判定营业日
  const now = new Date();
  const [shops, areas, stations, diaries] = await Promise.all([
    publicShops(businessDateOf(now), locale),
    listAreaPaths(now, locale),
    listStationPaths(locale),
    getCurrentMember().then((member) => listLatestDiaries(member?.id, 6)),
  ]);
  if (shops.length === 0) return <p className="g-info">{t.empty}</p>;
  const [sections, photos] = await Promise.all([
    Promise.all(shops.map(async (shop) => ({ shop, data: await getHomeShopCasts(shop, now, locale) }))),
    getCastPrimaryPhotos([...new Set(diaries.map((entry) => entry.castId))]),
  ]);

  // 旧店舗トップをホームへ統合済み：公開店舗は本站 1 件のみ（単店化 B-3），
  // 店舗トップ固有の内容ブロックと LocalBusiness JSON-LD を出す。
  const singleShop = shops.length === 1 ? shops[0] : null;
  const extras = singleShop
    ? await (async () => {
        const [{ cards }, prices, ranking, campaigns, pickup] = await Promise.all([
          getShopCastCards(singleShop, now, locale),
          getShopPriceList(singleShop.id, now, locale),
          getShopCastRanking(singleShop.id),
          listPublicCoupons(getPool(), singleShop.id, now),
          getPickupCasts(singleShop, now, locale),
        ]);
        return { cards, prices, ranking, campaigns, pickup };
      })()
    : null;
  const reviewsPage = extras ? (await searchParams)?.reviews : undefined;
  const m = guestMessages[locale];
  const st = m.shop;
  const yen = commonMessages[locale].yen;
  const todays = extras ? extras.cards.filter((c) => c.badge.kind !== "off") : [];
  const maxDiscount = extras && extras.campaigns.length > 0 ? Math.max(...extras.campaigns.map((c) => c.discount_yen)) : 0;
  const coverShops = shops.map((s) => ({ slug: s.slug, name: s.name }));

  // 段落顺序（重新排版批 2026-12-17、docs/relayout-mapping-20261217.md）：
  // 店舗頭 → 关键情报条 → 活动图 → 本日出勤 → 写メ日記 → クーポン → 店長おすすめ
  // → 口コミ（真实评价のみ、0件は整段なし）→ お知らせ → 人気ランキング → 料金抜粋
  // → コンセプト／お店の紹介 → 简版情报表 → エリア/駅リンク。
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: SITE_NAME,
          url: absoluteUrl(localizedPath("/", locale)),
          inLanguage: "ja",
        }}
      />
      {singleShop && extras && <JsonLd data={shopJsonLd(singleShop, extras.prices, locale)} />}
      <HomeCoverHead shops={coverShops} locale={locale} />
      {singleShop && extras && (
        <>
          <ShopTabs current="top" locale={locale} />
          <ShopInfoBar shop={singleShop} prices={extras.prices} locale={locale} />
          <HomeCoverVisual shops={coverShops} locale={locale} />
          <AvailabilityStrip
            todayCount={todays.length}
            standbyCount={todays.filter((c) => c.badge.kind === "next").length}
            workingCount={todays.filter((c) => c.badge.kind === "working").length}
            href={localizedPath("/schedule", locale)}
            locale={locale}
          />
        </>
      )}
      {!singleShop && <HomeCoverVisual shops={coverShops} locale={locale} />}
      <div className="space-y-11">
        {sections.map(({ shop, data }, i) => (
          <HomeShopSection key={shop.id} shop={shop} data={data} locale={locale} index={i} />
        ))}
      </div>
      {singleShop && extras && (
        <>
          <DiaryList entries={diaries} locale={locale} photos={photos} />
          {extras.campaigns.length > 0 && (
            <section aria-label={st.couponHeading}>
              <h2 className="font-display text-[25px] leading-[34px] font-bold">{st.couponHeading}</h2>
              <div className="mt-3.5 space-y-3">
                <CampaignStrip campaigns={extras.campaigns} locale={locale} />
                <p className="text-[24px] leading-[30px] font-semibold tabular-nums">{yen(maxDiscount)} OFF</p>
                <p className="text-sm">
                  <Link href={localizedPath("/coupons", locale)} className="g-link">
                    {st.couponSeeConditions}
                  </Link>
                </p>
              </div>
            </section>
          )}
          <PickupSection cards={extras.pickup} shop={singleShop} locale={locale} />
          <PublicReviews
            locale={locale}
            scope={{ shopId: singleShop.id }}
            path={localizedPath("/", locale)}
            page={reviewsPage}
            hideWhenEmpty
          />
          <ShopNotice campaigns={extras.campaigns} shops={coverShops} locale={locale} />
          {extras.ranking.length > 0 && (
            <section>
              <h2 className="g-h2">{st.ranking.heading}</h2>
              <RankingList entries={extras.ranking} locale={locale} />
            </section>
          )}
          <section>
            <h2 className="g-h2">{st.priceExcerpt}</h2>
            {extras.prices ? (
              <PriceBill prices={extras.prices} locale={locale} excerpt />
            ) : (
              <p className="g-info">{st.pricePreparing}</p>
            )}
            <p className="mt-3 text-sm">
              <Link href={localizedPath("/price", locale)} className="g-link">
                {st.priceDetail}
              </Link>
            </p>
          </section>
          <ConceptSection shop={singleShop} locale={locale} />
        </>
      )}
      {shops.length === 1 && <HomeIntro shop={shops[0]} locale={locale} />}
      {singleShop && extras && <ShopInfoTable shop={singleShop} prices={extras.prices} locale={locale} />}
      {!singleShop && <DiaryList entries={diaries} locale={locale} photos={photos} />}
      {areas.length > 0 && <PathLinks heading={t.byArea} items={areas} locale={locale} />}
      {stations.length > 0 && <PathLinks heading={t.byStation} items={stations} locale={locale} />}
      {singleShop && columnArticlesForSite(singleShop.slug).length > 0 && (
        <PathLinks
          heading={columnHeadingForSite(singleShop.slug)}
          items={columnArticlesForSite(singleShop.slug).map((a) => ({ path: `/column/${a.slug}`, label: a.title }))}
          locale={locale}
        />
      )}
      {singleShop && <ShopChrome locale={locale} band={false} />}
    </>
  );
}

function PathLinks({ heading, items, locale }: { heading: string; items: { path: string; label: string }[]; locale: Locale }) {
  return (
    <section>
      <h2 className="g-h2">{heading}</h2>
      <ul className="border-t border-line text-[15px]">
        {items.map((a) => (
          <li key={a.path} className="border-b border-line">
            <Link href={localizedPath(a.path, locale)} className="flex min-h-11 items-center justify-between py-2 hover:text-accent">
              {a.label}
              <span aria-hidden="true" className="text-muted">›</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
