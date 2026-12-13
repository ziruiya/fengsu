import Link from "next/link";
import { Suspense } from "react";
import { headers } from "next/headers";
import { Noto_Serif_SC, Shippori_Mincho, Zen_Old_Mincho } from "next/font/google";
import { SmoothScroll } from "@/components/guest/SmoothScroll";
import { AgeGate } from "@/components/AgeGate";
import { PublicLanguageLinks } from "@/components/LanguageSwitcher";
import { HTML_LANG, LOCALES, type Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { memberMessages } from "@/i18n/messages/member";
import { guestMessages } from "@/i18n/messages/guest";
import { guestUiMessages } from "@/i18n/messages/guest-ui";
import { localeOf, PUBLIC_PATH_HEADER } from "@/server/guest/locale";

// 标题用明朝体（日文 Shippori Mincho／中文 Noto Serif SC）；构建时自托管，不向第三方发请求。
// CJK 字体按 unicode-range 分片，只下载页面用到的字，故不预加载。
const mincho = Shippori_Mincho({ weight: ["600", "700"], subsets: ["latin"], variable: "--font-mincho", preload: false, display: "swap" });
const serifSc = Noto_Serif_SC({ weight: ["600", "700"], subsets: ["latin"], variable: "--font-serif-sc", preload: false, display: "swap" });
// 特大ディスプレイ見出し用（店舗ヒーローの店名タイポ等）。通常見出しは Shippori のまま。
const zenMincho = Zen_Old_Mincho({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-zen", preload: false, display: "swap" });

/** 两种语言的页面壳都在构建时预渲染（/ 与 /zh 各一套 URL，见 docs/i18n.md §4） */
export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }));
}

export default async function PublicLayout({ children, params }: LayoutProps<"/[lang]">) {
  const locale = await localeOf(params);
  const m = guestMessages[locale];
  const t = m.layout;
  const ui = guestUiMessages[locale];
  return (
    <div lang={HTML_LANG[locale]} className={`guest ${mincho.variable} ${serifSc.variable} ${zenMincho.variable} flex min-h-full flex-1 flex-col`}>
      <header className="sticky top-0 z-30 bg-ink text-white">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-3 px-4">
          <Link href={localizedPath("/", locale)} className="min-w-0 leading-tight">
            <span className="block truncate font-display text-lg font-bold tracking-wider">{t.brand}</span>
            <span className="block truncate text-[10px] text-white/60">{ui.tagline}</span>
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden rounded-full border border-gold/60 px-2 py-0.5 text-[10px] text-gold sm:inline">{t.devBadge}</span>
            <Link href={localizedPath("/member/register", locale)} className="whitespace-nowrap text-xs text-white underline">
              {memberMessages[locale].register}
            </Link>
            <Suspense fallback={null}>
              <LanguageLinks locale={locale} />
            </Suspense>
          </div>
        </div>
        <div className="h-px bg-gradient-to-r from-transparent via-gold/70 to-transparent" aria-hidden="true" />
        <p className="bg-gold/15 px-4 py-0.5 text-center text-[10px] text-gold sm:hidden">{t.devBadge}</p>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-4 pb-10">{children}</main>
      <footer className="bg-ink px-4 pt-6 pb-8 text-center text-xs text-white/70">
        <nav aria-label={ui.footerNav} className="mb-4 flex flex-wrap justify-center gap-x-5 gap-y-2">
          <Link href={localizedPath("/", locale)} className="py-1 text-white/90 underline">
            {m.nav.shops}
          </Link>
          <Link href={localizedPath("/reservation", locale)} className="py-1 text-white/90 underline">
            {m.nav.lookup}
          </Link>
          <Link href={localizedPath("/member", locale)} className="py-1 text-white/90 underline">
            {memberMessages[locale].title}
          </Link>
          <Link href={localizedPath("/member/register", locale)} className="py-1 text-white/90 underline">
            {memberMessages[locale].register}
          </Link>
          <Link href="/login" className="py-1 text-white/90 underline">
            {locale === "ja" ? "店舗スタッフログイン" : "店铺员工登录"}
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

/** 指向同一页另一种语言的普通链接（保留 query）；路径由 proxy 写入请求头 */
async function LanguageLinks({ locale }: { locale: Locale }) {
  const path = (await headers()).get(PUBLIC_PATH_HEADER) ?? "/";
  return <PublicLanguageLinks locale={locale} path={path} />;
}
