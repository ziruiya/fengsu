import Link from "next/link";
import type { ReactNode } from "react";
import { SignedInBar } from "@/components/SignedInBar";
import { canAccessSiteShop, CUSTOMER_ROLES, type Role, type SessionUser } from "@/server/authz";
import type { BookingStatus } from "@/server/booking/kernel";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import { HTML_LANG, type Locale } from "@/i18n/config";
import { adminErrorText, adminMessages, adminOkText } from "@/i18n/messages/admin";
import { l10n } from "@/i18n/content";

export type AdminTab =
  | "home"
  | "ledger"
  | "new"
  | "customers"
  | "dispatch"
  | "shifts"
  | "reports"
  | "backs"
  | "review"
  | "reviews"
  | "prices"
  | "coupons"
  | "casts"
  | "staff"
  | "settings"
  | "audit"
  | "data";

const MANAGERISH: readonly Role[] = ["manager", "hq", "finance"];
const EDITORS: readonly Role[] = ["manager", "hq"];

/**
 * 管理端全部功能区（单店化 B-2：原店铺画面 + 原 HQ 画面并入同一外框）。
 * roles：能看到这个标签的角色（单店全局判定；省略＝所有管理端角色）。
 */
const TABS: { key: AdminTab; path: string; roles?: readonly Role[] }[] = [
  { key: "home", path: "/admin" },
  { key: "ledger", path: "/admin/ledger" },
  { key: "new", path: "/admin/bookings/new" },
  { key: "customers", path: "/admin/customers", roles: CUSTOMER_ROLES },
  { key: "dispatch", path: "/admin/dispatch" },
  { key: "shifts", path: "/admin/shifts" },
  { key: "reports", path: "/admin/reports/daily" },
  { key: "backs", path: "/admin/backs" },
  { key: "review", path: "/admin/review", roles: EDITORS },
  { key: "reviews", path: "/admin/reviews", roles: ["hq"] },
  { key: "prices", path: "/admin/prices", roles: MANAGERISH },
  { key: "coupons", path: "/admin/coupons", roles: EDITORS },
  { key: "casts", path: "/admin/casts", roles: EDITORS },
  { key: "staff", path: "/admin/staff", roles: EDITORS },
  { key: "settings", path: "/admin/settings", roles: EDITORS },
  { key: "audit", path: "/admin/audit", roles: ["hq"] },
  { key: "data", path: "/admin/data", roles: ["hq", "finance"] },
];

/** 管理端共用外框：登录条 + 本店店名（无店铺切换器）+ 标签导航。 */
export function AdminShell({
  user,
  shop,
  active,
  locale,
  children,
}: {
  user: SessionUser;
  shop: { id: string; corporation_id: string; name: string; name_zh?: string | null };
  active: AdminTab;
  locale: Locale;
  children: ReactNode;
}) {
  const t = adminMessages[locale];
  const scope = { corporationId: shop.corporation_id };
  return (
    <>
      <SignedInBar user={user} area={t.area} locale={locale} />
      <div lang={HTML_LANG[locale]} className="flex flex-1 flex-col">
        <div className="border-b bg-white">
          <div className="mx-auto flex w-full max-w-6xl items-center gap-4 px-4 pt-3">
            <Link href="/admin" className="font-bold">
              {l10n(shop.name, shop.name_zh, locale)}
            </Link>
          </div>
          <nav className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4 text-sm">
            {TABS.filter((tab) => !tab.roles || canAccessSiteShop(user, scope, tab.roles)).map((tab) => (
              <Link
                key={tab.key}
                href={tab.path}
                aria-current={tab.key === active ? "page" : undefined}
                className={`border-b-2 px-3 py-2 whitespace-nowrap ${
                  tab.key === active ? "border-accent font-bold text-accent" : "border-transparent text-gray-600"
                }`}
              >
                {t.tabs[tab.key]}
              </Link>
            ))}
          </nav>
        </div>
        <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6">{children}</main>
      </div>
    </>
  );
}

/**
 * 操作结果提示。?ok= / ?err= 里只有码（见 src/i18n/messages/admin.ts），给 locale 时按当前语言查管理端词典：
 * 不认识的 ok 码不显示，不认识的 err 码显示通用文案。
 * 不给 locale 时 ok/err 视为调用方已按自己的词典解析好的文案（料金画面用 messages/prices.ts 的 flashText）。
 */
export function Flash({ ok: okIn, err: errIn, locale }: { ok?: string | null; err?: string | null; locale?: Locale }) {
  const t = locale ? adminMessages[locale] : null;
  const ok = okIn ? (t ? adminOkText(t, okIn) : okIn) : null;
  const err = errIn ? (t ? adminErrorText(t, errIn) : errIn) : null;
  if (!ok && !err) return null;
  return (
    <p
      role={err ? "alert" : "status"}
      className={`rounded border p-3 text-sm ${err ? "border-red-300 bg-red-50 text-red-800" : "border-green-300 bg-green-50 text-green-800"}`}
    >
      {err ?? ok}
    </p>
  );
}

export function Loading() {
  return <p className="p-4 text-sm">読み込み中… ／ 加载中…</p>;
}

export function StatusBadge({ label, tone }: { label: string; tone: "gray" | "amber" | "blue" | "green" | "red" | "purple" }) {
  const cls = {
    gray: "bg-gray-100 text-gray-700",
    amber: "bg-amber-100 text-amber-900",
    blue: "bg-sky-100 text-sky-900",
    green: "bg-green-100 text-green-900",
    red: "bg-red-100 text-red-900",
    purple: "bg-purple-100 text-purple-900",
  }[tone];
  return <span className={`inline-block rounded px-1.5 py-0.5 text-xs whitespace-nowrap ${cls}`}>{label}</span>;
}

export function statusTone(s: BookingStatus): "gray" | "amber" | "blue" | "green" | "red" | "purple" {
  switch (s) {
    case "hold_awaiting_call":
      return "amber";
    case "calling":
      return "purple";
    case "confirmed":
      return "green";
    case "dispatched":
    case "in_service":
      return "blue";
    case "completed":
      return "gray";
    case "expired_store_unhandled":
    case "no_show":
      return "red";
    default:
      return "gray";
  }
}

/** 预约时段：本营业日内只显示 30 小时制时刻，其他营业日前面加日期 */
export function TimeRange({
  from,
  to,
  today,
  cutoff,
  locale,
}: {
  from: Date;
  to: Date;
  today: string;
  cutoff: number;
  locale: Locale;
}) {
  const d = businessDateOf(from, cutoff);
  return (
    <>
      {d !== today && <span className="mr-1">{formatBusinessDateShort(d, locale)}</span>}
      {displayHourLabel(from, d)}〜{displayHourLabel(to, d)}
    </>
  );
}
