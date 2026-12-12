import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopCastCards, shopBySlug } from "@/server/guest/pages";
import { publicMetadata } from "@/lib/site";
import { Breadcrumbs, CastCard, ShopTabs } from "@/components/guest/ui";

export async function generateMetadata({ params }: PageProps<"/shop/[slug]/girls">): Promise<Metadata> {
  const shop = await shopBySlug((await params).slug);
  if (!shop) return {};
  return publicMetadata({
    title: `女の子一覧｜${shop.name}（${shop.city}・${shop.genre}）`,
    description: `${shop.name}（${shop.city}）の在籍・出勤中の女の子一覧。次回のご案内可能時刻と基本料金を掲載。`,
    path: `/shop/${shop.slug}/girls`,
  });
}

export default function GirlsPage({ params }: PageProps<"/shop/[slug]/girls">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <Girls params={params} />
    </Suspense>
  );
}

async function Girls({ params }: { params: PageProps<"/shop/[slug]/girls">["params"] }) {
  const { slug } = await params;
  await connection();
  const shop = await shopBySlug(slug);
  if (!shop) notFound();
  const { cards } = await getShopCastCards(shop, new Date());
  return (
    <article className="space-y-4">
      <Breadcrumbs
        items={[
          { name: "店舗一覧", path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
          { name: "女の子一覧", path: `/shop/${shop.slug}/girls` },
        ]}
      />
      <ShopTabs slug={shop.slug} current="girls" />
      <h1 className="text-lg font-bold">女の子一覧（{cards.length}名）</h1>
      {cards.length === 0 ? (
        <p className="text-sm">在籍情報は準備中です。</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {cards.map((c) => (
            <CastCard key={c.castId} card={c} shopName={shop.name} cutoffHour={shop.dayCutoffHour} showOuenBadge={shop.showOuenBadge} />
          ))}
        </ul>
      )}
      <p className="text-xs text-gray-500">基本料金＝最安コース＋指名料（特別指名料を含む）。応援＝他店舗所属の女の子の当店出勤。</p>
    </article>
  );
}
