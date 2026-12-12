import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { getPublicCastProfile, type PublicCastShift } from "@/server/shops";
import { query } from "@/server/db";
import { getCastPriceTable, getShopPriceList } from "@/server/pricing/display";
import { getCastExtras } from "@/server/guest/pages";
import { getCastDaySegments, loadWorkingCastIds, weekDates, WORKING_LABEL } from "@/server/guest/timetable";
import { publicMetadata } from "@/lib/site";
import { addDays, displayHourLabel, formatBusinessDateShort, fromBusinessMinutes } from "@/lib/time/tokyo";
import { CastPriceTable } from "@/components/PriceTable";
import { Avatar, Breadcrumbs, DateTabs, formatSizes, yen } from "@/components/guest/ui";
import { CastTimetable } from "@/components/guest/Timetable";
import { getPublicCastPhotos } from "@/server/content/submissions";

/**
 * 女孩个人页：全连锁只有一个（计划书 §15.3）。出勤与时间表按「日期＋店铺」分段——
 * 同一天可能上午在 A 店、晚上在 B 店，不混成一张无店别的表。料金按勤務店分别显示（价格跟店走，特別指名料跟人走）。
 */
const profileOf = cache(async (castId: string) => {
  const today = weekDates(new Date(), 6)[0];
  return getPublicCastProfile(castId, fromBusinessMinutes(today, 0), fromBusinessMinutes(addDays(today, 7), 6 * 60));
});

const homeShopMeta = cache(async (shopId: string) => {
  const [r] = await query<{ city: string; genre: string }>(`SELECT city, genre FROM shops WHERE id = $1`, [shopId]);
  return r;
});

export async function generateMetadata({ params }: PageProps<"/girl/[castId]">): Promise<Metadata> {
  await connection();
  const cast = await profileOf((await params).castId);
  if (!cast) return {};
  const home = await homeShopMeta(cast.homeShop.id);
  return publicMetadata({
    title: `${cast.stageName}（${cast.age}）｜${cast.homeShop.name}（${home.city}・${home.genre}）`,
    description: `${cast.homeShop.name}の${cast.stageName}（${cast.age}歳）のプロフィール・出勤予定・空き時間。${cast.catchCopy ?? ""}`.trim(),
    path: `/girl/${cast.castId}`,
  });
}

export default function GirlPage(props: PageProps<"/girl/[castId]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <GirlContent {...props} />
    </Suspense>
  );
}

