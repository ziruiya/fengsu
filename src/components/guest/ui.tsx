import Link from "next/link";
import { absoluteUrl, jsonLdString } from "@/lib/site";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import type { CastBadge } from "@/server/guest/timetable";
import type { CastExtras, ShopCastCard } from "@/server/guest/pages";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";

/** プロフィールの T・B(cup)・W・H。未公開项以「-」占位（CH 实证口径；数字与字母不随语言变化） */
export function formatSizes(heightCm: number | null, x: CastExtras | undefined): string {
  const v = (n: number | null | undefined) => (n == null ? "-" : String(n));
  const bust = `${v(x?.bustCm)}${x?.cup ? `(${x.cup})` : ""}`;
  return `T${v(heightCm)}・${bust}・${v(x?.waistCm)}・${v(x?.hipCm)}`;
}

export function badgeText(b: CastBadge, cutoffHour: number, locale: Locale): string {
  const t = guestMessages[locale].badge;
  switch (b.kind) {
    case "working":
      return t.working;
    case "next":
      return t.next(displayHourLabel(b.at, businessDateOf(b.at, cutoffHour)));
    case "tel":
      return t.tel;
    case "closed":
      return t.closed;
    case "off":
      return b.nextDate ? t.nextDay(formatBusinessDateShort(b.nextDate, locale)) : t.noPlan;
  }
}

const BADGE_STYLE: Record<CastBadge["kind"], string> = {
  next: "bg-accent text-white",
  working: "bg-orange-700 text-white",
  tel: "bg-gray-700 text-white",
  closed: "bg-gray-300 text-gray-800",
  off: "bg-gray-100 text-gray-600",
};

export function CastBadgeView({ badge, cutoffHour, locale }: { badge: CastBadge; cutoffHour: number; locale: Locale }) {
  return (
    <span className={`inline-block rounded px-2 py-0.5 text-xs font-bold ${BADGE_STYLE[badge.kind]}`} data-badge={badge.kind}>
      {badgeText(badge, cutoffHour, locale)}
    </span>
  );
}

/** 応援（他店所属の女の子の当店出勤）标记 */
export function OuenBadge({ locale }: { locale: Locale }) {
  return <span className="rounded bg-sky-100 px-1 text-xs font-normal text-sky-800">{guestMessages[locale].badge.ouen}</span>;
}

/** 照片接入（审核区 → 公开派生图）前的占位。alt 文案 = 艺名＋店名（14.1.6） */
export function Avatar({ name, shopName, size = "md" }: { name: string; shopName: string; size?: "md" | "lg" }) {
  const cls = size === "lg" ? "h-40 w-32 text-4xl" : "h-24 w-20 text-2xl";
  return (
    <div
      role="img"
      aria-label={`${name}（${shopName}）`}
      className={`${cls} flex shrink-0 items-center justify-center rounded bg-gradient-to-b from-pink-100 to-pink-200 font-bold text-accent`}
    >
      {name.slice(0, 1)}
    </div>
  );
}

export function CastCard({
  card,
  shopName,
  cutoffHour,
  showOuenBadge,
  locale,
}: {
  card: ShopCastCard;
  shopName: string;
  cutoffHour: number;
  showOuenBadge: boolean;
  locale: Locale;
}) {
  return (
    <li className="flex gap-3 rounded border p-3" data-cast={card.castId}>
      <Avatar name={card.stageName} shopName={shopName} />
      <div className="min-w-0 space-y-1 text-sm">
        <div className="flex flex-wrap items-center gap-1">
          <CastBadgeView badge={card.badge} cutoffHour={cutoffHour} locale={locale} />
          {showOuenBadge && card.ouenHere && <OuenBadge locale={locale} />}
        </div>
        <Link href={localizedPath(`/girl/${card.castId}`, locale)} className="block text-base font-bold text-accent underline">
          {card.stageName}
          <span className="ml-1 font-normal text-gray-600">({card.age})</span>
        </Link>
        <p className="text-gray-600">{formatSizes(card.heightCm, card.extras)}</p>
        {card.fromYen !== null && <p>{guestMessages[locale].badge.fromPrice(commonMessages[locale].yen(card.fromYen))}</p>}
      </div>
    </li>
  );
}

export function ShopTabs({ slug, current, locale }: { slug: string; current: string; locale: Locale }) {
  const t = guestMessages[locale].nav;
  const tabs = [
    { href: `/shop/${slug}`, key: "top", label: t.top },
    { href: `/shop/${slug}/girls`, key: "girls", label: t.girls },
    { href: `/shop/${slug}/schedule`, key: "schedule", label: t.schedule },
    { href: `/shop/${slug}/price`, key: "price", label: t.price },
    { href: `/shop/${slug}/info`, key: "info", label: t.info },
  ];
  return (
    <nav aria-label={t.shopMenu} className="-mx-4 overflow-x-auto border-b px-4">
      <ul className="flex gap-1 text-sm whitespace-nowrap">
        {tabs.map((tab) => (
          <li key={tab.key}>
            <Link
              href={localizedPath(tab.href, locale)}
              aria-current={tab.key === current ? "page" : undefined}
              className={`block px-3 py-3 ${tab.key === current ? "border-b-2 border-accent font-bold text-accent" : "text-gray-600"}`}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(data) }} />;
}

/** 可见的面包屑 + BreadcrumbList 结构化数据（两者内容一致）。path 传不带语言前缀的路径。 */
export function Breadcrumbs({ items, locale }: { items: { name: string; path: string }[]; locale: Locale }) {
  const href = (p: string) => localizedPath(p, locale);
  return (
    <>
      <nav aria-label={guestMessages[locale].nav.breadcrumbs} className="text-xs text-gray-600">
        <ol className="flex flex-wrap gap-1">
          {items.map((it, i) => (
            <li key={it.path}>
              {i > 0 && (
                <span className="mr-1" aria-hidden="true">
                  ›
                </span>
              )}
              {i === items.length - 1 ? (
                <span aria-current="page">{it.name}</span>
              ) : (
                <Link href={href(it.path)} className="underline">
                  {it.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: absoluteUrl(href(it.path)) })),
        }}
      />
    </>
  );
}

/** 日付タブ。hrefFor は不带语言前缀的路径 */
export function DateTabs({
  dates,
  current,
  hrefFor,
  locale,
}: {
  dates: string[];
  current: string;
  hrefFor: (d: string) => string;
  locale: Locale;
}) {
  return (
    <nav aria-label={guestMessages[locale].nav.dateSelect}>
      <ul className="flex gap-1 overflow-x-auto text-sm whitespace-nowrap">
        {dates.map((d) => (
          <li key={d}>
            <Link
              href={localizedPath(hrefFor(d), locale)}
              scroll={false}
              aria-current={d === current ? "date" : undefined}
              className={`block rounded border px-3 py-2.5 ${d === current ? "border-accent bg-accent text-white" : ""}`}
            >
              {formatBusinessDateShort(d, locale)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Suspense 的占位（语言无关：动态段未读出前还不知道语言） */
export function Loading() {
  return (
    <p className="text-sm text-gray-500" aria-busy="true">
      …
    </p>
  );
}
