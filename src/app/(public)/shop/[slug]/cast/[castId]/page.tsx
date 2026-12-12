import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { getPublicShopBySlug, getShopWeekBoard } from "@/server/shops";
import { businessDateOf } from "@/lib/time/tokyo";
import { WeekBoard } from "@/components/WeekBoard";
import { CastPriceTable } from "@/components/PriceTable";
import { getCastPriceTable } from "@/server/pricing/display";

type Params = PageProps<"/shop/[slug]/cast/[castId]">["params"];

export default function CastPage({ params }: PageProps<"/shop/[slug]/cast/[castId]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <CastContent params={params} />
    </Suspense>
  );
}

async function CastContent({ params }: { params: Params }) {
  const { slug, castId } = await params;
  await connection();
  const shop = await getPublicShopBySlug(slug);
  if (!shop) notFound();
  const today = businessDateOf(new Date(), shop.dayCutoffHour);
  // 只在本店范围内找女孩：别店的 shopCastId 在这里一律 404
  const board = await getShopWeekBoard({ id: shop.id, day_cutoff_hour: shop.dayCutoffHour }, today, 7, {
    publicOnly: true,
  });
  const cast = board.casts.find((c) => c.shopCastId === castId);
  if (!cast) notFound();
  const prices = await getCastPriceTable(shop.id, cast.shopCastId, new Date());

  return (
    <article className="space-y-6">
      <p className="text-sm">
        <Link href={`/shop/${shop.slug}`} className="text-accent underline">
          {shop.name}
        </Link>
      </p>
      <header>
        <h1 className="text-2xl font-bold">
          {cast.stageName}
          <span className="ml-2 text-base font-normal">({cast.age})</span>
        </h1>
        {cast.catchCopy && <p className="text-sm text-gray-600">{cast.catchCopy}</p>}
      </header>
      <section>
        <h2 className="mb-2 font-bold">プロフィール</h2>
        <dl className="grid grid-cols-[6em_1fr] gap-y-1 text-sm">
          <dt className="text-gray-500">年齢</dt>
          <dd>{cast.age}歳</dd>
          <dt className="text-gray-500">身長</dt>
          <dd>{cast.heightCm ? `${cast.heightCm}cm` : "-"}</dd>
        </dl>
      </section>
      <section>
        <h2 className="mb-2 font-bold">料金</h2>
        {prices ? <CastPriceTable table={prices} /> : <p className="text-sm">料金は準備中です。</p>}
      </section>
      <section>
        <h2 className="mb-2 font-bold">出勤予定</h2>
        <WeekBoard dates={board.dates} casts={[cast]} />
        <p className="mt-2 text-xs text-gray-500">時間表とネット予約は予約機能の実装後に表示されます。</p>
      </section>
    </article>
  );
}
