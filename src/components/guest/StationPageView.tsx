import Link from "next/link";
import type { StationPage } from "@/server/guest/station";
import { formatGuestBusinessHours } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs, JsonLd } from "./ui";
import { itemListJsonLd } from "@/lib/site";
import { LandingLinks } from "./LandingLinks";
import { homeNavLabel } from "@/server/site-shop";

export function StationPageView({ page, locale }: { page: StationPage; locale: Locale }) {
  const m = guestMessages[locale];
  const t = m.station;
  const l = m.shopList;
  const href = (p: string) => localizedPath(p, locale);
  const base = `/station/${page.slug}`;
  const heading = page.genre ? t.genreHeading(page.name, page.genre) : t.heading(page.name);
  return (
    <article className="space-y-6">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: homeNavLabel(m.nav), path: "/" },
          { name: t.around(page.name), path: base },
          ...(page.genreSlug ? [{ name: heading, path: `${base}/${page.genreSlug}` }] : []),
        ]}
      />
      <JsonLd
        data={itemListJsonLd(heading, page.shops.map((s) => ({ name: s.name, path: "/" })), locale)}
      />
      <h1 className="pt-1 text-2xl font-bold">{heading}</h1>
      <p className="text-sm text-muted">{t.intro(`${page.prefecture}${page.city}`, page.name, page.shops.length)}</p>
      <ul className="grid gap-3">
        {page.shops.map((s) => (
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
              <dt>{t.access}</dt>
              <dd>{s.walkMinutes !== null ? t.walk(page.name, s.walkMinutes) : t.dispatchable(page.name)}</dd>
              <dt>{l.genre}</dt>
              <dd>{s.genre}</dd>
              <dt>{l.hours}</dt>
              <dd>{formatGuestBusinessHours(s.openMinute, s.closeMinute)}</dd>
              <dt>{l.todayCount}</dt>
              <dd>{l.persons(s.todayCastCount)}</dd>
            </dl>
            <p className="flex flex-wrap gap-2 px-4 pt-3 pb-4 text-sm">
              <Link href={href(`/girls`)} className="rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {l.links.girls}
              </Link>
              <Link href={href(`/schedule`)} className="rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {l.links.schedule}
              </Link>
              <Link href={href(`/price`)} className="rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {l.links.price}
              </Link>
              <Link href={href(`/coupons`)} className="rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {m.shop.related.coupons(s.name)}
              </Link>
              <Link href={href(`/info`)} className="rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
                {m.shop.related.info(s.name)}
              </Link>
            </p>
          </li>
        ))}
      </ul>
      <LandingLinks title={t.byGenre} links={page.genreLinks} locale={locale} />
      <LandingLinks title={t.nearby} links={page.nearby} locale={locale} />
    </article>
  );
}
