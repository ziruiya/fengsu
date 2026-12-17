import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";
import type { PublicShopListItem } from "@/server/shops";

/**
 * トップページ「お店の紹介」段（重新排版批 2026-12-17 で再構成）：
 * 紹介文＋初めての方へ（3ステップ）。営業情報の表は ShopInfoTable（簡版情報表）へ分離し、
 * 本段の後に置く（映射表 首页 #16→#15 の順）。
 * 単店站のみ表示。文案は既存のまま（文案改稿は別批）。
 */
export function HomeIntro({ shop, locale }: { shop: PublicShopListItem; locale: Locale }) {
  const t = guestMessages[locale].home.intro;
  const ov = guestMessages[locale].home.overrides[shop.slug as keyof typeof guestMessages.ja.home.overrides];
  return (
    <div className="space-y-11">
      <section className="space-y-3">
        <h2 className="g-h2">{ov?.introHeading ?? t.heading}</h2>
        <p className="text-sm leading-relaxed">{ov ? ov.introBody(shop.name) : t.body(shop.name)}</p>
      </section>
      <section className="space-y-3">
        <h2 className="g-h2">{t.firstHeading}</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed">
          {t.steps(shop.phone).map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
