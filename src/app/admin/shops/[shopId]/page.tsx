import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { getShopWeekBoard } from "@/server/shops";
import { businessDateOf, displayHourLabel, formatBusinessDateShort, formatBusinessHours } from "@/lib/time/tokyo";
import { WeekBoard } from "@/components/WeekBoard";
import { AdminShell, Loading } from "@/components/admin/AdminShell";
import { getLedger, listMissedCallAlerts, shopScope, sweepExpiredHolds } from "@/server/admin/ledger";
import { listOpenFollowups, listPendingApprovals } from "@/server/dispatch/shifts";
import { canAccessShop } from "@/server/authz";
import { getPool } from "@/server/db";
import { getLocale } from "@/i18n/server";
import { adminMessages } from "@/i18n/messages/admin";
import { l10n } from "@/i18n/content";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].titles.home };
}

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
  const locale = await getLocale();
  const t = adminMessages[locale];
  const h = t.home.tiles;
  await sweepExpiredHolds();
  const scope = shopScope(shop);
  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const isManager = canAccessShop(user, scope, ["manager"]);
  const [board, cols, missed, approvals, followups] = await Promise.all([
    getShopWeekBoard(shop, today, 7, { publicOnly: false }),
    getLedger(user, scope, today, locale),
    listMissedCallAlerts(user, scope),
    listPendingApprovals(getPool(), shop.id),
    listOpenFollowups(getPool(), shop.id),
  ]);
  const base = `/admin/shops/${shop.id}`;
  const now = new Date().getTime();
  const overrun = cols?.inProgress.filter((r) => r.status === "in_service" && r.endsAt.getTime() + 10 * 60_000 < now) ?? [];

  const tiles = [
    { label: h.awaiting, value: cols?.awaiting.length ?? 0, href: `${base}/ledger`, alert: (cols?.awaiting.length ?? 0) > 0 },
    { label: h.calling, value: cols?.calling.length ?? 0, href: `${base}/ledger` },
    { label: h.confirmedToday, value: cols?.confirmedToday.length ?? 0, href: `${base}/dispatch` },
    { label: h.inProgress, value: cols?.inProgress.length ?? 0, href: `${base}/dispatch`, alert: overrun.length > 0 },
    { label: h.unsettled, value: cols?.unsettled.length ?? 0, href: `${base}/ledger`, alert: (cols?.unsettled.length ?? 0) > 0 },
    { label: h.approvals, value: approvals.length, href: `${base}/shifts`, alert: isManager && approvals.length > 0 },
    { label: h.followups, value: followups.length, href: `${base}/shifts#followups`, alert: followups.length > 0 },
  ];

  return (
    <AdminShell user={user} shop={shop} active="home" locale={locale}>
      <header>
        <h1 className="text-xl font-bold">
          {l10n(shop.name, shop.name_zh, locale)} {formatBusinessDateShort(today, locale)}
        </h1>
        <p className="text-sm text-gray-600">
          {[
            t.businessType[shop.business_type],
            t.home.hours(formatBusinessHours(shop.open_minute, shop.close_minute)),
            t.home.netBooking(shop.accepting_reservations),
          ].join(" ／ ")}
        </p>
      </header>

      {missed && missed.length > 0 && (
        <section className="rounded border border-red-300 bg-red-50 p-3 text-sm">
          <h2 className="font-bold text-red-800">{t.home.missed(missed.length)}</h2>
          <ul className="mt-1">
            {missed.map((m) => (
              <li key={m.bookingId}>
                <Link href={`${base}/bookings/${m.bookingId}`} className="underline">
                  No.{m.bookingNo}
                </Link>{" "}
                {m.castName} {displayHourLabel(m.startsAt, businessDateOf(m.startsAt, shop.day_cutoff_hour))}〜
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map((x) => (
          <Link key={x.label} href={x.href} className={`rounded border p-3 ${x.alert ? "border-amber-400 bg-amber-50" : ""}`}>
            <div className="text-xs text-gray-600">{x.label}</div>
            <div className="text-2xl font-bold">{x.value}</div>
          </Link>
        ))}
      </section>

      <section>
        <h2 className="mb-2 font-bold">{t.home.week}</h2>
        <WeekBoard dates={board.dates} casts={board.casts} showRequested locale={locale} />
      </section>
    </AdminShell>
  );
}
