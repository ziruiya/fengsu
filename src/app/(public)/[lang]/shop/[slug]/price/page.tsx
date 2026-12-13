import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopPriceList } from "@/server/pricing/display";
import { shopBySlug } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { publicMetadata } from "@/lib/site";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, Loading, ShopTabs } from "@/components/guest/ui";
import { PriceTable } from "@/components/PriceTable";
import { homeNavLabel, isSingleShopSite } from "@/server/site-shop";

export async function generateMetadata({ params }: PageProps<"/[lang]/shop/[slug]/price">): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await shopBySlug((await params).slug, locale);
  if (!shop) return {};
  const m = guestMessages[locale];
  return publicMetadata({
    title: m.shop.sectionTitle(m.nav.price, shop.name, shop.city, shop.genre),
    description: m.shop.priceDescription(shop.name, shop.city),
    path: `/shop/${shop.slug}/price`,
    locale,
  });
}

export default function PricePage({ params }: PageProps<"/[lang]/shop/[slug]/price">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Price params={params} />
    </Suspense>
  );
}

async function Price({ params }: { params: PageProps<"/[lang]/shop/[slug]/price">["params"] }) {
  const locale = await localeOf(params);
  const { slug } = await params;
  await connection();
  const shop = await shopBySlug(slug, locale);
  if (!shop) notFound();
  const prices = await getShopPriceList(shop.id, new Date(), locale);
  const m = guestMessages[locale];
  return (
    <article className="space-y-4">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: homeNavLabel(m.nav), path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
          { name: m.nav.price, path: `/shop/${shop.slug}/price` },
        ]}
      />
      <ShopTabs slug={shop.slug} current="price" locale={locale} />
      <h1 className="text-xl font-bold">{m.nav.price}</h1>
      {prices ? <PriceTable prices={prices} locale={locale} /> : <p className="g-info">{m.shop.pricePreparing}</p>}
      {!isSingleShopSite() && <p className="g-note">{m.shop.priceOuenNote}</p>}
    </article>
  );
}
