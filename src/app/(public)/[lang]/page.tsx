import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { listAreaPaths, publicShops } from "@/server/guest/area";
import { listStationPaths } from "@/server/guest/station";
import { getHomeShopCasts } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { businessDateOf } from "@/lib/time/tokyo";
import { absoluteUrl, publicMetadata, SITE_NAME } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { JsonLd, Loading } from "@/components/guest/ui";
import { DiaryList } from "@/components/guest/DiaryList";
import { getCurrentMember } from "@/lib/auth/member-session";
import { listLatestDiaries } from "@/server/content/diaries";
import { getCastPrimaryPhotos } from "@/server/content/submissions";
import { HomeShopSection } from "@/components/guest/HomeShopSection";
import { HomeCover } from "@/components/guest/HomeCover";
import { isSingleShopSite } from "@/server/site-shop";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const locale = await localeOf(params);
  const t = guestMessages[locale].home;
  // 一店一站：首页就是本店的门面，标题只用站名，不写「店舗一覧」
  const single = isSingleShopSite();
  const title = single ? SITE_NAME : t.title(SITE_NAME);
  const description = single ? t.siteDescription(SITE_NAME) : t.description;
  return {
    ...publicMetadata({ title, description, path: "/", locale }),
    // 首页标题不加模板后缀（已含站名）
    title: { absolute: title },
  };
}

export default async function HomePage({ params }: PageProps<"/[lang]">) {
  const locale = await localeOf(params);
  const m = guestMessages[locale];
  return (
    <div className="space-y-11">
      <Suspense fallback={<Loading />}>
        <ShopList locale={locale} />
      </Suspense>
      <Link
        href={localizedPath("/reservation", locale)}
        className="g-card flex min-h-14 items-center justify-between px-4 text-sm font-bold hover:border-accent/50"
      >
        {m.nav.lookup}
        <span aria-hidden="true" className="text-gold">
          ›
        </span>
      </Link>
    </div>
  );
}

async function ShopList({ locale }: { locale: Locale }) {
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
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: SITE_NAME,
          url: absoluteUrl(localizedPath("/", locale)),
          inLanguage: locale === "zh" ? "zh-Hans" : "ja",
        }}
      />
      <HomeCover shops={shops.map((s) => ({ slug: s.slug, name: s.name }))} locale={locale} />
      {shops.length === 1 && (
        <Link
          href={localizedPath(`/shop/${shops[0].slug}`, locale)}
          className="block"
          aria-label="期間限定キャンペーン実施中 70分 10,000円"
        >
          <img
            src={`/shops/${shops[0].slug}/campaign-banner.jpg`}
            alt="期間限定キャンペーン実施中 70分 10,000円"
            className="mx-auto h-auto w-full max-w-[560px] rounded-[2px]"
          />
        </Link>
      )}
      <div className="space-y-11">
        {sections.map(({ shop, data }, i) => (
          <HomeShopSection key={shop.id} shop={shop} data={data} locale={locale} index={i} />
        ))}
      </div>
      <DiaryList entries={diaries} locale={locale} photos={photos} />
      {areas.length > 0 && <PathLinks heading={t.byArea} items={areas} locale={locale} />}
      {stations.length > 0 && <PathLinks heading={t.byStation} items={stations} locale={locale} />}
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
