import Image from "next/image";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";
import { shopAccent } from "@/lib/shop-accent";
import type { PublicShopView } from "@/server/shops";

/** コンセプト段：未设定（null）时整段不渲染。左侧竖线用店铺识别色。 */
export function ConceptSection({ shop, locale }: { shop: PublicShopView; locale: Locale }) {
  if (!shop.concept) return null;
  const t = guestMessages[locale].shop;
  return (
    <section aria-label={t.conceptHeading}>
      <div className="border-l-2 pl-4" style={{ borderColor: shopAccent(shop.slug) }}>
        <h2 className="font-display text-[25px] leading-[34px] font-bold">{t.conceptHeading}</h2>
        <p className="mt-3.5 text-[15px] leading-[25px] whitespace-pre-line">{shop.concept}</p>
      </div>
      <Image
        src={`/shops/${shop.slug}/concept.jpg`}
        alt={t.conceptAlt(shop.name, shop.city)}
        width={1600}
        height={3200}
        sizes="(min-width: 768px) 736px, calc(100vw - 2rem)"
        quality={80}
        loading="lazy"
        className="mt-3.5 aspect-video w-full rounded-[2px] object-cover"
      />
    </section>
  );
}
