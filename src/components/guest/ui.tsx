import Link from "next/link";
import { absoluteUrl, jsonLdString } from "@/lib/site";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import type { CastBadge } from "@/server/guest/timetable";
import { WORKING_LABEL } from "@/server/guest/timetable";
import type { CastExtras, ShopCastCard } from "@/server/guest/pages";

export const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;

/** プロフィールの T・B(cup)・W・H。未公開项以「-」占位（CH 实证口径） */
export function formatSizes(heightCm: number | null, x: CastExtras | undefined): string {
  const v = (n: number | null | undefined) => (n == null ? "-" : String(n));
  const bust = `${v(x?.bustCm)}${x?.cup ? `(${x.cup})` : ""}`;
  return `T${v(heightCm)}・${bust}・${v(x?.waistCm)}・${v(x?.hipCm)}`;
}

export function badgeText(b: CastBadge, cutoffHour: number): string {
  switch (b.kind) {
    case "working":
      return WORKING_LABEL;
    case "next":
      return `次回 ${displayHourLabel(b.at, businessDateOf(b.at, cutoffHour))}〜`;
    case "tel":
      return "お電話でお問い合わせ";
    case "closed":
      return "受付終了";
    case "off":
      return b.nextDate ? `次回出勤 ${formatBusinessDateShort(b.nextDate)}` : "出勤予定なし";
  }
}

const BADGE_STYLE: Record<CastBadge["kind"], string> = {
  next: "bg-accent text-white",
  working: "bg-orange-700 text-white",
  tel: "bg-gray-700 text-white",
  closed: "bg-gray-300 text-gray-800",
  off: "bg-gray-100 text-gray-600",
};

export function CastBadgeView({ badge, cutoffHour }: { badge: CastBadge; cutoffHour: number }) {
  return (
    <span className={`inline-block rounded px-2 py-0.5 text-xs font-bold ${BADGE_STYLE[badge.kind]}`} data-badge={badge.kind}>
      {badgeText(badge, cutoffHour)}
    </span>
  );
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

export function CastCard({ card, shopName, cutoffHour, showOuenBadge }: { card: ShopCastCard; shopName: string; cutoffHour: number; showOuenBadge: boolean }) {
  return (
    <li className="flex gap-3 rounded border p-3" data-cast={card.castId}>
      <Avatar name={card.stageName} shopName={shopName} />
      <div className="min-w-0 space-y-1 text-sm">
        <div className="flex flex-wrap items-center gap-1">
          <CastBadgeView badge={card.badge} cutoffHour={cutoffHour} />
          {showOuenBadge && card.ouenHere && <span className="rounded bg-sky-100 px-1 text-xs text-sky-800">応援</span>}
        </div>
        <Link href={`/girl/${card.castId}`} className="block text-base font-bold text-accent underline">
          {card.stageName}
          <span className="ml-1 font-normal text-gray-600">({card.age})</span>
        </Link>
        <p className="text-gray-600">{formatSizes(card.heightCm, card.extras)}</p>
        {card.fromYen !== null && <p>基本料金 {yen(card.fromYen)}〜</p>}
      </div>
    </li>
  );
}

export function ShopTabs({ slug, current }: { slug: string; current: string }) {
  const tabs = [
    { href: `/shop/${slug}`, key: "top", label: "トップ" },
    { href: `/shop/${slug}/girls`, key: "girls", label: "女の子一覧" },
    { href: `/shop/${slug}/schedule`, key: "schedule", label: "出勤情報" },
    { href: `/shop/${slug}/price`, key: "price", label: "料金システム" },
    { href: `/shop/${slug}/info`, key: "info", label: "店舗情報" },
  ];
  return (
    <nav aria-label="店舗メニュー" className="-mx-4 overflow-x-auto border-b px-4">
      <ul className="flex gap-1 text-sm whitespace-nowrap">
        {tabs.map((t) => (
          <li key={t.key}>
            <Link
              href={t.href}
              aria-current={t.key === current ? "page" : undefined}
              className={`block px-3 py-3 ${t.key === current ? "border-b-2 border-accent font-bold text-accent" : "text-gray-600"}`}
            >
              {t.label}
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

/** 可见的面包屑 + BreadcrumbList 结构化数据（两者内容一致） */
export function Breadcrumbs({ items }: { items: { name: string; path: string }[] }) {
  return (
    <>
      <nav aria-label="パンくずリスト" className="text-xs text-gray-500">
        <ol className="flex flex-wrap gap-1">
          {items.map((it, i) => (
            <li key={it.path}>
              {i > 0 && <span className="mr-1">›</span>}
              {i === items.length - 1 ? <span>{it.name}</span> : <Link href={it.path} className="underline">{it.name}</Link>}
            </li>
          ))}
        </ol>
      </nav>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: absoluteUrl(it.path) })),
        }}
      />
    </>
  );
}

export function DateTabs({ dates, current, hrefFor }: { dates: string[]; current: string; hrefFor: (d: string) => string }) {
  return (
    <nav aria-label="日付選択">
    <ul className="flex gap-1 overflow-x-auto text-sm whitespace-nowrap">
      {dates.map((d) => (
        <li key={d}>
          <Link
            href={hrefFor(d)}
            scroll={false}
            aria-current={d === current ? "date" : undefined}
            className={`block rounded border px-3 py-2.5 ${d === current ? "border-accent bg-accent text-white" : ""}`}
          >
            {formatBusinessDateShort(d)}
          </Link>
        </li>
      ))}
    </ul>
    </nav>
  );
}
