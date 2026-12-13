import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopCastCards, shopBySlug } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { publicMetadata } from "@/lib/site";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, CastCard, CastGrid, Loading, ShopTabs } from "@/components/guest/ui";
import { homeNavLabel, isSingleShopSite } from "@/server/site-shop";

export async function generateMetadata({ params }: PageProps<"/[lang]/shop/[slug]/girls">): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await shopBySlug((await params).slug, locale);
  if (!shop) return {};
  const m = guestMessages[locale];
  return publicMetadata({
    title: m.shop.sectionTitle(m.nav.girls, shop.name, shop.city, shop.genre),
    description: m.shop.girlsDescription(shop.name, shop.city),
    path: `/shop/${shop.slug}/girls`,
    locale,
  });
}

export default function GirlsPage({ params }: PageProps<"/[lang]/shop/[slug]/girls">) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Girls params={params} />
    </Suspense>
  );
}

async function Girls({ params }: { params: PageProps<"/[lang]/shop/[slug]/girls">["params"] }) {
  const locale = await localeOf(params);
  const { slug } = await params;
  await connection();
  const shop = await shopBySlug(slug, locale);
  if (!shop) notFound();
  const { cards } = await getShopCastCards(shop, new Date(), locale);
  const m = guestMessages[locale];
  return (
    <article className="space-y-6">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: homeNavLabel(m.nav), path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
          { name: m.nav.girls, path: `/shop/${shop.slug}/girls` },
        ]}
      />
      <ShopTabs slug={shop.slug} current="girls" locale={locale} />
      <h1 className="text-xl font-bold">{m.shop.girlsHeading(cards.length)}</h1>
      {cards.length === 0 ? (
        <p className="g-info">{m.shop.girlsEmpty}</p>
      ) : (
        <CastGrid>
          {cards.map((c) => (
            <CastCard
              key={c.castId}
              card={c}
              shopName={shop.name}
              cutoffHour={shop.dayCutoffHour}
              showOuenBadge={shop.showOuenBadge}
              locale={locale}
            />
          ))}
        </CastGrid>
      )}
      <p className="g-note">{isSingleShopSite() ? m.shop.girlsNoteSingle : m.shop.girlsNote}</p>
    </article>
  );
}
