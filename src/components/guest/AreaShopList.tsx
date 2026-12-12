import Link from "next/link";
import type { PublicShopListItem } from "@/server/shops";
import { formatBusinessHours } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";

export function AreaShopList({ shops, locale }: { shops: PublicShopListItem[]; locale: Locale }) {
  const t = guestMessages[locale].shopList;
  const href = (p: string) => localizedPath(p, locale);
  return (
    <ul className="grid gap-3">
      {shops.map((s) => (
        <li key={s.id} className="rounded border p-4">
          <Link href={href(`/shop/${s.slug}`)} className="text-lg font-bold text-accent underline">
            {s.name}
          </Link>
          <dl className="mt-2 grid grid-cols-[6em_1fr] gap-y-1 text-sm">
            <dt className="text-gray-600">{t.genre}</dt>
            <dd>{s.genre}</dd>
            <dt className="text-gray-600">{t.area}</dt>
            <dd>
              {s.prefecture}
              {s.city}（{s.areaLabel}）
            </dd>
            <dt className="text-gray-600">{t.hours}</dt>
            <dd>{formatBusinessHours(s.openMinute, s.closeMinute)}</dd>
            <dt className="text-gray-600">{t.todayCount}</dt>
            <dd>{t.persons(s.todayCastCount)}</dd>
            <dt className="text-gray-600">{t.phone}</dt>
            <dd>{s.phone}</dd>
          </dl>
          <p className="mt-2 flex gap-4 text-sm">
            <Link href={href(`/shop/${s.slug}/girls`)} className="py-1 text-accent underline">
              {t.links.girls}
            </Link>
            <Link href={href(`/shop/${s.slug}/schedule`)} className="py-1 text-accent underline">
              {t.links.schedule}
            </Link>
            <Link href={href(`/shop/${s.slug}/price`)} className="py-1 text-accent underline">
              {t.links.price}
            </Link>
          </p>
        </li>
      ))}
    </ul>
  );
}
