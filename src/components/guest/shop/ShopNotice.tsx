import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { couponMessages } from "@/i18n/messages/coupons";
import { guestMessages } from "@/i18n/messages/guest";
import { localizedPath } from "@/i18n/routing";
import type { listPublicCoupons } from "@/server/pricing/coupons";
import { HomeCoverVisual } from "@/components/guest/HomeCover";

const noticeDate = new Intl.DateTimeFormat("ja-JP", {
  month: "numeric",
  day: "numeric",
  timeZone: "Asia/Tokyo",
});

/**
 * お知らせ段（重新排版批 2026-12-17、映射表 首页 #10/11）：
 * 店舗速報/イベントの代替として、公開中のキャンペーン（クーポン）を速報として出す。
 * 本站に独立した速報データは無いので新しいニュースは作らない。活動が無い時は整段出さない。
 * 活動图は小图で再掲する（HomeCoverVisual variant="notice"）。
 */
export function ShopNotice({
  campaigns,
  shops,
  locale,
}: {
  campaigns: Awaited<ReturnType<typeof listPublicCoupons>>;
  shops: { slug: string; name: string }[];
  locale: Locale;
}) {
  if (campaigns.length === 0) return null;
  const t = guestMessages[locale].shop;
  const ct = couponMessages[locale];
  return (
    <section aria-label={t.newsHeading}>
      <h2 className="g-h2">{t.newsHeading}</h2>
      <div className="mt-3.5 space-y-3">
        <HomeCoverVisual shops={shops} locale={locale} variant="notice" />
        <ul className="space-y-2">
          {campaigns.map((campaign) => (
            <li key={campaign.id}>
              <Link
                href={localizedPath("/coupons", locale)}
                className="flex items-center justify-between gap-3 rounded-md border border-line bg-surface px-4 py-3 hover:border-accent/50"
              >
                <div className="min-w-0 break-words">
                  <p className="font-bold">{campaign.title}</p>
                  <p className="text-xs text-muted">{ct.types[campaign.kind]}</p>
                </div>
                <time className="shrink-0 text-xs text-muted" dateTime={campaign.expires_at.toISOString()}>
                  {ct.bannerExpiry(noticeDate.format(campaign.expires_at))}
                </time>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
