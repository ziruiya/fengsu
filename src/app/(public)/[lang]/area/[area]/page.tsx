import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getAreaPage } from "@/server/guest/area";
import { localeOf } from "@/server/guest/locale";
import { itemListJsonLd, publicMetadata } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, JsonLd, Loading } from "@/components/guest/ui";
import { LandingLinks } from "@/components/guest/LandingLinks";
import { AreaShopList } from "@/components/guest/AreaShopList";
import { homeNavLabel } from "@/server/site-shop";

const areaOf = cache((area: string, locale: Locale) => getAreaPage(area, null, new Date(), locale));

export async function generateMetadata({ params }: PageProps<"/[lang]/area/[area]">): Promise<Metadata> {
  const locale = await localeOf(params);
  await connection();
  const page = await areaOf((await params).area, locale);
  if (!page) return {};
  const t = guestMessages[locale].area;
  return publicMetadata({
    title: t.title(page.prefecture, page.city),
    description: t.description(page.prefecture, page.city, page.shops.map((s) => s.name).join(commonMessages[locale].listSep)),
    path: `/area/${page.areaSlug}`,
    locale,
  });
}

export default function AreaPage(props: PageProps<"/[lang]/area/[area]">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Area {...props} />
    </Suspense>
  );
}

async function Area({ params }: PageProps<"/[lang]/area/[area]">) {
  const locale = await localeOf(params);
  const { area } = await params;
  await connection();
  const page = await areaOf(area, locale);
  if (!page) notFound();
  const m = guestMessages[locale];
  return (
    <article className="space-y-6">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: homeNavLabel(m.nav), path: "/" },
          { name: m.area.crumb(page.city), path: `/area/${page.areaSlug}` },
        ]}
      />
      <JsonLd
        data={itemListJsonLd(
          m.area.title(page.prefecture, page.city),
          page.shops.map((s) => ({ name: s.name, path: "/" })),
          locale,
        )}
      />
      <h1 className="pt-1 text-2xl font-bold">{m.area.title(page.prefecture, page.city)}</h1>
      <p className="g-note">{m.area.resultCount(page.shops.length)}</p>
      <AreaShopList shops={page.shops} locale={locale} />
      <LandingLinks title={m.area.byGenre} links={page.genreLinks} locale={locale} />
      <LandingLinks title={m.area.stations} links={page.stations} locale={locale} />
    </article>
  );
}
