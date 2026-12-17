import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { formatGuestBusinessHours } from "@/lib/time/tokyo";
import type { PublicShopListItem } from "@/server/shops";

/**
 * トップページ紹介テキスト節（SEO 着地批 2026-12-16、対账裁决 5）。
 * 単店站のみ表示。営業時間・電話・対応エリアは店舗実データ連動。
 */
export function HomeIntro({ shop, locale }: { shop: PublicShopListItem; locale: Locale }) {
  const t = guestMessages[locale].home.intro;
  const areas = shop.location.mode === "dispatch" ? shop.location.areas : [shop.location.address];
  return (
    <div className="space-y-11">
      <section className="space-y-3">
        <h2 className="g-h2">{t.heading}</h2>
        <p className="text-sm leading-relaxed">{t.body(shop.name)}</p>
      </section>
      <section className="space-y-3">
        <h2 className="g-h2">{t.infoHeading}</h2>
        <dl className="g-dl">
          <dt>{t.hours}</dt>
          <dd>{formatGuestBusinessHours(shop.openMinute, shop.closeMinute)}</dd>
          <dt>{t.phone}</dt>
          <dd>
            <a href={`tel:${shop.phone.replace(/[^0-9+]/g, "")}`} className="g-link">{shop.phone}</a>
          </dd>
          <dt>{t.areas}</dt>
          <dd>{areas.join(commonMessages[locale].listSep)}</dd>
        </dl>
      </section>
      <section className="space-y-3">
        <h2 className="g-h2">{t.firstHeading}</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
          {t.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
