import { reviewMessages } from "@/i18n/messages/reviews";
import Link from "next/link";
import type { ReactNode } from "react";
import { SignedInBar } from "@/components/SignedInBar";
import { hasRole, type SessionUser } from "@/server/authz";
import { HTML_LANG, type Locale } from "@/i18n/config";
import { hqMessages } from "@/i18n/messages/hq";

export type HqTab = "reports" | "audit" | "data" | "reviews";

/** 本部画面（/admin/hq/*）的共用外框。页签只显示本人有权打开的画面。 */
export function HqShell({
  user,
  locale,
  active,
  children,
}: {
  user: SessionUser;
  locale: Locale;
  active: HqTab;
  children: ReactNode;
}) {
  const t = hqMessages[locale];
  const tabs: { key: HqTab; href: string; show: boolean }[] = [
    { key: "reports", href: "/admin/hq/reports", show: hasRole(user, ["hq", "finance"]) },
    { key: "reviews", href: "/admin/hq/reviews", show: hasRole(user, ["hq"]) },
    { key: "audit", href: "/admin/hq/audit", show: hasRole(user, ["hq"]) },
    { key: "data", href: "/admin/hq/data", show: hasRole(user, ["hq", "finance"]) },
  ];
  return (
    <div lang={HTML_LANG[locale]} className="flex flex-1 flex-col">
      <SignedInBar user={user} area={t.area} locale={locale} />
      <div className="border-b bg-white">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-4 px-4 pt-3">
          <Link href="/admin" className="text-xs text-gray-500 underline">
            {t.back}
          </Link>
        </div>
        <nav className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4 text-sm">
          {tabs
            .filter((x) => x.show)
            .map((x) => (
              <Link
                key={x.key}
                href={x.href}
                aria-current={x.key === active ? "page" : undefined}
                className={`border-b-2 px-3 py-2 whitespace-nowrap ${
                  x.key === active ? "border-accent font-bold text-accent" : "border-transparent text-gray-600"
                }`}
              >
                {x.key === "reviews" ? reviewMessages[locale].hqReview : t.nav[x.key]}
              </Link>
            ))}
        </nav>
      </div>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6">{children}</main>
    </div>
  );
}
