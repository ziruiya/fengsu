import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getStationPage } from "@/server/guest/station";
import { localeOf } from "@/server/guest/locale";
import { Loading } from "@/components/guest/ui";
import { publicMetadata } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { StationPageView } from "@/components/guest/StationPageView";

const pageOf = cache((station: string, genre: string, locale: Locale) => getStationPage(station, genre, new Date(), locale));

export async function generateMetadata({ params }: PageProps<"/[lang]/station/[station]/[genre]">): Promise<Metadata> {
  const locale = await localeOf(params);
  await connection();
  const { station, genre } = await params;
  const page = await pageOf(station, genre, locale);
  if (!page) return {};
  const t = guestMessages[locale].station;
  return publicMetadata({
    title: `${t.genreHeading(page.name, page.genre!)}（${page.city}）`,
    description: t.genreDescription(page.name, page.genre!, page.shops.map((s) => s.name).join(commonMessages[locale].listSep)),
    path: `/station/${page.slug}/${genre}`,
    locale,
  });
}

export default function StationGenrePage(props: PageProps<"/[lang]/station/[station]/[genre]">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <StationGenre {...props} />
    </Suspense>
  );
}

async function StationGenre({ params }: PageProps<"/[lang]/station/[station]/[genre]">) {
  const locale = await localeOf(params);
  const { station, genre } = await params;
  await connection();
  const page = await pageOf(station, genre, locale);
  if (!page) notFound();
  return <StationPageView page={page} locale={locale} />;
}
