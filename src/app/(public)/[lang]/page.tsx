import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { listAreaPaths, publicShops } from "@/server/guest/area";
import { listStationPaths } from "@/server/guest/station";
import { getShopCastCards } from "@/server/guest/pages";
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
import { AreaShopList } from "@/components/guest/AreaShopList";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const locale = await localeOf(params);
  const t = guestMessages[locale].home;
  return {
    ...publicMetadata({ title: t.title(SITE_NAME), description: t.description, path: "/", locale }),
    // 首页标题不加模板后缀（已含站名）
    title: { absolute: t.title(SITE_NAME) },
  };
}

export default async function HomePage({ params }: PageProps<"/[lang]">) {
  const locale = await localeOf(params);
  const m = guestMessages[locale];
  return (
    <div className="space-y-8">
      <h1 className="pt-2 text-2xl font-bold">{m.home.heading}</h1>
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
  const [standbyCounts, photos] = await Promise.all([
    Promise.all(shops.map(async (shop) => {
      const { cards } = await getShopCastCards(shop, now, locale);
      return [shop.id, cards.filter((c) => c.badge.kind === "next").length] as const;
    })).then((counts) => new Map(counts)),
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
      <AreaShopList shops={shops} locale={locale} standbyCounts={standbyCounts} />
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
      <ul className="flex flex-wrap gap-2 text-sm">
        {items.map((a) => (
          <li key={a.path}>
            <Link href={localizedPath(a.path, locale)} className="flex min-h-11 items-center rounded-full border bg-surface px-4 py-2 hover:border-accent/50 hover:text-accent">
              {a.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
