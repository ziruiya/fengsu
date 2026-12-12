import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopPriceList } from "@/server/pricing/display";
import { getShopCastCards, shopBySlug } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { shopJsonLd, shopTitleCore } from "@/server/guest/seo";
import { publicMetadata } from "@/lib/site";
import { formatBusinessHours } from "@/lib/time/tokyo";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, CastCard, JsonLd, Loading, ShopTabs } from "@/components/guest/ui";

export async function generateMetadata({ params }: PageProps<"/[lang]/shop/[slug]">): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await shopBySlug((await params).slug, locale);
  if (!shop) return {};
  return publicMetadata({
    title: shopTitleCore(shop),
    description: guestMessages[locale].shop.topDescription(shop.prefecture, shop.city, shop.genre, shop.name),
    path: `/shop/${shop.slug}`,
    locale,
  });
}

export default function ShopTopPage({ params }: PageProps<"/[lang]/shop/[slug]">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <ShopTop params={params} />
    </Suspense>
  );
}

async function ShopTop({ params }: { params: PageProps<"/[lang]/shop/[slug]">["params"] }) {
  const locale = await localeOf(params);
  const { slug } = await params;
  await connection();
  const shop = await shopBySlug(slug, locale);
  if (!shop) notFound();
  const now = new Date();
  const [{ cards }, prices] = await Promise.all([getShopCastCards(shop, now, locale), getShopPriceList(shop.id, now, locale)]);
  const todays = cards.filter((c) => c.badge.kind !== "off");
  const m = guestMessages[locale];
  const t = m.shop;
  const yen = commonMessages[locale].yen;
  const href = (p: string) => localizedPath(p, locale);

  return (
    <article className="space-y-6">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.shops, path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
        ]}
      />
      <JsonLd data={shopJsonLd(shop, prices, locale)} />
      <ShopTabs slug={shop.slug} current="top" locale={locale} />
      <h1 className="text-lg font-bold">{t.topHeading(shop.name)}</h1>

      <section>
        <h2 className="mb-2 font-bold">{t.today(todays.length)}</h2>
        {todays.length === 0 ? (
          <p className="text-sm">{t.todayEmpty}</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {todays.map((c) => (
              <CastCard
                key={c.castId}
                card={c}
                shopName={shop.name}
                cutoffHour={shop.dayCutoffHour}
                showOuenBadge={shop.showOuenBadge}
                locale={locale}
              />
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm">
          <Link href={href(`/shop/${shop.slug}/schedule`)} className="text-accent underline">
            {t.seeSchedule}
          </Link>
        </p>
      </section>

      <section>
        <h2 className="mb-2 font-bold">{t.priceExcerpt}</h2>
        {prices ? (
          <ul className="text-sm">
            {prices.courses.map((c) => (
              <li key={c.courseId} className="flex justify-between border-b py-1">
                <span>{c.name}</span>
                <span>{yen(c.amountYen)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">{t.pricePreparing}</p>
        )}
        <p className="mt-2 text-sm">
          <Link href={href(`/shop/${shop.slug}/price`)} className="text-accent underline">
            {t.priceDetail}
          </Link>
        </p>
      </section>

      <section>
        <h2 className="mb-2 font-bold">{t.infoHeading}</h2>
        <dl className="grid grid-cols-[7em_1fr] gap-y-1 text-sm">
          <dt className="text-gray-600">{t.hours}</dt>
          <dd>{formatBusinessHours(shop.openMinute, shop.closeMinute)}</dd>
          <dt className="text-gray-600">{t.phone}</dt>
          <dd>{shop.phone}</dd>
          <dt className="text-gray-600">{shop.location.mode === "address" ? t.address : t.dispatchArea}</dt>
          <dd>
            {shop.location.mode === "address"
              ? shop.location.address
              : shop.location.areas.join(commonMessages[locale].listSep) || t.preparing}
          </dd>
        </dl>
        <p className="mt-2 text-sm">
          <Link href={href(`/shop/${shop.slug}/info`)} className="text-accent underline">
            {t.infoDetail}
          </Link>
        </p>
      </section>
    </article>
  );
}
