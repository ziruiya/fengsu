import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { siteShop } from "@/server/guest/pages";
import { listShopStations } from "@/server/guest/station";
import { localeOf } from "@/server/guest/locale";
import { publicMetadata } from "@/lib/site";
import { formatGuestBusinessHours } from "@/lib/time/tokyo";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, Loading, RelatedLinks, ShopTabs } from "@/components/guest/ui";
import { ShopChrome } from "@/components/guest/shop/ShopChrome";
import { getShopPriceList } from "@/server/pricing/display";
import { cheapestCourse } from "@/lib/cheapest-course";

export async function generateMetadata({ params }: PageProps<"/[lang]/info">): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  if (!shop) return {};
  const m = guestMessages[locale];
  return publicMetadata({
    title: m.shop.infoSeoTitle(shop.name, shop.city, shop.genre),
    description: m.shop.overrides[shop.slug as keyof typeof m.shop.overrides]?.infoSeoDescription(shop.name, shop.phone) ?? m.shop.infoSeoDescription(shop.name, shop.phone),
    path: "/info",
    locale,
  });
}

export default function InfoPage({ params }: PageProps<"/[lang]/info">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Info params={params} />
    </Suspense>
  );
}

async function Info({ params }: { params: PageProps<"/[lang]/info">["params"] }) {
  const locale = await localeOf(params);
  await connection();
  const shop = await siteShop(locale);
  if (!shop) notFound();
  const stations = await listShopStations(shop.id, locale);
  const prices = await getShopPriceList(shop.id, new Date(), locale);
  const cheapest = prices ? cheapestCourse(prices.courses) : null;
  const m = guestMessages[locale];
  const t = m.shop;
  const href = (p: string) => localizedPath(p, locale);
  return (
    <article className="space-y-4">
      <ShopChrome locale={locale} />
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.top, path: "/" },
          { name: m.nav.info, path: "/info" },
        ]}
      />
      <ShopTabs current="info" locale={locale} />
      <h1 className="text-xl font-bold">{t.infoHeading}</h1>
      <dl className="g-dl">
        <dt>{t.name}</dt>
        <dd>{shop.name}</dd>
        <dt>{t.hours}</dt>
        <dd>{formatGuestBusinessHours(shop.openMinute, shop.closeMinute)}</dd>
        {cheapest && (
          <>
            <dt>{t.infoBar.cheapest}</dt>
            <dd className="tabular-nums">
              {t.infoBar.courseFrom(cheapest.minutes, commonMessages[locale].yen(cheapest.amountYen))}
            </dd>
          </>
        )}
        <dt>{t.genre}</dt>
        <dd>{shop.genre}</dd>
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
        <dt>{t.holiday}</dt>
        <dd>{t.infoBar.noHoliday}</dd>
        <dt>{t.phone}</dt>
        <dd>
          <a href={`tel:${shop.phone.replace(/[^0-9+]/g, "")}`} className="g-link">
            {shop.phone}
          </a>
        </dd>
      </dl>
      <RelatedLinks
        locale={locale}
        links={[
          { path: "/girls", label: m.shop.related.girls(shop.name) },
          { path: "/schedule", label: m.shop.related.schedule(shop.name) },
          { path: "/price", label: m.shop.related.price(shop.name) },
          { path: "/coupons", label: m.shop.related.coupons(shop.name) },
          ...(shop.areaSlug
            ? [{ path: `/area/${shop.areaSlug}`, label: t.areaLink(shop.prefecture, shop.city) }]
            : []),
        ]}
      />
      <p className="g-note">{m.layout.ageNotice}</p>
    </article>
  );
}
