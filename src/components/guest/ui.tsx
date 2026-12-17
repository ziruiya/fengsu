import type { ReactNode } from "react";
import { PHONE_ONLY_MODE } from "@/lib/features";
import Link from "next/link";
import { breadcrumbJsonLd, jsonLdString } from "@/lib/site";
import { businessDateOf, formatBusinessDateShort, formatGuestDisplayHourLabel, formatGuestDisplayRange } from "@/lib/time/tokyo";
import type { CastBadge } from "@/server/guest/timetable";
import type { CastExtras, ShopCastCard } from "@/server/guest/pages";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { couponMessages } from "@/i18n/messages/coupons";
import type { listPublicCoupons } from "@/server/pricing/coupons";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { guestUiMessages } from "@/i18n/messages/guest-ui";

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
    case "next": {
      const at = formatGuestDisplayHourLabel(b.at, businessDateOf(b.at, cutoffHour));
      return b.immediate ? `${locale === "ja" ? "即ヒメ" : "可立即接待"} ${at}〜` : t.next(at);
    }
    case "tel":
      return t.tel;
    case "closed":
      return t.closed;
    case "off":
      return b.nextDate ? t.nextDay(formatBusinessDateShort(b.nextDate, locale)) : t.noPlan;
  }
}

/** 状态徽章：可约（臙脂实心）> 接客中（墨色）> TEL（描边）> 受付終了／休み（淡色）。颜色深浅即优先级 */
const BADGE_STYLE: Record<CastBadge["kind"], string> = {
  next: "bg-accent text-white",
  working: "bg-ink text-white",
  tel: "bg-white text-ink ring-1 ring-ink/40",
  closed: "bg-[#ece6ea] text-muted",
  off: "bg-[#ece6ea] text-muted",
};

export function CastBadgeView({ badge, cutoffHour, locale }: { badge: CastBadge; cutoffHour: number; locale: Locale }) {
  return (
    <span
      className={`inline-block rounded-[2px] px-2.5 py-0.5 text-xs font-bold whitespace-nowrap tabular-nums ${BADGE_STYLE[badge.kind]}`}
      data-badge={badge.kind}
    >
      {badgeText(badge, cutoffHour, locale)}
    </span>
  );
}

/**
 * 照片接入（审核区 → 公开派生图）前的占位。alt 文案 = 艺名＋店名（14.1.6）。
 * 墨→臙脂的底色上放明朝体首字，金茶细框——看起来是「待上照片」而不是破图。
 */
export function Avatar({ name, shopName, size = "md" }: { name: string; shopName: string; size?: "sm" | "md" | "lg" | "fill" }) {
  const cls = {
    sm: "h-24 w-[4.5rem] text-2xl",
    md: "h-28 w-[5.25rem] text-3xl",
    lg: "h-44 w-[8.25rem] text-5xl",
    fill: "aspect-[3/4] w-full text-5xl",
  }[size];
  return (
    <div
      role="img"
      aria-label={`${name}（${shopName}）`}
      className={`${cls} relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-b from-[#3a2433] to-[#6e1a38] font-display font-bold text-white/90`}
    >
      <span className="pointer-events-none absolute inset-1.5 rounded-md border border-gold/40" aria-hidden="true" />
      {name.slice(0, 1)}
    </div>
  );
}

export function CastCard({
  card,
  shopName,
  shopCity,
  cutoffHour,
  locale,
  businessDate,
}: {
  card: ShopCastCard;
  shopName: string;
  /** alt の地名（SEO 深審批 2026-12-17）：渡された場合のみ alt に市名を付ける */
  shopCity?: string;
  cutoffHour: number;
  locale: Locale;
  /** 本日出勤時間の表示用（営業日）。渡された場合のみ本日の班次帯をカードに出す */
  businessDate?: string;
}) {
  const todayShifts = businessDate ? (card.shifts[businessDate] ?? []) : [];
  const href = localizedPath(`/girl/${card.castId}`, locale);
  return (
    <li className="relative flex flex-col" data-cast={card.castId}>
      <div className="relative">
        {card.photo ? (
          // /media 派生図（承認時生成の多サイズ WebP q80）を直接配信。next/image の
          // 最適化キャッシュ経由にすると下架時に画像が残るため使わない（docs/seo-images.md）。
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={card.photo.src}
            srcSet={card.photo.srcSet}
            sizes="(min-width: 640px) 33vw, 50vw"
            width={card.photo.width}
            height={card.photo.height}
            loading="lazy"
            className="aspect-[3/4] w-full rounded-[2px] object-cover"
            alt={card.photo.caption ?? (shopCity ? `${card.stageName}（${shopName}・${shopCity}）` : `${card.stageName}（${shopName}）`)}
          />
        ) : (
          <Avatar name={card.stageName} shopName={shopName} size="fill" />
        )}
        <div className={`absolute top-2 left-2 flex flex-wrap items-center gap-1 ${card.isNew ? "right-14 [&_[data-badge]]:whitespace-normal" : "right-2"}`}>
          <CastBadgeView badge={card.badge} cutoffHour={cutoffHour} locale={locale} />
        </div>
        {card.isNew && (
          <span className="absolute top-2 right-2 rounded-[2px] bg-accent px-2 py-0.5 text-[11px] font-bold text-white">
            {guestMessages[locale].badge.newcomer}
          </span>
        )}
      </div>
      <div className="min-w-0 space-y-0.5 p-0 pt-2 text-sm leading-snug">
        {/* 整张卡可点：链接的伪元素铺满卡片，读屏仍只读到一个链接 */}
        <Link href={href} className="block py-0.5 font-display text-[17px] leading-6 font-bold after:absolute after:inset-0 after:content-['']">
          {card.stageName}
          <span className="ml-1 font-sans text-xs font-normal text-muted">({card.age})</span>
        </Link>
        <p className="text-xs text-muted tabular-nums">{formatSizes(card.heightCm, card.extras)}</p>
        {card.catchCopy && <p className="line-clamp-1 text-xs text-muted">{card.catchCopy}</p>}
        {todayShifts.length > 0 && businessDate && (
          <p className="text-xs font-bold tabular-nums">
            {todayShifts.map((sh) => formatGuestDisplayRange(sh.from, sh.to, businessDate)).join(" / ")}
          </p>
        )}
        {card.fromYen !== null && (
          <p className="text-xs font-bold text-accent tabular-nums">
            {guestMessages[locale].badge.fromPrice(commonMessages[locale].yen(card.fromYen))}
          </p>
        )}
      </div>
    </li>
  );
}

