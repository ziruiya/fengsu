import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopById } from "@/server/shops";
import { getShopCastCards, shopBySlug } from "@/server/guest/pages";
import { getShopDayTimetable } from "@/server/guest/timetable";
import { privateRobots } from "@/lib/site";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import { Avatar, ShopTabs, formatSizes, yen } from "@/components/guest/ui";

// 某一格可约的女孩：筛选结果页，不收录（canonical 到出勤情報正本页）
export async function generateMetadata({ params }: PageProps<"/shop/[slug]/available">): Promise<Metadata> {
  const shop = await shopBySlug((await params).slug);
  if (!shop) return {};
  return {
    title: `ご予約可能な女の子｜${shop.name}`,
    robots: privateRobots,
    alternates: { canonical: `/shop/${shop.slug}/schedule` },
  };
}

export default function AvailablePage(props: PageProps<"/shop/[slug]/available">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <Available {...props} />
    </Suspense>
  );
}

async function Available({ params, searchParams }: PageProps<"/shop/[slug]/available">) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const shop = await shopBySlug(slug);
  if (!shop) notFound();
  const start = new Date(typeof sp.start === "string" ? sp.start : "");
  if (Number.isNaN(start.getTime())) notFound();
  const now = new Date();
  const date = businessDateOf(start, shop.dayCutoffHour);
  const row = (await getShopById(shop.id))!;
  const [timetable, { cards }] = await Promise.all([getShopDayTimetable(row, date, now), getShopCastCards(shop, now)]);
  const openIds = new Set(
    [...timetable.byCast].filter(([, cells]) => cells.some((c) => c.start.getTime() === start.getTime() && c.mark === "open")).map(([id]) => id),
  );
  const list = cards.filter((c) => openIds.has(c.castId));
  const startParam = encodeURIComponent(start.toISOString());

  return (
    <article className="space-y-4">
      <ShopTabs slug={shop.slug} current="schedule" />
      <h1 className="text-lg font-bold">
        {formatBusinessDateShort(date)} {displayHourLabel(start, date)}〜 ご予約可能な女の子
      </h1>
      {list.length === 0 ? (
        <p className="text-sm">
          申し訳ありません。この時間はご予約可能な女の子がいなくなりました。
          <Link href={`/shop/${shop.slug}/schedule?d=${date}`} className="text-accent underline">
            空き状況に戻る
          </Link>
        </p>
      ) : (
        <>
          <Link
            href={`/reserve?shop=${shop.slug}&cast=free&start=${startParam}`}
            rel="nofollow"
            className="block rounded border-2 border-dashed border-accent p-3 text-center text-sm font-bold text-accent"
          >
            フリー（女の子おまかせ）で予約する
          </Link>
          <ul className="grid gap-2 sm:grid-cols-2">
            {list.map((c) => (
              <li key={c.castId} className="flex gap-3 rounded border p-3">
                <Avatar name={c.stageName} shopName={shop.name} />
                <div className="min-w-0 flex-1 space-y-1 text-sm">
                  <p className="font-bold">
                    <Link href={`/girl/${c.castId}`} className="text-accent underline">
                      {c.stageName}
                    </Link>
                    <span className="ml-1 font-normal text-gray-600">({c.age})</span>
                    {shop.showOuenBadge && c.ouenHere && <span className="ml-1 rounded bg-sky-100 px-1 text-xs font-normal text-sky-800">応援</span>}
                  </p>
                  <p className="text-gray-600">{formatSizes(c.heightCm, c.extras)}</p>
                  {c.fromYen !== null && <p>基本料金 {yen(c.fromYen)}〜</p>}
                  <Link
                    href={`/reserve?shop=${shop.slug}&cast=${c.castId}&start=${startParam}`}
                    rel="nofollow"
                    className="inline-block rounded bg-accent px-3 py-1 font-bold text-white"
                  >
                    この子で予約する
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  );
}
