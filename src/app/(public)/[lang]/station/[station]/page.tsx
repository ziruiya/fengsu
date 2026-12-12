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

const pageOf = cache((station: string, locale: Locale) => getStationPage(station, null, new Date(), locale));

export async function generateMetadata({ params }: PageProps<"/[lang]/station/[station]">): Promise<Metadata> {
  const locale = await localeOf(params);
  await connection();
  const page = await pageOf((await params).station, locale);
  if (!page) return {};
  const t = guestMessages[locale].station;
  return publicMetadata({
    title: t.title(page.name, `${page.prefecture}${page.city}`),
    description: t.description(page.name, page.shops.map((s) => s.name).join(commonMessages[locale].listSep)),
    path: `/station/${page.slug}`,
    locale,
  });
}

export default function StationPage(props: PageProps<"/[lang]/station/[station]">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Station {...props} />
    </Suspense>
  );
}

async function Station({ params }: PageProps<"/[lang]/station/[station]">) {
  const locale = await localeOf(params);
  const { station } = await params;
  await connection();
  const page = await pageOf(station, locale);
  if (!page) notFound();
  return <StationPageView page={page} locale={locale} />;
}
