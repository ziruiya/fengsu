import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getPublicShopBySlug, getShopWeekBoard } from "@/server/shops";
import { getShopPriceList } from "@/server/pricing/display";
import { businessDateOf, formatBusinessHours } from "@/lib/time/tokyo";
import { WeekBoard } from "@/components/WeekBoard";
import { PriceTable } from "@/components/PriceTable";

export default function ShopPage({ params }: PageProps<"/shop/[slug]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <ShopContent params={params} />
    </Suspense>
  );
}

async function ShopContent({ params }: { params: PageProps<"/shop/[slug]">["params"] }) {
  const { slug } = await params;
  await connection();
  const shop = await getPublicShopBySlug(slug);
  if (!shop) notFound();

  const now = new Date();
  const today = businessDateOf(now, shop.dayCutoffHour);
  const [board, prices] = await Promise.all([
    getShopWeekBoard({ id: shop.id, day_cutoff_hour: shop.dayCutoffHour }, today, 7, { publicOnly: true }),
    getShopPriceList(shop.id, now),
  ]);

  return (
    <article className="space-y-8">
      <header>
        <h1 className="text-2xl font-bold">{shop.name}</h1>
        <p className="text-sm text-gray-600">
          {shop.areaLabel}・{shop.genre}
        </p>
        {!shop.acceptingReservations && (
          <p className="mt-2 rounded bg-gray-100 p-2 text-sm">現在ネット予約の受付を停止しています。</p>
        )}
      </header>

      <section>
        <h2 className="mb-2 text-lg font-bold">出勤情報</h2>
        {board.casts.length === 0 ? (
          <p className="text-sm">在籍情報は準備中です。</p>
        ) : (
          <WeekBoard
            dates={board.dates}
            casts={board.casts}
            showOuenBadge={shop.showOuenBadge}
            castHref={(c) => `/girl/${c.castId}`}
          />
        )}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-bold">料金システム</h2>
        {prices ? <PriceTable prices={prices} /> : <p className="text-sm">料金は準備中です。</p>}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-bold">店舗情報</h2>
        <dl className="grid grid-cols-[7em_1fr] gap-y-1 text-sm">
          <dt className="text-gray-500">営業時間</dt>
          <dd>{formatBusinessHours(shop.openMinute, shop.closeMinute)}</dd>
          <dt className="text-gray-500">電話</dt>
          <dd>{shop.phone}</dd>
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
        </dl>
      </section>
    </article>
  );
}
