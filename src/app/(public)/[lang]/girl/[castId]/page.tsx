import { DiaryList } from "@/components/guest/DiaryList";
import { DIARY_PAGE_SIZE, diaryPageIndex, listDiaries } from "@/server/content/diaries";
import { PublicReviews } from "@/components/guest/PublicReviews";
import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { getPublicCastProfile, type PublicCastShift } from "@/server/shops";
import { getPool, query } from "@/server/db";
import { toCastPriceTable } from "@/server/pricing/display";
import { loadEffectivePriceBook } from "@/server/pricing/repo";
import { getPublicCastPlayItems } from "@/server/guest/play-items";
import { playItemMessages } from "@/i18n/messages/play-items";
import { l10n } from "@/i18n/content";
import { getCastExtras } from "@/server/guest/pages";
import { getCastDaySegments, loadWorkingCastIds, weekDates } from "@/server/guest/timetable";
import { localeOf } from "@/server/guest/locale";
import { absoluteUrl, publicMetadata } from "@/lib/site";
import { castJsonLd } from "@/server/guest/seo";
import { addDays, displayHourLabel, formatBusinessDateShort, fromBusinessMinutes } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { CastPriceTable } from "@/components/PriceTable";
import { Avatar, Breadcrumbs, CastActionBar, DateTabs, formatSizes, JsonLd, Loading, OuenBadge, RelatedLinks } from "@/components/guest/ui";
import { CastTimetable } from "@/components/guest/Timetable";
import { CastGallery } from "@/components/guest/girl/CastGallery";
import { getCurrentMember } from "@/lib/auth/member-session";
import { memberMessages } from "@/i18n/messages/member";
import { favoriteAction } from "../../member/actions";
import { videoMessages } from "@/i18n/messages/video";
import { getPublicCastPhotos, getPublicCastVideos } from "@/server/content/submissions";
import { homeNavLabel } from "@/server/site-shop";

type Props = PageProps<"/[lang]/girl/[castId]">;

/**
 * 女孩个人页：全连锁只有一个（计划书 §15.3）。出勤与时间表按「日期＋店铺」分段——
 * 同一天可能上午在 A 店、晚上在 B 店，不混成一张无店别的表。料金按勤務店分别显示（价格跟店走，特別指名料跟人走）。
 */
const profileOf = cache(async (castId: string, locale: Locale) => {
  const today = weekDates(new Date(), 6)[0];
  return getPublicCastProfile(castId, fromBusinessMinutes(today, 0), fromBusinessMinutes(addDays(today, 7), 6 * 60), locale);
});

