import Link from "next/link";
import { setLocaleAction } from "@/app/locale-actions";
import { HTML_LANG, LOCALE_LABELS, LOCALES, type Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";

/**
 * 管理端・女孩端・登录页用：按钮提交后写 Cookie 记住选择，回到当前页（无 JS 也能用）。
 * back 省略时回到 Referer 的页面。
 */
export function LanguageSwitcher({ locale, back, label }: { locale: Locale; back?: string; label?: string }) {
  return (
    <form action={setLocaleAction} className="inline-flex items-center gap-1 text-xs" aria-label={label}>
      {back && <input type="hidden" name="back" value={back} />}
      {LOCALES.map((l) => (
        <button
          key={l}
          type="submit"
          name="lang"
          value={l}
          lang={HTML_LANG[l]}
          aria-pressed={l === locale}
          disabled={l === locale}
          className={`rounded px-1.5 py-0.5 ${l === locale ? "bg-gray-800 text-white" : "border text-gray-700 underline-offset-2 hover:underline"}`}
        >
          {LOCALE_LABELS[l]}
        </button>
      ))}
    </form>
  );
}

/**
 * 客人端（公开页）用：普通链接指向另一语言的 URL（/zh 前缀），搜索引擎可跟随。
 * path 传「不带语言前缀」的路径，如 "/shop/komaki"。
 */
export function PublicLanguageLinks({ locale, path }: { locale: Locale; path: string }) {
  return (
    <nav className="inline-flex rounded-full border border-white/25 p-0.5 text-xs" aria-label="Language">
      {LOCALES.map((l) =>
        l === locale ? (
          <span key={l} lang={HTML_LANG[l]} aria-current="true" className="rounded-full bg-white px-2.5 py-1 font-bold text-ink">
            {LOCALE_LABELS[l]}
          </span>
        ) : (
          <Link
            key={l}
            href={localizedPath(path, l)}
            hrefLang={HTML_LANG[l]}
            lang={HTML_LANG[l]}
            className="rounded-full px-2.5 py-1 text-white/80 hover:text-white"
          >
            {LOCALE_LABELS[l]}
          </Link>
        ),
      )}
    </nav>
  );
}
