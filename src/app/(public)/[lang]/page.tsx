import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { listAreaPaths, publicShops } from "@/server/guest/area";
import { listStationPaths } from "@/server/guest/station";
import { localeOf } from "@/server/guest/locale";
import { businessDateOf } from "@/lib/time/tokyo";
import { absoluteUrl, publicMetadata, SITE_NAME } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { JsonLd } from "@/components/guest/ui";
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
    <div className="space-y-6">
      <h1 className="text-xl font-bold">{m.home.heading}</h1>
      <Suspense fallback={<p className="text-sm text-gray-500">{m.layout.loading}</p>}>
        <ShopList locale={locale} />
      </Suspense>
      <p className="text-sm">
        <Link href={localizedPath("/reservation", locale)} className="text-accent underline">
          {m.nav.lookup}
        </Link>
      </p>
    </div>
  );
}

async function ShopList({ locale }: { locale: Locale }) {
  await connection();
  const t = guestMessages[locale].home;
  // 首页「今日出勤人数」按默认切换时刻 6:00 判定营业日
  const now = new Date();
  const [shops, areas, stations] = await Promise.all([
    publicShops(businessDateOf(now), locale),
    listAreaPaths(now, locale),
    listStationPaths(locale),
  ]);
  if (shops.length === 0) return <p>{t.empty}</p>;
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
      <AreaShopList shops={shops} locale={locale} />
      {areas.length > 0 && <PathLinks heading={t.byArea} items={areas} locale={locale} />}
      {stations.length > 0 && <PathLinks heading={t.byStation} items={stations} locale={locale} />}
    </>
  );
}

function PathLinks({ heading, items, locale }: { heading: string; items: { path: string; label: string }[]; locale: Locale }) {
  return (
    <section>
      <h2 className="mb-2 font-bold">{heading}</h2>
      <ul className="flex flex-wrap gap-2 text-sm">
        {items.map((a) => (
          <li key={a.path}>
            <Link href={localizedPath(a.path, locale)} className="block rounded border px-3 py-2 text-accent">
              {a.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