async function GirlContent({ params, searchParams }: PageProps<"/girl/[castId]">) {
  const [{ castId }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const cast = await profileOf(castId);
  if (!cast) notFound();
  const now = new Date();
  const days = weekDates(now, 6);
  const date = typeof sp.d === "string" && days.includes(sp.d) ? sp.d : days[0];

  const byDate = new Map<string, PublicCastShift[]>();
  for (const s of cast.shifts) byDate.set(s.businessDate, [...(byDate.get(s.businessDate) ?? []), s]);

  const shopIds = [...new Set([cast.homeShop.id, ...cast.shifts.map((s) => s.shopId)])];
  const shopNames = new Map([[cast.homeShop.id, cast.homeShop.name], ...cast.shifts.map((s) => [s.shopId, s.shopName] as const)]);
  const [extras, segments, todaySegments, working, tables, phones, photos] = await Promise.all([
    getCastExtras([cast.castId]).then((m) => m.get(cast.castId)),
    getCastDaySegments(cast.castId, date, now),
    date === days[0] ? null : getCastDaySegments(cast.castId, days[0], now),
    loadWorkingCastIds([cast.castId]),
    Promise.all(
      shopIds.map(async (id) => {
        const [table, list] = await Promise.all([getCastPriceTable(id, cast.castId, now), getShopPriceList(id, now)]);
        return { id, table, options: list?.options ?? [] };
      }),
    ),
    query<{ id: string; phone: string }>(`SELECT id, phone FROM shops WHERE id = ANY($1::uuid[])`, [shopIds]),
    getPublicCastPhotos(cast.castId),
  ]);
  const phoneMap = Object.fromEntries(phones.map((p) => [p.id, p.phone]));

  // 今日的徽章（全连锁）：工作中 > 次回 HH:MM～（店名）> 受付終了
  const todays = todaySegments ?? segments;
  const nextOpen = todays.flatMap((s) => s.cells.filter((c) => c.mark === "open").map((c) => ({ at: c.start, shop: s.shop.name })))[0];
  const badge = working.has(cast.castId)
    ? WORKING_LABEL
    : nextOpen
      ? `次回 ${displayHourLabel(nextOpen.at, days[0])}〜（${nextOpen.shop}）`
      : todays.length > 0
        ? "本日の受付終了"
        : null;

  return (
    <article className="space-y-6">
      <Breadcrumbs
        items={[
          { name: "店舗一覧", path: "/" },
          { name: cast.homeShop.name, path: `/shop/${cast.homeShop.slug}` },
          { name: cast.stageName, path: `/girl/${cast.castId}` },
        ]}
      />
      <header className="flex gap-4">
        {photos[0] ? (
          // 派生图已是多尺寸 webp，直接用 srcSet；不经 next/image，免得再生成一份下架时清不掉的缓存
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photos[0].src}
            srcSet={photos[0].srcSet}
            sizes="8rem"
            width={photos[0].width}
            height={photos[0].height}
            alt={photos[0].caption ?? `${cast.stageName}（${cast.homeShop.name}）`}
            className="h-40 w-32 shrink-0 rounded object-cover"
          />
        ) : (
          <Avatar name={cast.stageName} shopName={cast.homeShop.name} size="lg" />
        )}
        <div className="space-y-1">
          {badge && <span className="inline-block rounded bg-accent px-2 py-0.5 text-xs font-bold text-white">{badge}</span>}
          <h1 className="text-2xl font-bold">
            {cast.stageName}
            <span className="ml-2 text-base font-normal">({cast.age})</span>
          </h1>
          <p className="text-sm text-gray-600">{formatSizes(cast.heightCm, extras)}</p>
          {cast.catchCopy && <p className="text-sm">{cast.catchCopy}</p>}
          <p className="text-sm">
            所属：
            <Link href={`/shop/${cast.homeShop.slug}`} className="text-accent underline">
              {cast.homeShop.name}
            </Link>
          </p>
        </div>
      </header>
      {photos.length > 1 && (
        <section aria-label="写真">
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {photos.slice(1).map((p, i) => (
              <li key={p.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.src}
                  srcSet={p.srcSet}
                  sizes="(min-width: 640px) 33vw, 50vw"
                  width={p.width}
                  height={p.height}
                  alt={p.caption ?? `${cast.stageName}の写真 ${i + 2}`}
                  loading="lazy"
                  className="aspect-[3/4] w-full rounded object-cover"
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-2 font-bold">プロフィール</h2>
        <dl className="grid grid-cols-[7em_1fr] gap-y-1 text-sm">
          <dt className="text-gray-500">年齢</dt>
          <dd>{cast.age}歳</dd>
          <dt className="text-gray-500">身長</dt>
          <dd>{cast.heightCm ? `${cast.heightCm}cm` : "-"}</dd>
          <dt className="text-gray-500">スリーサイズ</dt>
          <dd>
            B{extras?.bustCm ?? "-"}
            {extras?.cup ? `(${extras.cup})` : ""}・W{extras?.waistCm ?? "-"}・H{extras?.hipCm ?? "-"}
          </dd>
        </dl>
      </section>

      <section className="space-y-2">
        <h2 className="font-bold">空き時間・ネット予約</h2>
        <DateTabs dates={days} current={date} hrefFor={(d) => `/girl/${cast.castId}?d=${d}`} />
        <p className="text-xs text-gray-500">{formatBusinessDateShort(date)}の出勤店舗ごとの空き状況です。○を押すと、日時・店舗が入った状態で予約に進みます。</p>
        <CastTimetable castId={cast.castId} date={date} segments={segments} phones={phoneMap} />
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
                        {s.isOuen && <span className="ml-1 rounded bg-sky-100 px-1 text-xs text-sky-800">応援</span>}
                      </span>
                    ))}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {extras?.shopComment && (
        <section>
          <h2 className="mb-2 font-bold">店長コメント</h2>
          <p className="text-sm whitespace-pre-line">{extras.shopComment}</p>
        </section>
      )}
      {extras?.appealComment && (
        <section>
          <h2 className="mb-2 font-bold">アピールコメント</h2>
          <p className="text-sm whitespace-pre-line">{extras.appealComment}</p>
        </section>
      )}

      <section className="space-y-4">
        <h2 className="font-bold">料金</h2>
        {tables.map(({ id, table, options }) => (
          <div key={id} className="space-y-2">
            <h3 className="text-sm font-bold">{shopNames.get(id)}で出勤の場合</h3>
            {table ? <CastPriceTable table={table} caption={`${shopNames.get(id)}で出勤の場合の料金`} /> : <p className="text-sm">料金は準備中です。</p>}
            {options.length > 0 && (
              <ul className="grid grid-cols-2 gap-x-4 text-xs">
                {options.map((o) => (
                  <li key={o.name} className="flex justify-between border-b py-1">
                    <span>{o.name}</span>
                    <span>{o.amountYen === 0 ? "無料" : yen(o.amountYen)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </section>
    </article>
  );
}
