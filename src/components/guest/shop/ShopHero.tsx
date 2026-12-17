import Image from "next/image";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";
import { formatGuestBusinessHours } from "@/lib/time/tokyo";
import type { PublicShopView } from "@/server/shops";

/** 店铺页封面：全幅写真＋深墨带店名（单帧、无轮播）。页面唯一的 H1 在此。 */
export function ShopHero({ shop, locale, heading }: { shop: PublicShopView; locale: Locale; heading?: string }) {
  const t = guestMessages[locale].shop;
  const place =
    shop.location.mode === "dispatch" ? `（${t.heroDispatch}）` : `｜${shop.location.address}`;
  return (
    <div>
      <Image
        src={`/shops/${shop.slug}/hero.jpg`}
        alt={t.heroAlt(shop.name, shop.city, shop.genre)}
        width={2048}
        height={1152}
        sizes="(min-width: 768px) 768px, 100vw"
        quality={80}
        loading="eager"
        fetchPriority="high"
        className="-mx-4 aspect-[16/9] w-[calc(100%+2rem)] max-w-none object-cover"
      />
      <div className="-mx-4 bg-ink px-4 py-5 text-white">
        <p className="text-[13px] leading-[19px] text-white/70">
          {shop.prefecture}
          {shop.city}｜{shop.genre}
          {place}
        </p>
        <h1 className="g-hero-title mt-1 text-[34px] leading-[42px]">{heading ?? shop.name}</h1>
        <p className="mt-2 text-[13px] leading-[19px] text-white/80 tabular-nums">
          {formatGuestBusinessHours(shop.openMinute, shop.closeMinute)}
          <span className="mx-2 text-white/40" aria-hidden="true">／</span>
          {shop.phone}
        </p>
      </div>
    </div>
  );
}