const homeShopMeta = cache(async (shopId: string, locale: Locale) => {
  const [r] = await query<{ city: string; genre: string }>(
    `SELECT fs_l10n(city, city_zh, $2) AS city, fs_l10n(genre, genre_zh, $2) AS genre FROM shops WHERE id = $1`,
    [shopId, locale],
  );
  return r;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  await connection();
  const cast = await profileOf((await params).castId, locale);
  if (!cast) return {};
  const home = await homeShopMeta(cast.homeShop.id, locale);
  const t = guestMessages[locale].cast;
  return publicMetadata({
    title: t.title(cast.stageName, cast.age, cast.homeShop.name, home.city, home.genre),
    description: t.description(cast.homeShop.name, cast.stageName, cast.age, cast.catchCopy ?? ""),
    path: `/girl/${cast.castId}`,
    locale,
  });
}

export default function GirlPage(props: Props) {
  // 只有 [lang] 之外还有动态段：params 留到 Suspense 里再读，页面壳才能预渲染
  return (
    <Suspense fallback={<Loading />}>
      <GirlContent {...props} />
    </Suspense>
  );
}

async function GirlContent({ params, searchParams }: Props) {
  const locale = await localeOf(params);
  const [{ castId }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const cast = await profileOf(castId, locale);
  if (!cast) notFound();
  const now = new Date();
  const days = weekDates(now, 6);
  const date = typeof sp.d === "string" && days.includes(sp.d) ? sp.d : days[0];
  const m = guestMessages[locale];
  const t = m.cast;
  const yen = commonMessages[locale].yen;
  const href = (p: string) => localizedPath(p, locale);

  const byDate = new Map<string, PublicCastShift[]>();
  for (const s of cast.shifts) byDate.set(s.businessDate, [...(byDate.get(s.businessDate) ?? []), s]);

  const shopIds = [...new Set([cast.homeShop.id, ...cast.shifts.map((s) => s.shopId)])];
  const shopNames = new Map([[cast.homeShop.id, cast.homeShop.name], ...cast.shifts.map((s) => [s.shopId, s.shopName] as const)]);
  const [extras, segments, todaySegments, working, tables, phones, photos, videos, playItems] = await Promise.all([
    getCastExtras([cast.castId], locale).then((x) => x.get(cast.castId)),
    getCastDaySegments(cast.castId, date, now, locale),
    date === days[0] ? null : getCastDaySegments(cast.castId, days[0], now, locale),
    loadWorkingCastIds([cast.castId]),
    Promise.all(
      shopIds.map(async (id) => {
        const book = await loadEffectivePriceBook(getPool(), id, now, cast.castId);
        return {
          id,
          table: book && toCastPriceTable(book, cast.castId, locale),
          options: book?.options.filter((o) => !o.playItemId) ?? [],
        };
      }),
    ),
    query<{ id: string; phone: string }>(`SELECT id, phone FROM shops WHERE id = ANY($1::uuid[])`, [shopIds]),
    getPublicCastPhotos(cast.castId),
    getPublicCastVideos(cast.castId),
    getPublicCastPlayItems(cast.castId, cast.homeShop.id, now),
  ]);
  const member = await getCurrentMember();
  const saved = member && (await query(
    "SELECT 1 FROM member_favorites WHERE member_id = $1 AND cast_id = $2", [member.id, cast.castId],
  )).length > 0;
  const favorites = memberMessages[locale];
  const diaryPage = diaryPageIndex(sp.diaryPage);
  const diaries = await listDiaries([cast.castId], member?.id, DIARY_PAGE_SIZE + 1, diaryPage * DIARY_PAGE_SIZE);
  const diaryPageHref = (index: number) => {
    const params = new URLSearchParams();
    if (typeof sp.d === "string") params.set("d", sp.d);
    params.set("diaryPage", String(index + 1));
    return `${localizedPath(`/girl/${cast.castId}`, locale)}?${params}#diaries`;
  };
  const phoneMap = Object.fromEntries(phones.map((p) => [p.id, p.phone]));
  const homePhone = phoneMap[cast.homeShop.id];

  // 今日的徽章（全连锁）：工作中 > 次回 HH:MM～（店名）> 受付終了
  const todays = todaySegments ?? segments;
  const nextOpen = todays.flatMap((s) => s.cells.filter((c) => c.mark === "open").map((c) => ({ at: c.start, shop: s.shop.name })))[0];
  const badge = working.has(cast.castId)
    ? m.badge.working
    : nextOpen
      ? t.nextAt(displayHourLabel(nextOpen.at, days[0]), nextOpen.shop)
      : todays.length > 0
        ? t.closedToday
        : null;

  return (
    <article className="space-y-8 pb-24 sm:pb-0">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: homeNavLabel(m.nav), path: "/" },
          { name: m.nav.girls, path: "/girls" },
          { name: cast.stageName, path: `/girl/${cast.castId}` },
        ]}
      />
      <JsonLd data={castJsonLd(cast, photos[0] ? absoluteUrl(photos[0].src) : null, locale)} />
      <header className="flex gap-4 pt-1">
        {photos[0] ? (
          // 派生图已是多尺寸 webp，直接用 srcSet；不经 next/image，免得再生成一份下架时清不掉的缓存
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photos[0].src}
            srcSet={photos[0].srcSet}
            sizes="8rem"
            width={photos[0].width}
            height={photos[0].height}
            loading="eager"
            fetchPriority="high"
            alt={photos[0].caption ?? `${cast.stageName}（${cast.homeShop.name}）`}
            className="h-44 w-[8.25rem] shrink-0 rounded-lg object-cover"
          />
        ) : (
          <Avatar name={cast.stageName} shopName={cast.homeShop.name} size="lg" />
        )}
        <div className="min-w-0 space-y-1.5">
          {badge && (
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${badge === t.closedToday ? "bg-[#ece6ea] text-muted" : working.has(cast.castId) ? "bg-ink text-white" : "bg-accent text-white"}`}
            >
              {badge}
            </span>
          )}
          <h1 className="font-display text-[34px] leading-[42px] font-bold">
            {cast.stageName}
            <span className="ml-2 font-sans text-base font-normal text-muted">({cast.age})</span>
          </h1>
          <p className="text-sm text-muted tabular-nums">{formatSizes(cast.heightCm, extras)}</p>
          {member ? (
            <form action={favoriteAction.bind(null, locale, cast.castId, !saved, false)}>
              <button className="g-btn g-btn-ghost text-xs">{saved ? favorites.unsave : favorites.save}</button>
            </form>
          ) : (
            <Link className="g-btn g-btn-ghost text-xs" href={`${href("/member/login")}?girl=${cast.castId}`}>
              {favorites.loginToSave}
            </Link>
          )}
          {cast.catchCopy && <p className="font-display text-sm leading-relaxed">{cast.catchCopy}</p>}
          <p className="text-xs text-muted">
            {t.home}
            <Link href={href("/")} className="g-link">
              {cast.homeShop.name}
            </Link>
          </p>
        </div>
      </header>
      {photos.length > 1 && (
        <section aria-label={t.photos}>
          <CastGallery photos={photos.slice(1)} altPrefix={cast.stageName} locale={locale} photoIndexOffset={2} />
        </section>
      )}

      <section>
        <h2 className="g-h2">{t.profile}</h2>
        <dl className="g-dl tabular-nums">
          <dt>{t.age}</dt>
          <dd>{t.ageValue(cast.age)}</dd>
          <dt>{t.height}</dt>
          <dd>{cast.heightCm ? `${cast.heightCm}cm` : "-"}</dd>
          <dt>{t.sizes}</dt>
          <dd>
            B{extras?.bustCm ?? "-"}
            {extras?.cup ? `(${extras.cup})` : ""}・W{extras?.waistCm ?? "-"}・H{extras?.hipCm ?? "-"}
          </dd>
        </dl>
      </section>

      <section className="space-y-3">
        <h2 className="g-h2 mb-0">{t.availability}</h2>
        <DateTabs dates={days} current={date} hrefFor={(d) => `/girl/${cast.castId}?d=${d}`} locale={locale} />
        <p className="g-note">{t.availabilityNote(formatBusinessDateShort(date, locale))}</p>
        <CastTimetable castId={cast.castId} date={date} segments={segments} phones={phoneMap} locale={locale} />
      </section>

      <section>
        <h2 className="g-h2">{t.schedule}</h2>
        <ul className="g-card divide-y text-sm">
          {days.map((d) => {
            const list = byDate.get(d) ?? [];
            return (
              <li key={d} className="flex gap-3 px-3 py-2.5 tabular-nums">
                <span className="w-16 shrink-0 text-muted">{formatBusinessDateShort(d, locale)}</span>
                {list.length === 0 ? (
                  <span className="text-muted">-</span>
                ) : (
                  <span className="space-y-1">
                    {list.map((s, i) => (
                      <span key={i} className="block" data-shop={s.shopSlug}>
                        {displayHourLabel(s.from, d)}〜{displayHourLabel(s.to, d)}{" "}
                        <Link href={href("/")} className="g-link">
                          {s.shopName}
                        </Link>
                        {s.isOuen && (
                          <span className="ml-1">
                            <OuenBadge locale={locale} />
                          </span>
                        )}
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
          <h2 className="g-h2">{t.shopComment}</h2>
          <p className="g-card p-4 text-sm leading-relaxed whitespace-pre-line">{extras.shopComment}</p>
        </section>
      )}
      {extras?.appealComment && (
        <section>
          <h2 className="g-h2">{t.appeal}</h2>
          <p className="g-card p-4 text-sm leading-relaxed whitespace-pre-line">{extras.appealComment}</p>
        </section>
      )}

      <DiaryList
        locale={locale}
        entries={diaries.slice(0, DIARY_PAGE_SIZE)}
        pagination={{
          previous: diaryPage > 0 ? diaryPageHref(diaryPage - 1) : undefined,
          next: diaries.length > DIARY_PAGE_SIZE ? diaryPageHref(diaryPage + 1) : undefined,
        }}
      />

      <section className="space-y-5">
        <h2 className="g-h2 mb-0">{t.price}</h2>
        {tables.map(({ id, table, options }) => (
          <div key={id} className="space-y-2">
            <h3 className="text-sm font-bold text-muted">{t.priceAt(shopNames.get(id) ?? "")}</h3>
            {table ? (
              <CastPriceTable table={table} caption={t.priceAt(shopNames.get(id) ?? "")} locale={locale} />
            ) : (
              <p className="g-info">{m.shop.pricePreparing}</p>
            )}
            {options.length > 0 && (
              <ul className="grid grid-cols-1 gap-x-6 text-xs sm:grid-cols-2">
                {options.map((o) => (
                  <li key={o.optionId} className="flex justify-between gap-2 border-b py-2 tabular-nums">
                    <span>{l10n(o.name, o.nameZh, locale)}</span>
                    <span>{o.amountYen === 0 ? m.price.free : yen(o.amountYen)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </section>

      {playItems.length > 0 && (
        <section aria-labelledby="cast-play-items">
          <h2 id="cast-play-items" className="g-h2">{playItemMessages[locale].title}</h2>
          <ul className="grid grid-cols-1 gap-x-6 text-xs sm:grid-cols-2">
            {playItems.map((item) => (
              <li key={item.id} className="flex justify-between gap-2 border-b py-2 tabular-nums">
                <span>{l10n(item.name, item.name_zh, locale)}</span>
                {item.price_yen !== null && <span>{item.price_yen === 0 ? m.price.free : yen(item.price_yen)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {videos.length > 0 && (
        <section aria-labelledby="cast-videos">
          <h2 id="cast-videos" className="g-h2">{videoMessages[locale].title}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {videos.map((video, index) => (
              <li key={video.id}>
                <video src={video.src} controls playsInline preload="none"
                  aria-label={`${videoMessages[locale].title} ${index + 1}`} className="aspect-video w-full rounded-lg bg-black" />
              </li>
            ))}
          </ul>
        </section>
      )}

      <PublicReviews locale={locale} scope={{ castId: cast.castId }} path={href(`/girl/${cast.castId}`)} page={sp.reviews} date={date} />
      <RelatedLinks
        locale={locale}
        links={[
          { path: "/girls", label: m.shop.related.girls(cast.homeShop.name) },
          { path: "/schedule", label: m.shop.related.girlSchedule(cast.stageName) },
          { path: "/price", label: m.shop.related.girlPrice(cast.stageName, cast.homeShop.name) },
          { path: "/coupons", label: m.shop.related.coupons(cast.homeShop.name) },
          { path: "/info", label: m.shop.related.info(cast.homeShop.name) },
        ]}
      />
      {homePhone && (
        <CastActionBar phone={homePhone} reserveHref={href("/schedule")} locale={locale} />
      )}
    </article>
  );
}
