import Link from "next/link";
import type { PublicShopListItem } from "@/server/shops";
import { formatGuestBusinessHours } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { telHref } from "@/components/guest/ui";

export function AreaShopList({
  shops,
  locale,
  standbyCounts,
}: {
  shops: (PublicShopListItem & { minCourseYen?: number | null; areaFeeYen?: number | null })[];
  locale: Locale;
  standbyCounts?: Map<string, number>;
}) {
  const t = guestMessages[locale].shopList;
  const href = (p: string) => localizedPath(p, locale);
  return (
    <ul className="grid gap-3">
      {shops.map((s) => {
        const standby = standbyCounts?.get(s.id) ?? 0;
        return (
          <li key={s.id} className="g-card overflow-hidden">
            <Link
              href={href(`/`)}
              className="flex items-center justify-between gap-3 bg-ink px-4 py-3 font-display text-lg font-bold tracking-wider text-white"
            >
              {s.name}
              <span aria-hidden="true" className="text-gold">
                ›
              </span>
            </Link>
            <dl className="g-dl px-4 tabular-nums">
              <dt>{t.genre}</dt>
              <dd>{s.genre}</dd>
              <dt>{t.area}</dt>
              <dd>
                {s.prefecture}
                {s.city}（{s.areaLabel}）
              </dd>
              <dt>{t.hours}</dt>
              <dd>{formatGuestBusinessHours(s.openMinute, s.closeMinute)}</dd>
              <dt>{t.todayCount}</dt>
              <dd>
                <span className="text-base font-bold text-accent">{t.persons(s.todayCastCount)}</span>
                {standby > 0 && <span className="block text-sm font-bold text-accent">{t.standby(standby)}</span>}
              </dd>
              {s.minCourseYen != null && (
                <>
                  <dt>{t.priceFrom}</dt>
                  <dd>{'¥' + s.minCourseYen.toLocaleString('ja-JP') + '〜'}</dd>
                </>
              )}
              {s.areaFeeYen != null && (
                <>
                  <dt>{t.areaFee(s.city)}</dt>
                  <dd>{s.areaFeeYen === 0 ? guestMessages[locale].price.free : '¥' + s.areaFeeYen.toLocaleString('ja-JP')}</dd>
                </>
              )}
              <dt>{t.phone}</dt>
              <dd>
                <a href={telHref(s.phone)} className="g-link">
                  {s.phone}
                </a>
              </dd>
            </dl>
            <p className="flex flex-wrap gap-2 px-4 pt-3 pb-4 text-sm">
              <Link href={href(`/girls`)} className="inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {t.links.girls}
              </Link>
              <Link href={href(`/schedule`)} className="inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {t.links.schedule}
              </Link>
              <Link href={href(`/price`)} className="inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {t.links.price}
              </Link>
              <Link href={href(`/coupons`)} className="inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {guestMessages[locale].shop.related.coupons(s.name)}
              </Link>
              <Link href={href(`/info`)} className="inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {guestMessages[locale].shop.related.info(s.name)}
              </Link>
            </p>
          </li>
        );
      })}
    </ul>
  );
}
