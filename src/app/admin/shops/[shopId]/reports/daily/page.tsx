import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { addDays, businessDateOf, formatBusinessDateShort } from "@/lib/time/tokyo";
import { yen } from "@/lib/format";
import { AdminShell, Loading, StatusBadge } from "@/components/admin/AdminShell";
import { shopScope } from "@/server/admin/ledger";
import { getDailyReport } from "@/server/admin/reports";
import { getOuenOutReport } from "@/server/dispatch/settlement";
import type { LineKind, NominationCode } from "@/server/pricing/engine";
import type { BookingChannel, BookingStatus } from "@/server/booking/kernel";
import { getLocale } from "@/i18n/server";
import { adminMessages } from "@/i18n/messages/admin";
import { settlementMessages } from "@/i18n/messages/settlement";
import { getPaymentSummary } from "@/server/settlement/payments";
import { canViewBacks } from "@/server/settlement/backs";
import { PaymentSummaryTable } from "@/components/admin/PaymentSummaryTable";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].titles.daily };
}

export default function DailyReportPage(props: PageProps<"/admin/shops/[shopId]/reports/daily">) {
  return (
    <Suspense fallback={<Loading />}>
      <DailyReportContent {...props} />
    </Suspense>
  );
}

async function DailyReportContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/reports/daily">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId);
  const locale = await getLocale();
  const t = adminMessages[locale];
  const R = t.daily;
  const money = (n: number) => yen(n, locale);
  const sp = await searchParams;
  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const scope = shopScope(shop);
  const [r, ouenOut, pay] = await Promise.all([
    getDailyReport(user, scope, date, locale),
    getOuenOutReport(user, scope, date, date),
    getPaymentSummary(user, scope, date),
  ]);
  if (!r) return null;
  const base = `/admin/shops/${shop.id}/reports/daily`;

  return (
    <AdminShell user={user} shop={shop} active="reports" locale={locale}>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">
          {R.heading} {formatBusinessDateShort(date, locale)}
        </h1>
        <Link href={`${base}?date=${addDays(date, -1)}`} className="text-sm underline">
          {R.prev}
        </Link>
        {date < today && (
          <Link href={`${base}?date=${addDays(date, 1)}`} className="text-sm underline">
            {R.next}
          </Link>
        )}
        <form method="get" className="ml-auto text-sm">
          <input type="date" name="date" defaultValue={date} className="rounded border p-1" />
          <button className="ml-1 rounded border px-2 py-1">{R.show}</button>
        </form>
      </div>
      <p className="text-xs text-gray-500">{R.scope}</p>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label={R.revenue} value={money(r.revenueYen)} />
        <Tile label={R.completed} value={t.units(r.completed)} />
        <Tile label={R.average} value={r.averageYen === null ? t.dash : money(r.averageYen)} />
        <Tile label={R.received} value={money(r.receivedYen - r.refundedYen)} />
        <Tile label={R.unpaid} value={R.unpaidValue(money(r.unpaidYen), r.unpaidBookings)} warn={r.unpaidBookings > 0} />
        <Tile label={R.refunded} value={money(r.refundedYen)} />
        <Tile label={R.ouenIn} value={t.units(r.ouenIn)} />
        <Tile label={R.open} value={t.count(r.open)} />
      </section>

      {pay && <PaymentSummaryTable summary={pay} locale={locale} />}

      <div className="grid gap-4 md:grid-cols-2">
        <Table title={R.byLine} head={[R.item, R.amount]} empty={t.none}>
          {(Object.keys(t.lineKind) as LineKind[])
            .filter((k) => r.byLineKind[k] !== undefined)
            .map((k) => (
              <tr key={k}>
                <td className="border p-2">{t.lineKind[k]}</td>
                <td className="border p-2 text-right">{money(r.byLineKind[k] as number)}</td>
              </tr>
            ))}
        </Table>
        <Table title={R.nominations} head={[R.kind, R.units]} empty={t.none}>
          {(Object.entries(r.nominations) as [NominationCode, number][]).map(([k, n]) => (
            <tr key={k}>
              <td className="border p-2">{t.nomination[k]}</td>
              <td className="border p-2 text-right">{n}</td>
            </tr>
          ))}
        </Table>
        <Table title={R.byCourse} head={[R.course, R.units, R.amount]} empty={t.none}>
          {r.byCourse.map((c) => (
            <tr key={c.label}>
              <td className="border p-2">{c.label}</td>
              <td className="border p-2 text-right">{c.count}</td>
              <td className="border p-2 text-right">{money(c.amountYen)}</td>
            </tr>
          ))}
        </Table>
        <Table title={R.byOption} head={[R.option, R.cases, R.amount]} empty={t.none}>
          {r.byOption.map((c) => (
            <tr key={c.label}>
              <td className="border p-2">{c.label}</td>
              <td className="border p-2 text-right">{c.count}</td>
              <td className="border p-2 text-right">{money(c.amountYen)}</td>
            </tr>
          ))}
        </Table>
        <Table title={R.channels} head={[R.channel, R.cases]} empty={t.none}>
          {(Object.entries(r.channels) as [BookingChannel, number][]).map(([k, n]) => (
            <tr key={k}>
              <td className="border p-2">{t.channel[k]}</td>
              <td className="border p-2 text-right">{n}</td>
            </tr>
          ))}
        </Table>
        <Table title={R.terminals} head={[R.kind, R.cases]} empty={t.none}>
          {(Object.entries(r.terminals) as [BookingStatus, number][]).map(([k, n]) => (
            <tr key={k}>
              <td className="border p-2">{t.status[k]}</td>
              <td className="border p-2 text-right">{n}</td>
            </tr>
          ))}
        </Table>
      </div>

      <Table title={R.byCast} head={[R.cast, R.units, R.nominated, R.revenue]} empty={t.none}>
        {r.byCast.map((c) => (
          <tr key={c.castId}>
            <td className="border p-2">
              {c.stageName} {c.isOuen && <StatusBadge label={t.ouen} tone="blue" />}
            </td>
            <td className="border p-2 text-right">{c.completed}</td>
            <td className="border p-2 text-right">{c.nominated}</td>
            <td className="border p-2 text-right">{money(c.revenueYen)}</td>
          </tr>
        ))}
      </Table>

      {r.backYen !== null && (
        <section className="rounded border p-4 text-sm">
          <h2 className="mb-1 font-bold">{R.back}</h2>
          <p>
            {R.backTotal(money(r.backYen))}
            {r.backPending ? <span className="ml-2 text-red-700">{R.backPending(r.backPending)}</span> : null}
          </p>
          <p className="text-xs text-gray-500">{R.backHelp}</p>
          {canViewBacks(user) && (
            <p className="mt-1">
              <Link href={`/admin/hq/backs?from=${date}&to=${date}`} className="underline">
                {settlementMessages[locale].backs.dailyLink}
              </Link>
            </p>
          )}
        </section>
      )}

      {ouenOut && ouenOut.length > 0 && (
        <Table title={R.ouenOut} head={[R.workingShop, R.shifts, R.people, R.bookings]} empty={t.none}>
          {ouenOut.map((o) => (
            <tr key={o.workingShopId}>
              <td className="border p-2">{o.workingShopName}</td>
              <td className="border p-2 text-right">{o.shifts}</td>
              <td className="border p-2 text-right">{o.casts}</td>
              <td className="border p-2 text-right">{o.bookings}</td>
            </tr>
          ))}
        </Table>
      )}
    </AdminShell>
  );
}

function Tile({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={`rounded border p-3 ${warn ? "border-amber-400 bg-amber-50" : ""}`}>
      <div className="text-xs text-gray-600">{label}</div>
      <div className="text-lg font-bold">{value}</div>
    </div>
  );
}

function Table({
  title,
  head,
  empty: emptyLabel,
  children,
}: {
  title: string;
  head: string[];
  empty: string;
  children: ReactNode;
}) {
  const rows = Array.isArray(children) ? children.flat() : [children];
  const empty = rows.filter(Boolean).length === 0;
  return (
    <section>
      <h2 className="mb-1 font-bold">{title}</h2>
      {empty ? (
        <p className="rounded border border-dashed p-3 text-sm text-gray-400">{emptyLabel}</p>
      ) : (
        <table className="w-full border-collapse text-sm">
          <thead className="bg-gray-50 text-xs text-gray-600">
            <tr>
              {head.map((h, i) => (
                <th key={h} className={`border p-2 ${i === 0 ? "text-left" : "text-right"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      )}
    </section>
  );
}
