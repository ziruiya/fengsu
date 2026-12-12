import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { listPublicShops } from "@/server/shops";
import { listAreaPaths } from "@/server/guest/area";
import { listStationPaths } from "@/server/guest/station";
import { businessDateOf } from "@/lib/time/tokyo";
import { absoluteUrl, publicMetadata, SITE_NAME } from "@/lib/site";
import { JsonLd } from "@/components/guest/ui";
import { AreaShopList } from "@/components/guest/AreaShopList";

export const metadata: Metadata = {
  ...publicMetadata({
    title: `${SITE_NAME}｜店舗一覧`,
    description: "グループ各店舗の公式サイト。本日の出勤・料金・会員登録不要のネット予約。",
    path: "/",
  }),
  // 首页标题不加模板后缀（已含站名）
  title: { absolute: `${SITE_NAME}｜店舗一覧` },
};

export default function HomePage() {
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">店舗一覧</h1>
      <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
        <ShopList />
      </Suspense>
      <p className="text-sm">
        <Link href="/reservation" className="text-accent underline">
          ご予約の確認・キャンセル
        </Link>
      </p>
    </div>
  );
}

async function ShopList() {
  await connection();
  // 首页「今日出勤人数」按默认切换时刻 6:00 判定营业日
  const now = new Date();
  const [shops, areas, stations] = await Promise.all([listPublicShops(businessDateOf(now)), listAreaPaths(now), listStationPaths()]);
  if (shops.length === 0) return <p>公開中の店舗はありません。</p>;
  return (
    <>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: absoluteUrl("/") }} />
      <AreaShopList shops={shops} />
      {areas.length > 0 && (
        <section>
          <h2 className="mb-2 font-bold">エリアから探す</h2>
          <ul className="flex flex-wrap gap-2 text-sm">
            {areas.map((a) => (
              <li key={a.path}>
                <Link href={a.path} className="block rounded border px-3 py-1 text-accent">
                  {a.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {stations.length > 0 && (
        <section>
          <h2 className="mb-2 font-bold">駅から探す</h2>
          <ul className="flex flex-wrap gap-2 text-sm">
            {stations.map((a) => (
              <li key={a.path}>
                <Link href={a.path} className="block rounded border px-3 py-2 text-accent">
                  {a.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
