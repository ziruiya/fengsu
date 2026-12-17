import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopCastCards, siteShop } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { itemListJsonLd, publicMetadata } from "@/lib/site";
import { guestMessages } from "@/i18n/messages/guest";
import { businessDateOf } from "@/lib/time/tokyo";
import { Breadcrumbs, CastCard, CastGrid, JsonLd, Loading, RelatedLinks, ShopTabs } from "@/components/guest/ui";
import { ShopChrome } from "@/components/guest/shop/ShopChrome";

export async function generateMetadata({ params }: PageProps<"/[lang]/girls">): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  if (!shop) return {};
  const m = guestMessages[locale];
  return publicMetadata({
    title: m.shop.girlsSeoTitle(shop.name, shop.city, shop.genre),
    description: m.shop.overrides[shop.slug as keyof typeof m.shop.overrides]?.girlsSeoDescription(shop.name, shop.city) ?? m.shop.girlsSeoDescription(shop.name, shop.city),
    path: "/girls",
    locale,
  });
}

export default function GirlsPage({ params }: PageProps<"/[lang]/girls">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Girls params={params} />
    </Suspense>
  );
}

async function Girls({ params }: { params: PageProps<"/[lang]/girls">["params"] }) {
  const locale = await localeOf(params);
  await connection();
  const shop = await siteShop(locale);
  if (!shop) notFound();
  const { cards } = await getShopCastCards(shop, new Date(), locale);
  const m = guestMessages[locale];
  return (
    <article className="space-y-6">
      <ShopChrome locale={locale} />
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.top, path: "/" },
          { name: m.nav.girls, path: "/girls" },
        ]}
      />
      <ShopTabs current="girls" locale={locale} />
      <JsonLd
        data={itemListJsonLd(
          m.shop.related.girls(shop.name),
          cards.map((c) => ({ name: c.stageName, path: `/girl/${c.castId}` })),
          locale,
        )}
      />
      <h1 className="text-xl font-bold">{m.shop.girlsHeading(shop.name, shop.city, shop.genre, cards.length)}</h1>
      {cards.length === 0 ? (
        <p className="g-info">{m.shop.girlsEmpty}</p>
      ) : (
        <CastGrid>
          {cards.map((c) => (
            <CastCard
              key={c.castId}
              card={c}
              shopName={shop.name}
              shopCity={shop.city}
              cutoffHour={shop.dayCutoffHour}
              locale={locale}
              businessDate={businessDateOf(new Date(), shop.dayCutoffHour)}
            />
          ))}
        </CastGrid>
      )}
      <p className="g-note">{m.shop.girlsNote}</p>
      <RelatedLinks
        locale={locale}
        links={[
          { path: "/schedule", label: m.shop.related.schedule(shop.name) },
          { path: "/price", label: m.shop.related.price(shop.name) },
          { path: "/coupons", label: m.shop.related.coupons(shop.name) },
          { path: "/info", label: m.shop.related.info(shop.name) },
        ]}
      />
    </article>
  );
}
