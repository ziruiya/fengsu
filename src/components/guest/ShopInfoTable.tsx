import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { formatGuestBusinessHours } from "@/lib/time/tokyo";
import { localizedPath } from "@/i18n/routing";
import type { PublicShopListItem } from "@/server/shops";
import type { PriceListView } from "@/server/pricing/display";
import { telHref } from "@/components/guest/ui";

/**
 * 首页简版情报表（重新排版批 2026-12-17、映射表 首页 #15）：
 * お店の紹介の後に置く要約表。項目順は参考頁のお店情報表に倣い
 * 店名／営業時間／最安値／出張エリア／定休日／電話。
 * 実データの無い項目（カード・受付所・HP 等）は出さない。詳細は /info へ。
 */
export function ShopInfoTable({
  shop,
  prices,
  locale,
}: {
  shop: PublicShopListItem;
  prices: PriceListView | null;
  locale: Locale;
}) {
  const t = guestMessages[locale].shop;
  const yen = commonMessages[locale].yen;
  const cheapest = prices?.courses.reduce((min, c) => (min === null || c.amountYen < min.amountYen ? c : min), null as PriceListView["courses"][number] | null);
  return (
    <section aria-label={t.infoHeading}>
      <h2 className="g-h2">{t.infoHeading}</h2>
      <dl className="g-dl">
        <dt>{t.name}</dt>
        <dd>{shop.name}</dd>
        <dt>{t.hours}</dt>
        <dd>{formatGuestBusinessHours(shop.openMinute, shop.closeMinute)}</dd>
        {cheapest && (
          <>
            <dt>{t.infoBar.cheapest}</dt>
            <dd className="tabular-nums">{t.infoBar.courseFrom(cheapest.minutes, yen(cheapest.amountYen))}</dd>
          </>
        )}
        <dt>{t.dispatchArea}</dt>
        <dd>
          {shop.location.mode === "dispatch"
            ? shop.location.areas.length
              ? shop.location.areas.join(commonMessages[locale].listSep)
              : t.preparing
            : shop.location.address}
        </dd>
        <dt>{t.holiday}</dt>
        <dd>{t.infoBar.noHoliday}</dd>
        <dt>{t.phone}</dt>
        <dd>
          <a href={telHref(shop.phone)} className="g-link">
            {shop.phone}
          </a>
        </dd>
      </dl>
      <p className="mt-3 text-sm">
        <Link href={localizedPath("/info", locale)} className="g-link">
          {t.infoDetail}
        </Link>
      </p>
    </section>
  );
}
