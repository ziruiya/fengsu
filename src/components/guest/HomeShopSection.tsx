import Link from "next/link";
import type { PublicShopListItem } from "@/server/shops";
import type { HomeShopCasts } from "@/server/guest/pages";
import { businessDateOf, formatGuestBusinessHours } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { shopAccent } from "@/lib/shop-accent";
import { CastCard, CastGrid } from "./ui";

/**
 * 首页店铺区块（2026-12-13 照片化）：照片墙为主体，店铺基本信息降为次级一行。
 * 卡片选择与兜底口径见 server/guest/pages.getHomeShopCasts / lib/home-cards：
 * 本日出勤 0 名时展示在籍女孩（徽章＝次回出勤日），区块不许空场。
 * 「夜刊式」改版（Lane A）：头部＝编号（店铺识别色）＋店名＋店舗ページへ文字链；
 * 底部三链接改细线行式。照片墙本体与人数口径不动。
 */
export function HomeShopSection({
  shop,
  data,
  locale,
  index,
}: {
  shop: PublicShopListItem;
  data: HomeShopCasts;
  locale: Locale;
  index: number;
}) {
  const m = guestMessages[locale];
  const t = m.shopList;
  const href = (p: string) => localizedPath(p, locale);
  return (
    <section id={`shop-${shop.slug}`} aria-label={shop.name} className="scroll-mt-4 space-y-3.5">
      <div className="flex items-baseline justify-between gap-x-3">
        <h2 className="flex items-baseline gap-2.5">
          <span
            aria-hidden="true"
            className="font-display-xl text-2xl"
            style={{ color: shopAccent(shop.slug) }}
          >
            {String(index + 1).padStart(2, "0")}
          </span>
          <span className="font-display text-[25px] leading-[34px] font-bold tracking-wide">
            {shop.name}
          </span>
        </h2>
        <Link
          href={href(`/`)}
          className="inline-flex min-h-11 shrink-0 items-center text-sm text-muted underline decoration-line underline-offset-4 hover:text-accent"
        >
          {m.home.shopPageLink}
          <span aria-hidden="true" className="ml-0.5">›</span>
        </Link>
      </div>
      <p className="text-sm font-bold text-accent tabular-nums">
        {data.standbyCount > 0 ? t.standby(data.standbyCount) : `${t.todayCount} ${t.persons(data.todayCount)}`}
      </p>
      <p className="text-xs text-muted tabular-nums">
        {shop.genre} ・ {shop.prefecture}
        {shop.city}（{shop.areaLabel}） ・ {formatGuestBusinessHours(shop.openMinute, shop.closeMinute)} ・ {shop.phone}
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
              shopCity={shop.city}
              cutoffHour={shop.dayCutoffHour}
              locale={locale}
              businessDate={businessDateOf(new Date(), shop.dayCutoffHour)}
            />
          ))}
        </CastGrid>
      )}
      <nav aria-label={shop.name} className="flex gap-6 border-t border-line pt-1 text-sm">
        <Link href={href(`/girls`)} className="inline-flex min-h-11 items-center underline decoration-line underline-offset-4 hover:text-accent">
          {t.links.girls}
        </Link>
        <Link href={href(`/schedule`)} className="inline-flex min-h-11 items-center underline decoration-line underline-offset-4 hover:text-accent">
          {t.links.schedule}
        </Link>
        <Link href={href(`/price`)} className="inline-flex min-h-11 items-center underline decoration-line underline-offset-4 hover:text-accent">
          {t.links.price}
        </Link>
        <Link href={href(`/coupons`)} className="inline-flex min-h-11 items-center underline decoration-line underline-offset-4 hover:text-accent">
          {guestMessages[locale].shop.related.coupons(shop.name)}
        </Link>
        <Link href={href(`/info`)} className="inline-flex min-h-11 items-center underline decoration-line underline-offset-4 hover:text-accent">
          {guestMessages[locale].shop.related.info(shop.name)}
        </Link>
      </nav>
    </section>
  );
}
