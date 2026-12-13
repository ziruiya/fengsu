import Link from "next/link";
import type { ReactNode } from "react";
import { SignedInBar } from "@/components/SignedInBar";
import { canAccessShop, CUSTOMER_ROLES, type Role, type SessionUser } from "@/server/authz";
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
  | "review"
  | "prices"
  | "settings"
  | "casts"
  | "staff";

const MANAGERISH: readonly Role[] = ["manager", "hq", "finance"];
const EDITORS: readonly Role[] = ["manager", "hq"];

/** roles：能看到这个标签的角色（按本店判断；省略＝所有管理端角色） */
const TABS: { key: AdminTab; path: string; roles?: readonly Role[] }[] = [
  { key: "home", path: "" },
  { key: "ledger", path: "/ledger" },
  { key: "new", path: "/bookings/new" },
  { key: "customers", path: "/customers", roles: CUSTOMER_ROLES },
  { key: "dispatch", path: "/dispatch" },
  { key: "shifts", path: "/shifts" },
  { key: "reports", path: "/reports/daily" },
  { key: "review", path: "/review", roles: EDITORS },
  { key: "prices", path: "/prices", roles: MANAGERISH },
  { key: "settings", path: "/settings", roles: EDITORS },
  { key: "casts", path: "/casts", roles: EDITORS },
  { key: "staff", path: "/staff", roles: EDITORS },
];

/** 管理端店铺画面的共用外框：登录条 + 店名 + 标签导航。 */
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
  const scope = { id: shop.id, corporationId: shop.corporation_id };
  return (
    <>
      <SignedInBar user={user} area={t.area} locale={locale} />
      <div lang={HTML_LANG[locale]} className="flex flex-1 flex-col">
        <div className="border-b bg-white">
          <div className="mx-auto flex w-full max-w-6xl items-center gap-4 px-4 pt-3">
            <Link href="/admin" className="text-xs text-gray-500 underline">
              {t.myShops}
            </Link>
            <span className="font-bold">{l10n(shop.name, shop.name_zh, locale)}</span>
          </div>
          <nav className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4 text-sm">
            {TABS.filter((tab) => !tab.roles || canAccessShop(user, scope, tab.roles)).map((tab) => (
              <Link
                key={tab.key}
                href={`/admin/shops/${shop.id}${tab.path}`}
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
