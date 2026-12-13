import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getAreaPage } from "@/server/guest/area";
import { localeOf } from "@/server/guest/locale";
import { publicMetadata } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, Loading } from "@/components/guest/ui";
import { LandingLinks } from "@/components/guest/LandingLinks";
import { AreaShopList } from "@/components/guest/AreaShopList";

const pageOf = cache((area: string, genre: string, locale: Locale) => getAreaPage(area, genre, new Date(), locale));

export async function generateMetadata({ params }: PageProps<"/[lang]/area/[area]/[genre]">): Promise<Metadata> {
  const locale = await localeOf(params);
  await connection();
  const { area, genre } = await params;
  const page = await pageOf(area, genre, locale);
  if (!page) return {};
  const t = guestMessages[locale].area;
  return publicMetadata({
    title: `${t.genreTitle(page.city, page.genre!)}（${page.prefecture}）`,
    description: t.genreDescription(page.prefecture, page.city, page.genre!, page.shops.map((s) => s.name).join(commonMessages[locale].listSep)),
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
  const heading = m.area.genreTitle(page.city, page.genre!);
  return (
    <article className="space-y-6">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.shops, path: "/" },
          { name: m.area.crumb(page.city), path: `/area/${page.areaSlug}` },
          { name: heading, path: `/area/${page.areaSlug}/${genre}` },
        ]}
      />
      <h1 className="pt-1 text-2xl font-bold">{heading}</h1>
      <p className="g-note">{m.area.resultCount(page.shops.length)}</p>
      <AreaShopList shops={page.shops} locale={locale} />
      <LandingLinks title={m.area.byGenre} links={page.genreLinks} locale={locale} />
      <LandingLinks title={m.area.stations} links={page.stations} locale={locale} />
    </article>
  );
}
