import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getShopCastCards, shopDayTimetable, siteShop } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { privateRobots } from "@/lib/site";
import { businessDateOf, formatBusinessDateShort, formatGuestDisplayHourLabel } from "@/lib/time/tokyo";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { Avatar, Breadcrumbs, formatSizes, Loading, ShopTabs } from "@/components/guest/ui";
import { ShopChrome } from "@/components/guest/shop/ShopChrome";
import { PHONE_ONLY_MODE } from "@/lib/features";
import { telHref } from "@/components/guest/ui";

type Props = PageProps<"/[lang]/available">;

// 某一格可约的女孩：筛选结果页，不收录（canonical 到出勤情報正本页）
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  if (!shop) return {};
  return {
    title: guestMessages[locale].available.title(shop.name),
    robots: privateRobots,
    alternates: { canonical: localizedPath("/schedule", locale) },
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
  const sp = await searchParams;
  await connection();
  const shop = await siteShop(locale);
  if (!shop) notFound();
  const start = new Date(typeof sp.start === "string" ? sp.start : "");
  if (Number.isNaN(start.getTime())) notFound();
  const now = new Date();
  const date = businessDateOf(start, shop.dayCutoffHour);
  const [timetable, { cards }] = await Promise.all([shopDayTimetable(shop.id, date, now), getShopCastCards(shop, now, locale, date)]);
  const openIds = new Set(
    [...timetable.byCast].filter(([, cells]) => cells.some((c) => c.start.getTime() === start.getTime() && c.mark === "open")).map(([id]) => id),
  );
  const list = cards.filter((c) => openIds.has(c.castId));
  const startParam = encodeURIComponent(start.toISOString());
  const m = guestMessages[locale];
  const t = m.available;
  const href = (p: string) => localizedPath(p, locale);

  return (
    <article className="space-y-5">
      <ShopChrome locale={locale} />
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.top, path: "/" },
          { name: m.nav.schedule, path: "/schedule" },
          { name: t.heading(`${formatBusinessDateShort(date, locale)} ${formatGuestDisplayHourLabel(start, date)}`), path: "/available" },
        ]}
      />
      <ShopTabs current="schedule" locale={locale} />
      <h1 className="text-xl font-bold tabular-nums">{t.heading(`${formatBusinessDateShort(date, locale)} ${formatGuestDisplayHourLabel(start, date)}`)}</h1>
      {list.length === 0 ? (
        <div className="g-info space-y-2">
          <p>{t.none}</p>
          <Link href={href(`/schedule?d=${date}`)} className="g-link">
            {t.back}
          </Link>
        </div>
      ) : (
        <>
          <ul className="space-y-3">
            {list.map((c) => (
              <li key={c.castId} className="g-card flex gap-3 p-3">
                <Avatar name={c.stageName} shopName={shop.name} size="sm" />
                <div className="min-w-0 flex-1 space-y-0.5 text-sm leading-snug">
                  <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    <Link href={href(`/girl/${c.castId}`)} className="font-display text-base font-bold hover:underline">
                      {c.stageName}
                    </Link>
                    <span className="text-xs text-muted">({c.age})</span>
                  </p>
                  <p className="text-xs text-muted tabular-nums">{formatSizes(c.heightCm, c.extras)}</p>
                  {c.fromYen !== null && (
                    <p className="text-xs font-bold text-accent tabular-nums">{m.badge.fromPrice(commonMessages[locale].yen(c.fromYen))}</p>
                  )}
                  {PHONE_ONLY_MODE ? (
                    <a href={telHref(shop.phone)} className="g-btn g-btn-primary mt-2 w-full">
                      電話で空きを確認する
                    </a>
                  ) : (
                    <Link
                      href={href(`/reserve?shop=${shop.slug}&cast=${c.castId}&start=${startParam}`)}
                      rel="nofollow"
                      className="g-btn g-btn-primary mt-2 w-full"
                    >
                      {t.choose}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {PHONE_ONLY_MODE ? (
            <a
              href={telHref(shop.phone)}
              className="g-btn w-full border border-dashed border-accent/60 bg-surface text-accent"
            >
              フリー（女の子おまかせ）はお電話で
            </a>
          ) : (
            <Link
              href={href(`/reserve?shop=${shop.slug}&cast=free&start=${startParam}`)}
              rel="nofollow"
              className="g-btn w-full border border-dashed border-accent/60 bg-surface text-accent"
            >
              {t.free}
            </Link>
          )}
        </>
      )}
    </article>
  );
}
