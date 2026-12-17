import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopWeekBoard } from "@/server/shops";
import { loadBookingSettings, weekDates } from "@/server/guest/timetable";
import { shopDayTimetable, siteShop } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { publicMetadata } from "@/lib/site";
import { addDays, formatBusinessDateShort } from "@/lib/time/tokyo";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, DateTabs, Loading, PhoneCtaBar, RelatedLinks, ShopTabs } from "@/components/guest/ui";
import { ShopChrome } from "@/components/guest/shop/ShopChrome";
import { ShopTimetable } from "@/components/guest/Timetable";
import { getCastPrimaryPhotos } from "@/server/content/submissions";
import { WeekBoard } from "@/components/WeekBoard";

type Props = PageProps<"/[lang]/schedule">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  if (!shop) return {};
  const m = guestMessages[locale];
  // ?d= 只是同一页的日期切换：canonical 指向无参数的正本页（14.1.8）
  return publicMetadata({
    title: m.shop.scheduleSeoTitle(shop.name, shop.city, shop.genre),
    description: m.shop.overrides[shop.slug as keyof typeof m.shop.overrides]?.scheduleSeoDescription(shop.name, shop.city) ?? m.shop.scheduleSeoDescription(shop.name, shop.city),
    path: "/schedule",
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
  const sp = await searchParams;
  await connection();
  const shop = await siteShop(locale);
  if (!shop) notFound();
  const now = new Date();
  const settings = await loadBookingSettings(shop.id);
  const [today] = weekDates(now, shop.dayCutoffHour);
  const last = addDays(today, settings.advanceBookingDays - 1);
  const date = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) &&
    sp.d >= today && sp.d <= last && Number.isFinite(Date.parse(sp.d)) &&
    new Date(sp.d).toISOString().slice(0, 10) === sp.d ? sp.d : today;
  const days = Math.min(7, settings.advanceBookingDays);
  const first = addDays(date, -((Date.parse(date) - Date.parse(today)) / 86_400_000 % 7));
  const dates = Array.from({ length: days }, (_, i) => addDays(first, i)).filter((d) => d <= last);
  const [timetable, board] = await Promise.all([
    shopDayTimetable(shop.id, date, now),
    getShopWeekBoard({ id: shop.id, day_cutoff_hour: shop.dayCutoffHour }, dates[0], dates.length, { publicOnly: true, locale }),
  ]);
  const boardPhotos = await getCastPrimaryPhotos(board.casts.map((c) => c.castId));
  const m = guestMessages[locale];

  return (
    <article className="space-y-6">
      <ShopChrome locale={locale} />
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.top, path: "/" },
          { name: m.nav.schedule, path: "/schedule" },
        ]}
      />
      <ShopTabs current="schedule" locale={locale} />
      <h1 className="text-xl font-bold">{m.shop.scheduleHeading}</h1>
      <PhoneCtaBar phone={shop.phone} locale={locale} />

      <div className="space-y-3">
        <form className="flex flex-wrap items-center gap-2">
          <input aria-label={locale === "ja" ? "予約日" : "预约日期"} type="date" name="d"
            min={today} max={last} defaultValue={date} required />
          <button className="g-btn g-btn-primary">{locale === "ja" ? "日付を表示" : "查看日期"}</button>
        </form>
        <DateTabs dates={dates} current={date} hrefFor={(d) => `/schedule?d=${d}`} locale={locale} />
      </div>

      <section>
        <h2 className="g-h2">{m.shop.weekBoard}</h2>
        {board.casts.length === 0 ? (
          <p className="g-info">{m.shop.girlsEmpty}</p>
        ) : (
          <WeekBoard
            guest
            dates={board.dates}
            casts={board.casts}
            castHref={(c) => localizedPath(`/girl/${c.castId}`, locale)}
            locale={locale}
            photos={boardPhotos}
          />
        )}
      </section>

      <section className="space-y-3">
        <h2 className="g-h2 mb-0">{m.shop.dayAvailability(formatBusinessDateShort(date, locale))}</h2>
        {!timetable.webOpenNow && <p className="g-info">{m.shop.webClosedNow}</p>}
        <ShopTimetable date={date} slots={timetable.slots} phone={shop.phone} locale={locale} />
      </section>
      <PhoneCtaBar phone={shop.phone} locale={locale} />
      <RelatedLinks
        locale={locale}
        links={[
          { path: "/girls", label: m.shop.related.girls(shop.name) },
          { path: "/price", label: m.shop.related.price(shop.name) },
          { path: "/coupons", label: m.shop.related.coupons(shop.name) },
          { path: "/info", label: m.shop.related.info(shop.name) },
        ]}
      />
    </article>
  );
}
