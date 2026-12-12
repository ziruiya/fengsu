import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopById, getShopWeekBoard } from "@/server/shops";
import { getShopDayTimetable, weekDates } from "@/server/guest/timetable";
import { shopBySlug } from "@/server/guest/pages";
import { publicMetadata } from "@/lib/site";
import { formatBusinessDateShort } from "@/lib/time/tokyo";
import { Breadcrumbs, DateTabs, ShopTabs } from "@/components/guest/ui";
import { ShopTimetable } from "@/components/guest/Timetable";
import { WeekBoard } from "@/components/WeekBoard";

export async function generateMetadata({ params }: PageProps<"/shop/[slug]/schedule">): Promise<Metadata> {
  const shop = await shopBySlug((await params).slug);
  if (!shop) return {};
  // ?d= 只是同一页的日期切换：canonical 指向无参数的正本页（14.1.8）
  return publicMetadata({
    title: `出勤情報｜${shop.name}（${shop.city}・${shop.genre}）`,
    description: `${shop.name}（${shop.city}）の7日間の出勤情報と30分ごとの空き状況。空いている時間からそのままネット予約できます。`,
    path: `/shop/${shop.slug}/schedule`,
  });
}

export default function SchedulePage({ params, searchParams }: PageProps<"/shop/[slug]/schedule">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <Schedule params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Schedule({
  params,
  searchParams,
}: {
  params: PageProps<"/shop/[slug]/schedule">["params"];
  searchParams: PageProps<"/shop/[slug]/schedule">["searchParams"];
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const shop = await shopBySlug(slug);
  if (!shop) notFound();
  const now = new Date();
  const dates = weekDates(now, shop.dayCutoffHour);
  const date = typeof sp.d === "string" && dates.includes(sp.d) ? sp.d : dates[0];
  const row = (await getShopById(shop.id))!;
  const [timetable, board] = await Promise.all([
    getShopDayTimetable(row, date, now),
    getShopWeekBoard({ id: shop.id, day_cutoff_hour: shop.dayCutoffHour }, dates[0], 7, { publicOnly: true }),
  ]);

  return (
    <article className="space-y-6">
      <Breadcrumbs
        items={[
          { name: "店舗一覧", path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
          { name: "出勤情報", path: `/shop/${shop.slug}/schedule` },
        ]}
      />
      <ShopTabs slug={shop.slug} current="schedule" />
      <h1 className="text-lg font-bold">出勤情報・空き状況</h1>

      <section className="space-y-2">
        <h2 className="font-bold">{formatBusinessDateShort(date)}の空き状況</h2>
        <DateTabs dates={dates} current={date} hrefFor={(d) => `/shop/${shop.slug}/schedule?d=${d}`} />
        {!timetable.webOpenNow && (
          <p className="rounded bg-gray-100 p-2 text-xs">
            ただいまネット予約の受付時間外です（お店から確認のお電話ができる時間のみ受付）。空き時間は TEL 表示になります。
          </p>
        )}
        <ShopTimetable slug={shop.slug} date={date} slots={timetable.slots} phone={shop.phone} />
      </section>

      <section>
        <h2 className="mb-2 font-bold">7日間の出勤表</h2>
        {board.casts.length === 0 ? (
          <p className="text-sm">在籍情報は準備中です。</p>
        ) : (
          <WeekBoard dates={board.dates} casts={board.casts} showOuenBadge={shop.showOuenBadge} castHref={(c) => `/girl/${c.castId}`} />
        )}
      </section>
    </article>
  );
}
