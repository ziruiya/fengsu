import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopCastCards, shopBySlug, shopDayTimetable } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { privateRobots } from "@/lib/site";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { Avatar, formatSizes, Loading, OuenBadge, ShopTabs } from "@/components/guest/ui";

type Props = PageProps<"/[lang]/shop/[slug]/available">;

// 某一格可约的女孩：筛选结果页，不收录（canonical 到出勤情報正本页）
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await shopBySlug((await params).slug, locale);
  if (!shop) return {};
  return {
    title: guestMessages[locale].available.title(shop.name),
    robots: privateRobots,
    alternates: { canonical: localizedPath(`/shop/${shop.slug}/schedule`, locale) },
  };
}

export default function AvailablePage(props: Props) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Available {...props} />
    </Suspense>
  );
}

async function Available({ params, searchParams }: Props) {
  const locale = await localeOf(params);
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const shop = await shopBySlug(slug, locale);
  if (!shop) notFound();
  const start = new Date(typeof sp.start === "string" ? sp.start : "");
  if (Number.isNaN(start.getTime())) notFound();
  const now = new Date();
  const date = businessDateOf(start, shop.dayCutoffHour);
  const [timetable, { cards }] = await Promise.all([shopDayTimetable(shop.id, date, now), getShopCastCards(shop, now, locale)]);
  const openIds = new Set(
    [...timetable.byCast].filter(([, cells]) => cells.some((c) => c.start.getTime() === start.getTime() && c.mark === "open")).map(([id]) => id),
  );
  const list = cards.filter((c) => openIds.has(c.castId));
  const startParam = encodeURIComponent(start.toISOString());
  const m = guestMessages[locale];
  const t = m.available;
  const href = (p: string) => localizedPath(p, locale);

  return (
    <article className="space-y-4">
      <ShopTabs slug={shop.slug} current="schedule" locale={locale} />
      <h1 className="text-lg font-bold">{t.heading(`${formatBusinessDateShort(date, locale)} ${displayHourLabel(start, date)}`)}</h1>
      {list.length === 0 ? (
        <p className="text-sm">
          {t.none}
          <Link href={href(`/shop/${shop.slug}/schedule?d=${date}`)} className="text-accent underline">
            {t.back}
          </Link>
        </p>
      ) : (
        <>
          <Link
            href={href(`/reserve?shop=${shop.slug}&cast=free&start=${startParam}`)}
            rel="nofollow"
            className="block rounded border-2 border-dashed border-accent p-3 text-center text-sm font-bold text-accent"
          >
            {t.free}
          </Link>
          <ul className="grid gap-2 sm:grid-cols-2">
            {list.map((c) => (
              <li key={c.castId} className="flex gap-3 rounded border p-3">
                <Avatar name={c.stageName} shopName={shop.name} />
                <div className="min-w-0 flex-1 space-y-1 text-sm">
                  <p className="font-bold">
                    <Link href={href(`/girl/${c.castId}`)} className="text-accent underline">
                      {c.stageName}
                    </Link>
                    <span className="ml-1 font-normal text-gray-600">({c.age})</span>
                    {shop.showOuenBadge && c.ouenHere && (
                      <span className="ml-1">
                        <OuenBadge locale={locale} />
                      </span>
                    )}
                  </p>
                  <p className="text-gray-600">{formatSizes(c.heightCm, c.extras)}</p>
                  {c.fromYen !== null && <p>{m.badge.fromPrice(commonMessages[locale].yen(c.fromYen))}</p>}
                  <Link
                    href={href(`/reserve?shop=${shop.slug}&cast=${c.castId}&start=${startParam}`)}
                    rel="nofollow"
                    className="mt-1 block w-full rounded bg-accent py-3 text-center font-bold text-white"
                  >
                    {t.choose}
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
