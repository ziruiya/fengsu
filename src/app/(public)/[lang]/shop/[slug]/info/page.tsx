import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { shopBySlug } from "@/server/guest/pages";
import { listShopStations } from "@/server/guest/station";
import { localeOf } from "@/server/guest/locale";
import { publicMetadata } from "@/lib/site";
import { formatBusinessHours } from "@/lib/time/tokyo";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, Loading, ShopTabs } from "@/components/guest/ui";
import { homeNavLabel } from "@/server/site-shop";

export async function generateMetadata({ params }: PageProps<"/[lang]/shop/[slug]/info">): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await shopBySlug((await params).slug, locale);
  if (!shop) return {};
  const m = guestMessages[locale];
  return publicMetadata({
    title: m.shop.sectionTitle(m.nav.info, shop.name, shop.city, shop.genre),
    description: m.shop.infoDescription(shop.name, shop.location.mode === "address"),
    path: `/shop/${shop.slug}/info`,
    locale,
  });
}

export default function InfoPage({ params }: PageProps<"/[lang]/shop/[slug]/info">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Info params={params} />
    </Suspense>
  );
}

async function Info({ params }: { params: PageProps<"/[lang]/shop/[slug]/info">["params"] }) {
  const locale = await localeOf(params);
  const { slug } = await params;
  await connection();
  const shop = await shopBySlug(slug, locale);
  if (!shop) notFound();
  const stations = await listShopStations(shop.id, locale);
  const m = guestMessages[locale];
  const t = m.shop;
  const href = (p: string) => localizedPath(p, locale);
  return (
    <article className="space-y-4">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: homeNavLabel(m.nav), path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
          { name: m.nav.info, path: `/shop/${shop.slug}/info` },
        ]}
      />
      <ShopTabs slug={shop.slug} current="info" locale={locale} />
      <h1 className="text-xl font-bold">{t.infoHeading}</h1>
      <dl className="g-dl">
        <dt>{t.name}</dt>
        <dd>{shop.name}</dd>
        <dt>{t.genre}</dt>
        <dd>{shop.genre}</dd>
        <dt>{t.hours}</dt>
        <dd>{formatBusinessHours(shop.openMinute, shop.closeMinute)}</dd>
        <dt>{t.phone}</dt>
        <dd>
          <a href={`tel:${shop.phone.replace(/[^0-9+]/g, "")}`} className="g-link">
            {shop.phone}
          </a>
        </dd>
        {shop.location.mode === "address" ? (
          <>
            <dt>{t.address}</dt>
            <dd>{shop.location.address}</dd>
          </>
        ) : (
          <>
            <dt>{t.dispatchArea}</dt>
            <dd>{shop.location.areas.length ? shop.location.areas.join(commonMessages[locale].listSep) : t.preparing}</dd>
          </>
        )}
        {stations.length > 0 && (
          <>
            <dt>{shop.location.mode === "address" ? t.nearestStation : t.dispatchStation}</dt>
            <dd>
              <ul>
                {stations.map((st) => (
                  <li key={st.slug}>
                    <Link href={href(`/station/${st.slug}`)} className="g-link">
                      {st.name}
                    </Link>
                    {shop.location.mode === "address" && st.walkMinutes !== null && t.walkMinutes(st.walkMinutes)}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        <dt>{t.area}</dt>
        <dd>
          {shop.areaSlug ? (
            <Link href={href(`/area/${shop.areaSlug}`)} className="g-link">
              {t.areaLink(shop.prefecture, shop.city)}
            </Link>
          ) : (
            `${shop.prefecture}${shop.city}`
          )}
        </dd>
      </dl>
      <p className="g-note">{m.layout.ageNotice}</p>
    </article>
  );
}
