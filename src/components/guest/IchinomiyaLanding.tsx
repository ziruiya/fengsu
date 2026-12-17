import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { formatGuestBusinessHours } from "@/lib/time/tokyo";
import { faqJsonLd } from "@/server/guest/seo";
import type { AreaShopItem } from "@/server/guest/area";
import { JsonLd } from "@/components/guest/ui";

/**
 * 一宮市着地页専用コンテンツ（SEO 着地批 2026-12-16、対账裁决 4-A；2026-12-17 小牧→一宮改名）。
 * /area/ichinomiya/delihel のときだけ表示。派遣エリア・最安コース・電話は実データ連動。
 * FAQ はページ内可視テキストと FAQPage JSON-LD を同一データから生成する（一致保証）。
 */
export function IchinomiyaLanding({ shop, locale }: { shop: AreaShopItem; locale: Locale }) {
  const m = guestMessages[locale];
  const t = m.area.landing.ichinomiya;
  const href = (p: string) => localizedPath(p, locale);
  const areas = shop.location.mode === "dispatch" ? shop.location.areas : [];
  const faqs = t.faqs(shop.phone);
  return (
    <div className="space-y-8">
      <JsonLd data={faqJsonLd(faqs)} />
      <section className="space-y-3">
        <h2 className="g-h2">{t.aboutHeading(shop.city, shop.name)}</h2>
        <p className="text-sm leading-relaxed">{t.aboutBody(shop.city, shop.genre, shop.name)}</p>
        <p className="text-sm">
          {m.shop.hours}：{formatGuestBusinessHours(shop.openMinute, shop.closeMinute)}
          <span className="mx-2 text-muted" aria-hidden="true">／</span>
          {m.shop.phone}：<a href={`tel:${shop.phone.replace(/[^0-9+]/g, "")}`} className="g-link">{shop.phone}</a>
        </p>
      </section>
      {areas.length > 0 && (
        <section className="space-y-3">
          <h2 className="g-h2">{t.areasHeading}</h2>
          <p className="text-sm leading-relaxed">{areas.join(commonMessages[locale].listSep)}</p>
        </section>
      )}
      <section className="space-y-3">
        <h2 className="g-h2">{t.localGuideHeading}</h2>
        {t.localGuide.map((paragraph) => (
          <p key={paragraph.slice(0, 16)} className="text-sm leading-relaxed">{paragraph}</p>
        ))}
        <p className="text-sm">
          <Link href={href(`/column/ichinomiya-station-guide`)} className="g-link">
            尾張一宮駅周辺の派遣ガイド（コラム）
          </Link>
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="g-h2">{t.priceHeading}</h2>
        <p className="text-sm leading-relaxed">
          {shop.minCourseYen != null ? t.priceBody(commonMessages[locale].yen(shop.minCourseYen)) : m.shop.pricePreparing}
        </p>
        <p className="text-sm">
          <Link href={href(`/price`)} className="g-link">{t.priceLink}</Link>
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="g-h2">{t.flowHeading}</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
          {t.steps(shop.phone).map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>
      <section className="space-y-3">
        <h2 className="g-h2">{t.faqHeading}</h2>
        <dl className="space-y-4">
          {faqs.map((f) => (
            <div key={f.q}>
              <dt className="text-sm font-bold">{f.q}</dt>
              <dd className="mt-1 text-sm leading-relaxed">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
