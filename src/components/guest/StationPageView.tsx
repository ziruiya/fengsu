import Link from "next/link";
import type { StationPage } from "@/server/guest/station";
import { formatBusinessHours } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { Breadcrumbs } from "./ui";
import { LandingLinks } from "./LandingLinks";

export function StationPageView({ page, locale }: { page: StationPage; locale: Locale }) {
  const m = guestMessages[locale];
  const t = m.station;
  const l = m.shopList;
  const href = (p: string) => localizedPath(p, locale);
  const base = `/station/${page.slug}`;
  const heading = page.genre ? t.genreHeading(page.name, page.genre) : t.heading(page.name);
  return (
    <article className="space-y-4">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.shops, path: "/" },
          { name: t.around(page.name), path: base },
          ...(page.genreSlug ? [{ name: heading, path: `${base}/${page.genreSlug}` }] : []),
        ]}
      />
      <h1 className="text-xl font-bold">{heading}</h1>
      <p className="text-sm text-gray-700">{t.intro(`${page.prefecture}${page.city}`, page.name, page.shops.length)}</p>
      <ul className="grid gap-3">
        {page.shops.map((s) => (
          <li key={s.id} className="rounded border p-4">
            <Link href={href(`/shop/${s.slug}`)} className="text-lg font-bold text-accent underline">
              {s.name}
            </Link>
            <dl className="mt-2 grid grid-cols-[6em_1fr] gap-y-1 text-sm">
              <dt className="text-gray-600">{t.access}</dt>
              <dd>{s.walkMinutes !== null ? t.walk(page.name, s.walkMinutes) : t.dispatchable(page.name)}</dd>
              <dt className="text-gray-600">{l.genre}</dt>
              <dd>{s.genre}</dd>
              <dt className="text-gray-600">{l.hours}</dt>
              <dd>{formatBusinessHours(s.openMinute, s.closeMinute)}</dd>
              <dt className="text-gray-600">{l.todayCount}</dt>
              <dd>{l.persons(s.todayCastCount)}</dd>
            </dl>
            <p className="mt-2 flex gap-4 text-sm">
              <Link href={href(`/shop/${s.slug}/girls`)} className="py-1 text-accent underline">
                {l.links.girls}
              </Link>
              <Link href={href(`/shop/${s.slug}/schedule`)} className="py-1 text-accent underline">
                {l.links.schedule}
              </Link>
              <Link href={href(`/shop/${s.slug}/price`)} className="py-1 text-accent underline">
                {l.links.price}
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
