import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { getPublicCastProfile, type PublicCastShift } from "@/server/shops";
import { addDays, businessDateOf, displayHourLabel, formatBusinessDateShort, fromBusinessMinutes } from "@/lib/time/tokyo";
import { CastPriceTable } from "@/components/PriceTable";
import { getCastPriceTable } from "@/server/pricing/display";

/**
 * 女孩个人页：全连锁只有一个（计划书 §15.3）。按日期列出她在各店的出勤并标明店铺——
 * 同一天可能上午在 A 店、晚上在 B 店，按店铺分段显示，不混成一张无店别的表。
 * 料金按「勤務店」分别显示（价格跟店走，特別指名料跟人走）。
 */
export default function GirlPage({ params }: PageProps<"/girl/[castId]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <GirlContent params={params} />
    </Suspense>
  );
}

async function GirlContent({ params }: { params: PageProps<"/girl/[castId]">["params"] }) {
  const { castId } = await params;
  await connection();
  const now = new Date();
  const today = businessDateOf(now);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const cast = await getPublicCastProfile(castId, fromBusinessMinutes(today, 0), fromBusinessMinutes(addDays(today, 7), 6 * 60));
  if (!cast) notFound();

  const byDate = new Map<string, PublicCastShift[]>();
  for (const s of cast.shifts) byDate.set(s.businessDate, [...(byDate.get(s.businessDate) ?? []), s]);

  // 料金表：所属店 + 本周有出勤的店（按勤務店的价格簿）
  const shopIds = [...new Set([cast.homeShop.id, ...cast.shifts.map((s) => s.shopId)])];
  const shopNames = new Map([[cast.homeShop.id, cast.homeShop.name], ...cast.shifts.map((s) => [s.shopId, s.shopName] as const)]);
  const tables = await Promise.all(shopIds.map(async (id) => ({ id, table: await getCastPriceTable(id, cast.castId, now) })));

  return (
    <article className="space-y-6">
      <p className="text-sm">
        所属：
        <Link href={`/shop/${cast.homeShop.slug}`} className="text-accent underline">
          {cast.homeShop.name}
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
        <h2 className="mb-2 font-bold">出勤予定（店舗別）</h2>
        <ul className="divide-y rounded border text-sm">
          {days.map((d) => {
            const list = byDate.get(d) ?? [];
            return (
              <li key={d} className="flex gap-3 p-2">
                <span className="w-16 shrink-0 text-gray-500">{formatBusinessDateShort(d)}</span>
                {list.length === 0 ? (
                  <span>-</span>
                ) : (
                  <span className="space-y-1">
                    {list.map((s, i) => (
                      <span key={i} className="block" data-shop={s.shopSlug}>
                        {displayHourLabel(s.from, d)}〜{displayHourLabel(s.to, d)}{" "}
                        <Link href={`/shop/${s.shopSlug}`} className="text-accent underline">
                          {s.shopName}
                        </Link>
                      </span>
                    ))}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs text-gray-500">ご予約は「日付＋店舗＋時間」でお選びください（時間表は予約機能の実装後に表示）。</p>
      </section>
      <section className="space-y-4">
        <h2 className="font-bold">料金</h2>
        {tables.map(({ id, table }) => (
          <div key={id}>
            <h3 className="mb-1 text-sm font-bold">{shopNames.get(id)}で出勤の場合</h3>
            {table ? <CastPriceTable table={table} /> : <p className="text-sm">料金は準備中です。</p>}
          </div>
        ))}
      </section>
    </article>
  );
}
