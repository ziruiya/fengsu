import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopPriceList } from "@/server/pricing/display";
import { siteShop } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { publicMetadata } from "@/lib/site";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, Loading, RelatedLinks, ShopTabs } from "@/components/guest/ui";
import { ShopChrome } from "@/components/guest/shop/ShopChrome";
import { PriceTable } from "@/components/PriceTable";
import { homeNavLabel, isSingleShopSite } from "@/server/site-shop";

export async function generateMetadata({ params }: PageProps<"/[lang]/price">): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  if (!shop) return {};
  const m = guestMessages[locale];
  return publicMetadata({
    title: m.shop.priceSeoTitle(shop.name, shop.city, shop.genre),
    description: m.shop.priceSeoDescription(shop.name, shop.city),
    path: "/price",
    locale,
  });
}

export default function PricePage({ params }: PageProps<"/[lang]/price">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Price params={params} />
    </Suspense>
  );
}

async function Price({ params }: { params: PageProps<"/[lang]/price">["params"] }) {
  const locale = await localeOf(params);
  await connection();
  const shop = await siteShop(locale);
  if (!shop) notFound();
  const prices = await getShopPriceList(shop.id, new Date(), locale);
  const m = guestMessages[locale];
  return (
    <article className="space-y-4">
      <ShopChrome locale={locale} />
      <Breadcrumbs
        locale={locale}
        items={[
          { name: homeNavLabel(m.nav), path: "/" },
          { name: m.nav.price, path: "/price" },
        ]}
      />
      <ShopTabs current="price" locale={locale} />
      <h1 className="text-xl font-bold">{m.nav.price}</h1>
      {prices ? <PriceTable prices={prices} locale={locale} /> : <p className="g-info">{m.shop.pricePreparing}</p>}
      {!isSingleShopSite() && <p className="g-note">{m.shop.priceOuenNote}</p>}
      <RelatedLinks
        locale={locale}
        links={[
          { path: "/girls", label: m.shop.related.girls(shop.name) },
          { path: "/schedule", label: m.shop.related.schedule(shop.name) },
          { path: "/coupons", label: m.shop.related.coupons(shop.name) },
          { path: "/info", label: m.shop.related.info(shop.name) },
        ]}
      />
    </article>
  );
}
