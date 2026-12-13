import Link from "next/link";
import type { PublicShopListItem } from "@/server/shops";
import type { HomeShopCasts } from "@/server/guest/pages";
import { formatBusinessHours } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { CastCard, CastGrid } from "./ui";

/**
 * 首页店铺区块（2026-12-13 照片化）：照片墙为主体，店铺基本信息降为次级一行。
 * 卡片选择与兜底口径见 server/guest/pages.getHomeShopCasts / lib/home-cards：
 * 本日出勤 0 名时展示在籍女孩（徽章＝次回出勤日），区块不许空场。
 */
export function HomeShopSection({
  shop,
  data,
  locale,
}: {
  shop: PublicShopListItem;
  data: HomeShopCasts;
  locale: Locale;
}) {
  const m = guestMessages[locale];
  const t = m.shopList;
  const href = (p: string) => localizedPath(p, locale);
  return (
    <section aria-label={shop.name} className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <Link href={href(`/shop/${shop.slug}`)} className="font-display text-xl font-bold tracking-wide hover:text-accent">
          {shop.name}
          <span aria-hidden="true" className="ml-1 text-gold">›</span>
        </Link>
        <p className="text-sm font-bold text-accent tabular-nums">
          {data.standbyCount > 0 ? t.standby(data.standbyCount) : `${t.todayCount} ${t.persons(data.todayCount)}`}
        </p>
      </div>
      <p className="text-xs text-muted tabular-nums">
        {shop.genre} ・ {shop.prefecture}
        {shop.city}（{shop.areaLabel}） ・ {formatBusinessHours(shop.openMinute, shop.closeMinute)} ・ {shop.phone}
      </p>
      {data.cards.length === 0 ? (
        <p className="g-info">{m.shop.girlsEmpty}</p>
      ) : (
        <CastGrid>
          {data.cards.map((c) => (
            <CastCard
              key={c.castId}
              card={c}
              shopName={shop.name}
              cutoffHour={shop.dayCutoffHour}
              showOuenBadge={shop.showOuenBadge}
              locale={locale}
            />
          ))}
        </CastGrid>
      )}
      <p className="flex flex-wrap gap-2 text-sm">
        <Link href={href(`/shop/${shop.slug}/girls`)} className="inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
          {t.links.girls}
        </Link>
        <Link href={href(`/shop/${shop.slug}/schedule`)} className="inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
          {t.links.schedule}
        </Link>
        <Link href={href(`/shop/${shop.slug}/price`)} className="inline-flex min-h-11 items-center rounded-full border px-3.5 py-2 hover:border-accent/50 hover:text-accent">
          {t.links.price}
        </Link>
      </p>
    </section>
  );
}
