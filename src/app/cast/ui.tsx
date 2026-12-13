import Link from "next/link";
import type { ReactNode } from "react";
import { SignedInBar } from "@/components/SignedInBar";
import type { SessionUser } from "@/server/authz";
import { HTML_LANG, type Locale } from "@/i18n/config";
import { castMessages } from "@/i18n/messages/cast";
import { CastPwa } from "./CastPwa";

/** 女孩端共通外框：登录条（含语言切换） + 页签（今日 / 出勤 / 報酬 / プロフ） + 操作结果提示 */
export function CastFrame({
  user,
  locale,
  current,
  result,
  children,
}: {
  user: SessionUser;
  locale: Locale;
  current: "today" | "schedule" | "earnings" | "profile" | "diary";
  result?: { ok?: string; err?: string };
  children: ReactNode;
}) {
  const t = castMessages[locale];
  const tabs = [
    { key: "today", href: "/cast" },
    { key: "schedule", href: "/cast/schedule" },
    { key: "earnings", href: "/cast/earnings" },
    { key: "profile", href: "/cast/profile" },
    { key: "diary", href: "/cast/diary" },
  ] as const;
  return (
    <div lang={HTML_LANG[locale]} className="flex flex-1 flex-col">
      <SignedInBar user={user} area={t.area} locale={locale} />
      <nav className="sticky top-0 z-10 border-b bg-white">
        <ul className="mx-auto flex max-w-xl">
          {tabs.map((tab) => (
            <li key={tab.key} className="flex-1">
              <Link
                href={tab.href}
                aria-current={current === tab.key ? "page" : undefined}
                className={`block py-3 text-center text-sm ${
                  current === tab.key ? "border-b-2 border-accent font-bold text-accent" : "text-gray-600"
                }`}
              >
                {t.tabs[tab.key]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <main className="mx-auto w-full max-w-xl flex-1 space-y-6 px-4 py-5">
        {user.castId && <CastPwa castId={user.castId} lang={HTML_LANG[locale]} t={t.pwa} />}
        <ResultBanner locale={locale} result={result} />
        {children}
      </main>
    </div>
  );
}

function ResultBanner({ locale, result }: { locale: Locale; result?: { ok?: string; err?: string } }) {
  const t = castMessages[locale];
  if (result?.err) {
    return (
      <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
        {(t.err as Record<string, string>)[result.err] ?? t.errFallback}
      </p>
    );
  }
  const ok = result?.ok && (t.ok as Record<string, string>)[result.ok];
  if (ok) {
    return (
      <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">
        {ok}
      </p>
    );
  }
  return null;
}

/** searchParams から結果コードだけを取り出す（未知の値は無視） */
export function pickResult(sp: Record<string, string | string[] | undefined>): { ok?: string; err?: string } {
  const one = (v: string | string[] | undefined) => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : undefined);
  return { ok: one(sp.ok), err: one(sp.err) };
}

export function Badge({ tone, children }: { tone: "ouen" | "warn" | "muted" | "ok"; children: ReactNode }) {
  const cls = {
    ouen: "bg-sky-100 text-sky-800",
    warn: "bg-amber-100 text-amber-900",
    muted: "bg-gray-100 text-gray-600",
    ok: "bg-green-100 text-green-800",
  }[tone];
  return <span className={`ml-1 inline-block rounded px-1.5 py-0.5 text-xs ${cls}`}>{children}</span>;
}
