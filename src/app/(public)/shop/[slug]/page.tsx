import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopPriceList } from "@/server/pricing/display";
import { getShopCastCards, shopBySlug } from "@/server/guest/pages";
import { shopJsonLd, shopTitleCore } from "@/server/guest/seo";
import { publicMetadata } from "@/lib/site";
import { formatBusinessHours } from "@/lib/time/tokyo";
import { Breadcrumbs, CastCard, JsonLd, ShopTabs, yen } from "@/components/guest/ui";

export async function generateMetadata({ params }: PageProps<"/shop/[slug]">): Promise<Metadata> {
  const shop = await shopBySlug((await params).slug);
  if (!shop) return {};
  return publicMetadata({
    title: shopTitleCore(shop),
    description: `${shop.prefecture}${shop.city}の${shop.genre}「${shop.name}」の公式サイト。本日の出勤、料金システム、ネット予約（会員登録不要）。`,
    path: `/shop/${shop.slug}`,
  });
}

export default function ShopTopPage({ params }: PageProps<"/shop/[slug]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <ShopTop params={params} />
    </Suspense>
  );
}

async function ShopTop({ params }: { params: PageProps<"/shop/[slug]">["params"] }) {
  const { slug } = await params;
  await connection();
  const shop = await shopBySlug(slug);
  if (!shop) notFound();
  const now = new Date();
  const [{ cards }, prices] = await Promise.all([getShopCastCards(shop, now), getShopPriceList(shop.id, now)]);
  const todays = cards.filter((c) => c.badge.kind !== "off");

  return (
    <article className="space-y-6">
      <Breadcrumbs items={[{ name: "店舗一覧", path: "/" }, { name: shop.name, path: `/shop/${shop.slug}` }]} />
      <JsonLd data={shopJsonLd(shop, prices)} />
      <ShopTabs slug={shop.slug} current="top" />
      <h1 className="text-lg font-bold">{shop.name} トップ</h1>

      <section>
        <h2 className="mb-2 font-bold">本日の出勤（{todays.length}名）</h2>
        {todays.length === 0 ? (
          <p className="text-sm">本日の出勤予定はありません。</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {todays.map((c) => (
              <CastCard key={c.castId} card={c} shopName={shop.name} cutoffHour={shop.dayCutoffHour} showOuenBadge={shop.showOuenBadge} />
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm">
          <Link href={`/shop/${shop.slug}/schedule`} className="text-accent underline">
            7日間の出勤情報・空き時間を見る
          </Link>
        </p>
      </section>

      <section>
        <h2 className="mb-2 font-bold">料金（抜粋）</h2>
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
          <p className="text-sm">料金は準備中です。</p>
        )}
        <p className="mt-2 text-sm">
          <Link href={`/shop/${shop.slug}/price`} className="text-accent underline">
            料金システムの詳細
          </Link>
        </p>
      </section>

      <section>
        <h2 className="mb-2 font-bold">店舗情報</h2>
        <dl className="grid grid-cols-[7em_1fr] gap-y-1 text-sm">
          <dt className="text-gray-500">営業時間</dt>
          <dd>{formatBusinessHours(shop.openMinute, shop.closeMinute)}</dd>
          <dt className="text-gray-500">電話</dt>
          <dd>{shop.phone}</dd>
          <dt className="text-gray-500">{shop.location.mode === "address" ? "住所" : "派遣エリア"}</dt>
          <dd>{shop.location.mode === "address" ? shop.location.address : shop.location.areas.join("・") || "準備中"}</dd>
        </dl>
        <p className="mt-2 text-sm">
          <Link href={`/shop/${shop.slug}/info`} className="text-accent underline">
            店舗情報の詳細
          </Link>
        </p>
      </section>
    </article>
  );
}
