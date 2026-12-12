import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopWeekBoard } from "@/server/shops";
import { weekDates } from "@/server/guest/timetable";
import { shopBySlug, shopDayTimetable } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { publicMetadata } from "@/lib/site";
import { formatBusinessDateShort } from "@/lib/time/tokyo";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, DateTabs, Loading, ShopTabs } from "@/components/guest/ui";
import { ShopTimetable } from "@/components/guest/Timetable";
import { WeekBoard } from "@/components/WeekBoard";

type Props = PageProps<"/[lang]/shop/[slug]/schedule">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await shopBySlug((await params).slug, locale);
  if (!shop) return {};
  const m = guestMessages[locale];
  // ?d= 只是同一页的日期切换：canonical 指向无参数的正本页（14.1.8）
  return publicMetadata({
    title: m.shop.sectionTitle(m.nav.schedule, shop.name, shop.city, shop.genre),
    description: m.shop.scheduleDescription(shop.name, shop.city),
    path: `/shop/${shop.slug}/schedule`,
    locale,
  });
}

export default function SchedulePage({ params, searchParams }: Props) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <Schedule params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Schedule({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const locale = await localeOf(params);
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const shop = await shopBySlug(slug, locale);
  if (!shop) notFound();
  const now = new Date();
  const dates = weekDates(now, shop.dayCutoffHour);
  const date = typeof sp.d === "string" && dates.includes(sp.d) ? sp.d : dates[0];
  const [timetable, board] = await Promise.all([
    shopDayTimetable(shop.id, date, now),
    getShopWeekBoard({ id: shop.id, day_cutoff_hour: shop.dayCutoffHour }, dates[0], 7, { publicOnly: true, locale }),
  ]);
  const m = guestMessages[locale];

  return (
    <article className="space-y-6">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.shops, path: "/" },
          { name: shop.name, path: `/shop/${shop.slug}` },
          { name: m.nav.schedule, path: `/shop/${shop.slug}/schedule` },
        ]}
      />
      <ShopTabs slug={shop.slug} current="schedule" locale={locale} />
      <h1 className="text-lg font-bold">{m.shop.scheduleHeading}</h1>

      <section className="space-y-2">
        <h2 className="font-bold">{m.shop.dayAvailability(formatBusinessDateShort(date, locale))}</h2>
        <DateTabs dates={dates} current={date} hrefFor={(d) => `/shop/${shop.slug}/schedule?d=${d}`} locale={locale} />
        {!timetable.webOpenNow && <p className="rounded bg-gray-100 p-2 text-xs">{m.shop.webClosedNow}</p>}
        <ShopTimetable slug={shop.slug} date={date} slots={timetable.slots} phone={shop.phone} locale={locale} />
      </section>

      <section>
        <h2 className="mb-2 font-bold">{m.shop.weekBoard}</h2>
        {board.casts.length === 0 ? (
          <p className="text-sm">{m.shop.girlsEmpty}</p>
        ) : (
          <WeekBoard
            dates={board.dates}
            casts={board.casts}
            showOuenBadge={shop.showOuenBadge}
            castHref={(c) => localizedPath(`/girl/${c.castId}`, locale)}
            locale={locale}
          />
        )}
      </section>
    </article>
  );
}
