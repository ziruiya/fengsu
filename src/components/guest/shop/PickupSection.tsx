import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";
import { CastCard, CastGrid } from "@/components/guest/ui";
import { businessDateOf } from "@/lib/time/tokyo";
import type { ShopCastCard } from "@/server/guest/pages";
import type { PublicShopView } from "@/server/shops";

/** 店長おすすめ段：卡片口径与「本日の出勤」完全一致；空数组时整段不渲染。 */
export function PickupSection({ cards, shop, locale }: {
  cards: ShopCastCard[];
  shop: PublicShopView;
  locale: Locale;
}) {
  if (cards.length === 0) return null;
  const t = guestMessages[locale].shop;
  return (
    <section aria-label={t.pickupHeading}>
      <h2 className="font-display text-[25px] leading-[34px] font-bold">{t.pickupHeading}</h2>
      <div className="mt-3.5">
        <CastGrid>
          {cards.map((c) => (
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
      </div>
    </section>
  );
}
