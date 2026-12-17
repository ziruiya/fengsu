import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { formatGuestBusinessHours } from "@/lib/time/tokyo";
import type { PublicShopListItem } from "@/server/shops";
import type { PriceListView } from "@/server/pricing/display";
import { PhoneIcon, telHref } from "@/components/guest/ui";

/**
 * 关键情报条（重新排版批 2026-12-17、docs/relayout-mapping-20261217.md 首页 #3）：
 * 店铺头直下に、最安料金／営業時間・年中無休／派遣エリア要約／電話大ボタンを集約する。
 * 数値・文言は全て店舗実データ（店舗設定＋価格簿）由来。データの無い項目
 * （カード可否・チェンジ/キャンセル条件等、客人端に実データ源が無いもの）は出さない。
 */
export function ShopInfoBar({
  shop,
  prices,
  locale,
}: {
  shop: PublicShopListItem;
  prices: PriceListView | null;
  locale: Locale;
}) {
  const t = guestMessages[locale].shop.infoBar;
  const yen = commonMessages[locale].yen;
  const cheapest = prices?.courses.reduce((min, c) => (min === null || c.amountYen < min.amountYen ? c : min), null as PriceListView["courses"][number] | null);
  const areas =
    shop.location.mode === "dispatch"
      ? shop.location.areas.slice(0, 4).join(commonMessages[locale].listSep) +
        (shop.location.areas.length > 4 ? t.areaMore : "")
      : shop.location.address;
  return (
    <section aria-label={t.heading} className="rounded-[2px] border border-line bg-surface px-4 py-3">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        {cheapest && (
          <div>
            <dt className="text-xs text-muted">{t.cheapest}</dt>
            <dd className="mt-0.5 text-base font-bold text-accent tabular-nums">
              {t.courseFrom(cheapest.minutes, yen(cheapest.amountYen))}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-muted">{t.hours}</dt>
          <dd className="mt-0.5 font-bold tabular-nums">
            {formatGuestBusinessHours(shop.openMinute, shop.closeMinute)}
            <span className="ml-1.5 text-xs font-normal text-muted">{t.noHoliday}</span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t.area}</dt>
          <dd className="mt-0.5 font-bold">{areas || guestMessages[locale].shop.preparing}</dd>
        </div>
      </dl>
      <a
        href={telHref(shop.phone)}
        className="g-btn g-btn-primary mt-3 flex min-h-12 w-full items-center justify-center gap-2 text-base font-bold tabular-nums"
      >
        <PhoneIcon />
        {shop.phone}
        <span className="text-xs font-normal">{t.phoneCta}</span>
      </a>
    </section>
  );
}
