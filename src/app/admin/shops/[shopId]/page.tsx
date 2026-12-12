import Link from "next/link";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { BUSINESS_TYPE_LABELS, getShopWeekBoard } from "@/server/shops";
import { businessDateOf, displayHourLabel, formatBusinessDateShort, formatBusinessHours } from "@/lib/time/tokyo";
import { WeekBoard } from "@/components/WeekBoard";
import { AdminShell, Loading } from "@/components/admin/AdminShell";
import { getLedger, listMissedCallAlerts, shopScope, sweepExpiredHolds } from "@/server/admin/ledger";
import { listOpenFollowups, listPendingApprovals } from "@/server/dispatch/shifts";
import { canAccessShop } from "@/server/authz";
import { getPool } from "@/server/db";

export const metadata = { title: "店舗管理" };

export default function AdminShopPage(props: PageProps<"/admin/shops/[shopId]">) {
  return (
    <Suspense fallback={<Loading />}>
      <AdminShopContent {...props} />
    </Suspense>
  );
}

/** 今日看板：先处理的事（待拨、漏拨、待我店确认、受影响订单）置顶，下方是本周出勤。 */
async function AdminShopContent({ params }: PageProps<"/admin/shops/[shopId]">) {
  const { shopId } = await params;
  // 店铺隔离：无权访问的店直接 404
  const { user, shop } = await requireShopAccess(shopId);
  await sweepExpiredHolds();
  const scope = shopScope(shop);
  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const isManager = canAccessShop(user, scope, ["manager"]);
  const [board, cols, missed, approvals, followups] = await Promise.all([
    getShopWeekBoard(shop, today, 7, { publicOnly: false }),
    getLedger(user, scope, today),
    listMissedCallAlerts(user, scope),
    listPendingApprovals(getPool(), shop.id),
    listOpenFollowups(getPool(), shop.id),
  ]);
  const base = `/admin/shops/${shop.id}`;
  const now = new Date().getTime();
  const overrun = cols?.inProgress.filter((r) => r.status === "in_service" && r.endsAt.getTime() + 10 * 60_000 < now) ?? [];

  const tiles = [
    { label: "電話確認待ち", value: cols?.awaiting.length ?? 0, href: `${base}/ledger`, alert: (cols?.awaiting.length ?? 0) > 0 },
    { label: "電話確認中", value: cols?.calling.length ?? 0, href: `${base}/ledger` },
    { label: "本日の確定", value: cols?.confirmedToday.length ?? 0, href: `${base}/dispatch` },
    { label: "派遣中・対応中", value: cols?.inProgress.length ?? 0, href: `${base}/dispatch`, alert: overrun.length > 0 },
    { label: "精算待ち", value: cols?.unsettled.length ?? 0, href: `${base}/ledger`, alert: (cols?.unsettled.length ?? 0) > 0 },
    { label: "出勤の承認待ち", value: approvals.length, href: `${base}/shifts`, alert: isManager && approvals.length > 0 },
    { label: "お客様への連絡待ち", value: followups.length, href: `${base}/shifts#followups`, alert: followups.length > 0 },
  ];

  return (
    <AdminShell user={user} shop={shop} active="home">
      <header>
        <h1 className="text-xl font-bold">
          {shop.name} {formatBusinessDateShort(today)}
        </h1>
        <p className="text-sm text-gray-600">
          {BUSINESS_TYPE_LABELS[shop.business_type]}・営業 {formatBusinessHours(shop.open_minute, shop.close_minute)}
          ・ネット予約 {shop.accepting_reservations ? "受付中" : "停止中"}
        </p>
      </header>

      {missed && missed.length > 0 && (
        <section className="rounded border border-red-300 bg-red-50 p-3 text-sm">
          <h2 className="font-bold text-red-800">店舗未対応で期限切れ（店員の未発信）{missed.length}件</h2>
          <ul className="mt-1">
            {missed.map((m) => (
              <li key={m.bookingId}>
                <Link href={`${base}/bookings/${m.bookingId}`} className="underline">
                  No.{m.bookingNo}
                </Link>{" "}
                {m.castName}・{displayHourLabel(m.startsAt, businessDateOf(m.startsAt, shop.day_cutoff_hour))}〜
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className={`rounded border p-3 ${t.alert ? "border-amber-400 bg-amber-50" : ""}`}>
            <div className="text-xs text-gray-600">{t.label}</div>
            <div className="text-2xl font-bold">{t.value}</div>
          </Link>
        ))}
      </section>

      <section>
        <h2 className="mb-2 font-bold">出勤表（7日・申請中を含む）</h2>
        <WeekBoard dates={board.dates} casts={board.casts} showRequested />
      </section>
    </AdminShell>
  );
}
