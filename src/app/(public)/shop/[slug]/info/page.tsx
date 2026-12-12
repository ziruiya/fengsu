import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { shopBySlug } from "@/server/guest/pages";
import { listShopStations } from "@/server/guest/station";
import { publicMetadata } from "@/lib/site";
import { formatBusinessHours } from "@/lib/time/tokyo";
import { Breadcrumbs, ShopTabs } from "@/components/guest/ui";

export async function generateMetadata({ params }: PageProps<"/shop/[slug]/info">): Promise<Metadata> {
  const shop = await shopBySlug((await params).slug);
  if (!shop) return {};
  return publicMetadata({
    title: `店舗情報｜${shop.name}（${shop.city}・${shop.genre}）`,
    description: `${shop.name}の営業時間・電話番号・${shop.location.mode === "address" ? "所在地" : "派遣エリア"}。`,
    path: `/shop/${shop.slug}/info`,
  });
}

export default function InfoPage({ params }: PageProps<"/shop/[slug]/info">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <Info params={params} />
    </Suspense>
  );
}

async function Info({ params }: { params: PageProps<"/shop/[slug]/info">["params"] }) {
  const { slug } = await params;
  await connection();
  const shop = await shopBySlug(slug);
  if (!shop) notFound();
  const stations = await listShopStations(shop.id);
  return (
    <article className="space-y-4">
      <Breadcrumbs
        items={[
          { name: "店舗一覧", path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
          { name: "店舗情報", path: `/shop/${shop.slug}/info` },
        ]}
      />
      <ShopTabs slug={shop.slug} current="info" />
      <h1 className="text-lg font-bold">店舗情報</h1>
      <dl className="grid grid-cols-[7em_1fr] gap-y-2 text-sm">
        <dt className="text-gray-500">店名</dt>
        <dd>{shop.name}</dd>
        <dt className="text-gray-500">業種</dt>
        <dd>{shop.genre}</dd>
        <dt className="text-gray-500">営業時間</dt>
        <dd>{formatBusinessHours(shop.openMinute, shop.closeMinute)}</dd>
        <dt className="text-gray-500">電話</dt>
        <dd>
          <a href={`tel:${shop.phone.replace(/[^0-9+]/g, "")}`} className="text-accent underline">
            {shop.phone}
          </a>
        </dd>
        {shop.location.mode === "address" ? (
          <>
            <dt className="text-gray-500">住所</dt>
            <dd>{shop.location.address}</dd>
          </>
        ) : (
          <>
            <dt className="text-gray-500">派遣エリア</dt>
            <dd>{shop.location.areas.length ? shop.location.areas.join("・") : "準備中"}</dd>
          </>
        )}
        {stations.length > 0 && (
          <>
            <dt className="text-gray-500">{shop.location.mode === "address" ? "最寄り駅" : "派遣可能駅"}</dt>
            <dd>
              <ul>
                {stations.map((st) => (
                  <li key={st.slug}>
                    <Link href={`/station/${st.slug}`} className="text-accent underline">
                      {st.name}
                    </Link>
                    {shop.location.mode === "address" && st.walkMinutes !== null && `（徒歩${st.walkMinutes}分）`}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        <dt className="text-gray-500">エリア</dt>
        <dd>
          {shop.areaSlug ? (
            <Link href={`/area/${shop.areaSlug}`} className="text-accent underline">
              {shop.prefecture}
              {shop.city}の店舗
            </Link>
          ) : (
            `${shop.prefecture}${shop.city}`
          )}
        </dd>
      </dl>
      <p className="text-xs text-gray-500">18歳未満（高校生を含む）の方のご利用は固くお断りいたします。</p>
    </article>
  );
}
