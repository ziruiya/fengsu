import Link from "next/link";
import { Suspense } from "react";
import { headers } from "next/headers";
import { AgeGate } from "@/components/AgeGate";
import { PublicLanguageLinks } from "@/components/LanguageSwitcher";
import { HTML_LANG, LOCALES, type Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { localeOf, PUBLIC_PATH_HEADER } from "@/server/guest/locale";

/** 两种语言的页面壳都在构建时预渲染（/ 与 /zh 各一套 URL，见 docs/i18n.md §4） */
export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }));
}

export default async function PublicLayout({ children, params }: LayoutProps<"/[lang]">) {
  const locale = await localeOf(params);
  const t = guestMessages[locale].layout;
  return (
    <div lang={HTML_LANG[locale]} className="flex min-h-full flex-1 flex-col">
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <Link href={localizedPath("/", locale)} className="font-bold">
            {t.brand}
          </Link>
          <span className="ml-2 rounded bg-yellow-200 px-1 text-xs">{t.devBadge}</span>
        </div>
        <Suspense fallback={null}>
          <LanguageLinks locale={locale} />
        </Suspense>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">{children}</main>
      <footer className="border-t px-4 py-4 text-center text-xs text-gray-600">
        <p>{t.ageNotice}</p>
      </footer>
      <Suspense fallback={null}>
        <AgeGate locale={locale} />
      </Suspense>
    </div>
  );
}

/** 指向同一页另一种语言的普通链接（保留 query）；路径由 proxy 写入请求头 */
async function LanguageLinks({ locale }: { locale: Locale }) {
  const path = (await headers()).get(PUBLIC_PATH_HEADER) ?? "/";
  return <PublicLanguageLinks locale={locale} path={path} />;
}
