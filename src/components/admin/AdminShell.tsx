import Link from "next/link";
import type { ReactNode } from "react";
import { SignedInBar } from "@/components/SignedInBar";
import { hasRole, type SessionUser } from "@/server/authz";
import type { BookingStatus } from "@/server/booking/kernel";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";

export type AdminTab = "home" | "ledger" | "new" | "dispatch" | "shifts" | "reports" | "review" | "prices";

const TABS: { key: AdminTab; label: string; path: string; managerOnly?: boolean }[] = [
  { key: "home", label: "本日", path: "" },
  { key: "ledger", label: "予約台帳", path: "/ledger" },
  { key: "new", label: "電話・来店受付", path: "/bookings/new" },
  { key: "dispatch", label: "派遣・進行", path: "/dispatch" },
  { key: "shifts", label: "出勤管理", path: "/shifts" },
  { key: "reports", label: "日報", path: "/reports/daily" },
  { key: "review", label: "掲載審査", path: "/review", managerOnly: true },
  { key: "prices", label: "料金", path: "/prices", managerOnly: true },
];

/** 管理端店铺画面的共用外框：登录条 + 店名 + 标签导航。 */
export function AdminShell({
  user,
  shop,
  active,
  children,
}: {
  user: SessionUser;
  shop: { id: string; name: string };
  active: AdminTab;
  children: ReactNode;
}) {
  const isManagerish = hasRole(user, ["manager", "hq", "finance"]);
  return (
    <>
      <SignedInBar user={user} area="管理画面" />
      <div className="border-b bg-white">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-4 px-4 pt-3">
          <Link href="/admin" className="text-xs text-gray-500 underline">
            担当店舗
          </Link>
          <span className="font-bold">{shop.name}</span>
        </div>
        <nav className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4 text-sm">
          {TABS.filter((t) => !t.managerOnly || isManagerish).map((t) => (
            <Link
              key={t.key}
              href={`/admin/shops/${shop.id}${t.path}`}
              className={`border-b-2 px-3 py-2 whitespace-nowrap ${
                t.key === active ? "border-accent font-bold text-accent" : "border-transparent text-gray-600"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6">{children}</main>
    </>
  );
}

/** 操作结果提示（通过 ?ok= / ?err= 传递；只放固定文案，不放个人信息） */
export function Flash({ ok, err }: { ok?: string; err?: string }) {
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
  return <p className="p-4 text-sm">読み込み中…</p>;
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
export function TimeRange({ from, to, today, cutoff }: { from: Date; to: Date; today: string; cutoff: number }) {
  const d = businessDateOf(from, cutoff);
  return (
    <>
      {d !== today && <span className="mr-1">{formatBusinessDateShort(d)}</span>}
      {displayHourLabel(from, d)}〜{displayHourLabel(to, d)}
    </>
  );
}
