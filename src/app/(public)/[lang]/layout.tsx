import Link from "next/link";
import { Suspense } from "react";
import { SmoothScroll } from "@/components/guest/SmoothScroll";
import { AgeGate } from "@/components/AgeGate";
import { HTML_LANG, LOCALES } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { memberMessages } from "@/i18n/messages/member";
import { guestMessages } from "@/i18n/messages/guest";
import { guestUiMessages } from "@/i18n/messages/guest-ui";
import { SITE_NAME, showDevBadge } from "@/lib/site";
import { localeOf } from "@/server/guest/locale";
import { PHONE_ONLY_MODE } from "@/lib/features";
// 店铺装修（一店一站：各店分支只改这两个文件，见 docs/shop-branches.md）
import { GUEST_THEME, guestFontVariables } from "./theme";
import "./theme.css";
import "./theme-nukihime.css";
import "./theme-yukihime.css";
import "./theme-lovejewelry.css";


/** 页面壳在构建时预渲染（日语单语言，URL 无前缀，见 docs/i18n.md） */
export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }));
}

export default async function PublicLayout({ children, params }: LayoutProps<"/[lang]">) {
  const locale = await localeOf(params);
  const m = guestMessages[locale];
  const t = m.layout;
  const ui = guestUiMessages[locale];
  return (
    <div lang={HTML_LANG[locale]} className={`guest ${GUEST_THEME.className} ${guestFontVariables} flex min-h-full flex-1 flex-col`}>
      <header className="sticky top-0 z-30 bg-ink text-white">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-3 px-4">
          <Link href={localizedPath("/", locale)} className="min-w-0 leading-tight">
            <span className="block truncate font-display text-lg font-bold tracking-wider">{SITE_NAME}</span>
            <span className="block truncate text-[10px] text-white/60">{ui.tagline}</span>
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            {showDevBadge() && (<span className="hidden rounded-full border border-gold/60 px-2 py-0.5 text-[10px] text-gold sm:inline">{t.devBadge}</span>)}
            {!PHONE_ONLY_MODE && (
              <Link href={localizedPath("/member/register", locale)} className="whitespace-nowrap text-xs text-white underline">
                {memberMessages[locale].register}
              </Link>
            )}
          </div>
        </div>
        <div className="h-px bg-gradient-to-r from-transparent via-gold/70 to-transparent" aria-hidden="true" />
        {showDevBadge() && (<p className="bg-gold/15 px-4 py-0.5 text-center text-[10px] text-gold sm:hidden">{t.devBadge}</p>)}
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-10">{children}</main>
      <footer className="bg-ink px-4 pt-6 pb-8 text-center text-xs text-white/70">
        <nav aria-label={ui.footerNav} className="mb-4 flex flex-wrap justify-center gap-x-5 gap-y-2">
          <Link href={localizedPath("/", locale)} className="py-1 text-white/90 underline">
            {m.nav.top}
          </Link>
          <Link href={localizedPath("/girls", locale)} className="py-1 text-white/90 underline">
            {m.nav.girls}
          </Link>
          <Link href={localizedPath("/schedule", locale)} className="py-1 text-white/90 underline">
            {m.nav.schedule}
          </Link>
          <Link href={localizedPath("/price", locale)} className="py-1 text-white/90 underline">
            {m.nav.price}
          </Link>
          <Link href={localizedPath("/coupons", locale)} className="py-1 text-white/90 underline">
            {m.nav.coupons}
          </Link>
          <Link href={localizedPath("/info", locale)} className="py-1 text-white/90 underline">
            {m.nav.info}
          </Link>
          {!PHONE_ONLY_MODE && (
            <>
              <Link href={localizedPath("/reservation", locale)} className="py-1 text-white/90 underline">
                {m.nav.lookup}
              </Link>
              <Link href={localizedPath("/member", locale)} className="py-1 text-white/90 underline">
                {memberMessages[locale].title}
              </Link>
              <Link href={localizedPath("/member/register", locale)} className="py-1 text-white/90 underline">
                {memberMessages[locale].register}
              </Link>
            </>
          )}
          <Link href="/login" className="py-1 text-white/90 underline">
            店舗スタッフログイン
          </Link>
        </nav>
        <p className="mx-auto max-w-md border-t border-white/15 pt-4">{t.ageNotice}</p>
      </footer>
      <Suspense fallback={null}>
        <AgeGate locale={locale} />
      </Suspense>
      <SmoothScroll />
    </div>
  );
}
