import Link from "next/link";
import { siteShop } from "@/server/guest/pages";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { PhoneIcon, ShopActionBar, telHref } from "@/components/guest/ui";
import type { Locale } from "@/i18n/config";

/**
 * 店铺共通头部（旧 shop/[slug]/layout の殻、単店化 A 档 2026-12-17 で各根パスページへ移設）：
 * 店名・エリア・業種の帯＋電話/出勤表の固定操作バー。店舗は本站の 1 店（siteShop）から取る。
 * band=false のとき帯を出さない（ホームは HomeCover の帯と重複するため操作バーのみ使う）。
 */
export async function ShopChrome({ locale, band = true }: { locale: Locale; band?: boolean }) {
  const shop = await siteShop(locale);
  if (!shop) return null;
  return (
    <>
      {band && (
        <header className="-mx-4 -mt-4 bg-gradient-to-b from-ink to-[#2c1f2b] px-4 pt-4 pb-5 text-white">
          <p className="text-xs text-white/65">
            {shop.prefecture}
            {shop.city}
            <span className="mx-1.5 text-gold" aria-hidden="true">
              ／
            </span>
            {shop.genre}
          </p>
          <p className="mt-0.5 font-display text-2xl font-bold tracking-wider">
            <Link href={localizedPath("/", locale)}>{shop.name}</Link>
          </p>
          <p className="mt-2 text-sm">
            <a
              href={telHref(shop.phone)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-3 py-1.5 font-bold tracking-wide tabular-nums"
            >
              <PhoneIcon />
              {shop.phone}
            </a>
          </p>
          {!shop.acceptingReservations && <p className="mt-3 rounded-lg bg-white/10 p-2.5 text-sm">{guestMessages[locale].shop.webStopped}</p>}
        </header>
      )}
      <ShopActionBar phone={shop.phone} locale={locale} />
    </>
  );
}