export function AvailabilityStrip({
  todayCount,
  standbyCount,
  workingCount,
  href,
  locale,
}: {
  todayCount: number;
  standbyCount: number;
  workingCount: number;
  href: string;
  locale: Locale;
}) {
  const t = guestMessages[locale].shop.strip;
  const className = "flex items-center justify-between gap-3 rounded-md bg-ink px-4 py-3 text-white";
  const content = (
    <>
      <div>
        <p className="font-bold">{t.today(todayCount)}</p>
        {workingCount > 0 && <p className="text-xs">{t.working(workingCount)}</p>}
      </div>
      <div className="flex items-baseline gap-2 text-sm">
        <span className="text-2xl font-bold tabular-nums">{standbyCount}</span>
        <span>{t.standby}</span>
      </div>
    </>
  );
  return standbyCount > 0 ? (
    <Link href={href} className={className}>{content}</Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

const campaignDate = new Intl.DateTimeFormat("ja-JP", {
  month: "numeric", day: "numeric", timeZone: "Asia/Tokyo",
});

export function CampaignStrip({ campaigns, locale }: {
  campaigns: Awaited<ReturnType<typeof listPublicCoupons>>;
  locale: Locale;
}) {
  if (!campaigns.length) return null;
  const t = couponMessages[locale];
  const href = localizedPath("/coupons", locale);
  return (
    <ul className="space-y-2">
      {campaigns.slice(0, 3).map((campaign) => (
        <li key={campaign.id}>
          <Link href={href} className="flex items-center justify-between gap-3 rounded-md border border-line border-l-[3px] border-l-accent bg-surface px-4 py-3 text-foreground">
            <div className="min-w-0 break-words">
              <p className="font-bold">{campaign.title}</p>
              <p className="text-xs text-muted">{t.types[campaign.kind]}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-xl font-bold text-accent tabular-nums">¥{campaign.discount_yen} OFF</p>
              <time className="block text-xs text-muted" dateTime={campaign.expires_at.toISOString()}>
                {t.bannerExpiry(campaignDate.format(campaign.expires_at))}
              </time>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** 女孩卡片网格：手机 2 列、平板起 3 列 */
export function CastGrid({ children }: { children: ReactNode }) {
  return <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">{children}</ul>;
}

export function ShopTabs({ current, locale }: { current: string; locale: Locale }) {
  const t = guestMessages[locale].nav;
  const tabs = [
    { href: "/", key: "top", label: t.top },
    { href: "/girls", key: "girls", label: t.girls },
    { href: "/schedule", key: "schedule", label: t.schedule },
    { href: "/price", key: "price", label: t.price },
    { href: "/coupons", key: "coupons", label: t.coupons },
    { href: "/info", key: "info", label: t.info },
  ];
  return (
    <nav aria-label={t.shopMenu} className="g-scroller -mx-4 overflow-x-auto border-b px-4">
      <ul className="flex gap-4 text-sm whitespace-nowrap">
        {tabs.map((tab) => (
          <li key={tab.key}>
            <Link
              href={localizedPath(tab.href, locale)}
              aria-current={tab.key === current ? "page" : undefined}
              className={`-mb-px block border-b-2 py-3 ${tab.key === current ? "border-accent font-bold text-foreground" : "border-transparent text-muted hover:text-foreground"}`}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * 記述型アンカーの内部リンク集（SEO A11）。トップを枢纽に
 * エリア/女の子一覧⇄個人页/出勤/料金/クーポン/店舗情報を相互リンクする。
 * path は言語プレフィックス無し。
 */
export function RelatedLinks({
  links,
  locale,
}: {
  links: { path: string; label: string }[];
  locale: Locale;
}) {
  if (links.length === 0) return null;
  const t = guestMessages[locale].shop;
  return (
    <nav aria-label={t.relatedHeading} className="space-y-2">
      <h2 className="g-h2 mb-0">{t.relatedHeading}</h2>
      <ul className="flex flex-wrap gap-2 text-sm">
        {links.map((l) => (
          <li key={l.path + l.label}>
            <Link
              href={localizedPath(l.path, locale)}
              className="inline-flex min-h-11 items-center rounded-full border bg-surface px-4 py-2 hover:border-accent/50 hover:text-accent"
            >
              {l.label}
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
      <nav aria-label={guestMessages[locale].nav.breadcrumbs} className="text-xs text-muted">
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
                <Link href={href(it.path)} className="hover:underline">
                  {it.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <JsonLd data={breadcrumbJsonLd(items, locale)} />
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
      <ul className="g-scroller -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 text-sm whitespace-nowrap">
        {dates.map((d) => (
          <li key={d}>
            <Link
              href={localizedPath(hrefFor(d), locale)}
              scroll={false}
              aria-current={d === current ? "date" : undefined}
              className={`block min-w-[4.5rem] rounded-full border px-3.5 py-2 text-center tabular-nums ${d === current ? "border-ink bg-ink font-bold text-white" : "bg-surface"}`}
            >
              {formatBusinessDateShort(d, locale)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Suspense 的占位（语言无关：动态段未读出前还不知道语言）。骨架屏代替文字，减少版面跳动 */
export function Loading() {
  return (
    <div aria-busy="true" className="space-y-4" data-loading>
      <div className="g-skeleton h-4 w-2/5" />
      <div className="g-skeleton h-11 w-full" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="g-skeleton aspect-[3/4] w-full" />
        ))}
      </div>
      <span className="sr-only">…</span>
    </div>
  );
}

export const telHref = (phone: string) => `tel:${phone.replace(/[^0-9+]/g, "")}`;

/**
 * 店铺页底部固定操作条（手机）：拇指够得到的位置放「打电话」与「按空闲时间预约」两个主行动。
 * 平板以上改为页内普通一行，不遮正文。
 */
/** 電話導線バー（SEO 深審批 2026-12-17）：番号表示＋tel: リンクを既存ボタン様式で出す */
export function PhoneCtaBar({ phone, locale }: { phone: string; locale: Locale }) {
  const t = guestUiMessages[locale].actionBar;
  return (
    <p>
      <a href={telHref(phone)} className="g-btn g-btn-primary">
        <PhoneIcon />
        {t.call}（{phone}）
      </a>
    </p>
  );
}

export function ShopActionBar({ phone, locale }: { phone: string; locale: Locale }) {
  const t = guestUiMessages[locale].actionBar;
  return (
    <nav
      aria-label={t.label}
      className="g-actionbar fixed inset-x-0 bottom-0 z-30 bg-ink px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:static sm:bg-transparent sm:p-0"
    >
      <div className="mx-auto flex max-w-3xl gap-2">
        <a
          href={telHref(phone)}
          className="g-btn flex-[0.38] border border-white/50 bg-transparent text-white sm:flex-none sm:border-line sm:bg-surface sm:text-foreground"
        >
          <PhoneIcon />
          {t.call}
        </a>
        <Link href={localizedPath("/schedule", locale)} className="g-btn g-btn-primary flex-[0.62] sm:flex-none">
          {PHONE_ONLY_MODE ? "空き時間を見る" : t.schedule}
        </Link>
      </div>
    </nav>
  );
}

export function CastActionBar({ phone, reserveHref, locale, castName }: { phone: string; reserveHref: string; locale: Locale; castName?: string }) {
  const t = guestUiMessages[locale].actionBar;
  return (
    <nav
      aria-label={t.label}
      className="g-actionbar fixed inset-x-0 bottom-0 z-30 bg-ink px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:static sm:bg-transparent sm:p-0"
    >
      <div className="mx-auto flex max-w-3xl gap-2">
        <a
          href={telHref(phone)}
          className="g-btn flex-[0.38] border border-white/50 bg-transparent text-white sm:flex-none sm:border-line sm:bg-surface sm:text-foreground"
        >
          <PhoneIcon />
          {t.call}
        </a>
        <Link href={reserveHref} className="g-btn g-btn-primary flex-[0.62] sm:flex-none">
          {PHONE_ONLY_MODE ? "空き時間を見る" : castName ? t.reserveCastNamed(castName) : t.reserveCast}
        </Link>
      </div>
    </nav>
  );
}

export function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
    </svg>
  );
}
