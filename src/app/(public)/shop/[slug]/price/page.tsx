import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopPriceList } from "@/server/pricing/display";
import { shopBySlug } from "@/server/guest/pages";
import { publicMetadata } from "@/lib/site";
import { Breadcrumbs, ShopTabs } from "@/components/guest/ui";
import { PriceTable } from "@/components/PriceTable";

export async function generateMetadata({ params }: PageProps<"/shop/[slug]/price">): Promise<Metadata> {
  const shop = await shopBySlug((await params).slug);
  if (!shop) return {};
  return publicMetadata({
    title: `料金システム｜${shop.name}（${shop.city}・${shop.genre}）`,
    description: `${shop.name}（${shop.city}）の料金システム。コース料金・指名料・オプション・延長料金。ネット予約の合計金額と同じ料金表です。`,
    path: `/shop/${shop.slug}/price`,
  });
}

export default function PricePage({ params }: PageProps<"/shop/[slug]/price">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <Price params={params} />
    </Suspense>
  );
}

async function Price({ params }: { params: PageProps<"/shop/[slug]/price">["params"] }) {
  const { slug } = await params;
  await connection();
  const shop = await shopBySlug(slug);
  if (!shop) notFound();
  const prices = await getShopPriceList(shop.id, new Date());
  return (
    <article className="space-y-4">
      <Breadcrumbs
        items={[
          { name: "店舗一覧", path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
          { name: "料金システム", path: `/shop/${shop.slug}/price` },
        ]}
      />
      <ShopTabs slug={shop.slug} current="price" />
      <h1 className="text-lg font-bold">料金システム</h1>
      {prices ? <PriceTable prices={prices} /> : <p className="text-sm">料金は準備中です。</p>}
      <p className="text-xs text-gray-500">他店舗所属の女の子が応援出勤する日も、当店の料金表でご案内します（特別指名料は女の子ごと）。</p>
    </article>
  );
}
