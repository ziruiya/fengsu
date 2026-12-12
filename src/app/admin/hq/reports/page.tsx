import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { Loading } from "@/components/admin/AdminShell";
import { HqShell } from "@/components/admin/HqShell";
import { addDays, businessDateOf } from "@/lib/time/tokyo";
import { getLocale } from "@/i18n/server";
import { hqMessages } from "@/i18n/messages/hq";
import { commonMessages } from "@/i18n/messages/common";
import { l10n } from "@/i18n/content";
import {
  canExportInterShopReport,
  canViewInterShopReport,
  getInterShopReport,
  validRange,
} from "@/server/dispatch/inter-shop-report";

export async function generateMetadata() {
  return { title: hqMessages[await getLocale()].nav.reports };
}

export default function InterShopReportPage(props: PageProps<"/admin/hq/reports">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/admin/hq/reports">) {
  const user = await requireAdmin("/admin/hq/reports");
  if (!canViewInterShopReport(user)) notFound();
  const locale = await getLocale();
  const t = hqMessages[locale];
  const tr = t.reports;
  const yen = commonMessages[locale].yen;
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  const monthStart = `${today.slice(0, 8)}01`;
  let from = typeof sp.from === "string" ? sp.from : monthStart;
  let to = typeof sp.to === "string" ? sp.to : today;
  const invalid = !validRange(from, to);
  if (invalid) {
    from = monthStart;
    to = today;
  }
  const r = (await getInterShopReport(user, from, to))!;
  const name = new Map(r.shops.map((s) => [s.id, l10n(s.name, s.nameZh, locale)]));
  const cell = (home: string, working: string) => r.rows.find((x) => x.homeShopId === home && x.workingShopId === working);
  const ouenRows = r.rows.filter((x) => x.isOuen);

  return (
    <HqShell user={user} locale={locale} active="reports">
      <h1 className="text-xl font-bold">{tr.title}</h1>
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <label>
          {t.from}
          <input type="date" name="from" defaultValue={from} className="ml-1 rounded border p-1" />
        </label>
        <label>
          {t.to}
          <input type="date" name="to" defaultValue={to} className="ml-1 rounded border p-1" />
        </label>
        <button className="rounded border px-3 py-1">{t.show}</button>
        <Link href={`/admin/hq/reports?from=${addDays(today, -6)}&to=${today}`} className="underline">
          {tr.last7}
        </Link>
        <Link href={`/admin/hq/reports?from=${monthStart}&to=${today}`} className="underline">
          {tr.thisMonth}
        </Link>
      </form>
      {invalid && (
        <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm">
          {tr.invalid}
        </p>
      )}

      <section className="grid gap-3 sm:grid-cols-4">
        <Stat label={tr.ouenBookings} value={tr.count(r.totals.ouenBookings)} />
        <Stat label={tr.ouenRevenue} value={yen(r.totals.ouenRevenueYen)} />
        <Stat label={tr.ouenBack} value={yen(r.totals.ouenBackYen)} />
        <Stat label={tr.ouenShifts} value={tr.times(r.totals.ouenShifts)} />
      </section>

      <section>
        <h2 className="mb-2 font-bold">{tr.matrix}</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full border text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="border p-2 text-left">{tr.corner}</th>
                {r.shops.map((s) => (
                  <th key={s.id} className="border p-2 text-right">
                    {name.get(s.id)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.shops.map((h) => (
                <tr key={h.id}>
                  <th className="border p-2 text-left font-normal">{name.get(h.id)}</th>
                  {r.shops.map((w) => {
                    const c = cell(h.id, w.id);
                    return (
                      <td key={w.id} className={`border p-2 text-right ${h.id === w.id ? "bg-gray-50 text-gray-500" : ""}`}>
                        {c && (c.bookings !== 0 || c.revenueYen !== 0) ? (
                          <>
                            <div>{yen(c.revenueYen)}</div>
                            <div className="text-xs text-gray-500">{tr.cellSub(c.bookings, yen(c.backYen))}</div>
                          </>
                        ) : (
                          "-"
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-gray-500">{tr.matrixNote}</p>
      </section>

      <section>
        <h2 className="mb-2 font-bold">{tr.detail}</h2>
        {ouenRows.length === 0 ? (
          <p className="text-sm text-gray-500">{tr.none}</p>
        ) : (
          <table className="min-w-full border text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="border p-2 text-left">{tr.col.home}</th>
                <th className="border p-2 text-left">{tr.col.working}</th>
                <th className="border p-2 text-right">{tr.col.attendance}</th>
                <th className="border p-2 text-right">{tr.col.bookings}</th>
                <th className="border p-2 text-right">{tr.col.revenue}</th>
                <th className="border p-2 text-right">{tr.col.back}</th>
              </tr>
            </thead>
            <tbody>
              {ouenRows.map((x) => (
                <tr key={`${x.homeShopId}:${x.workingShopId}`}>
                  <td className="border p-2">{name.get(x.homeShopId)}</td>
                  <td className="border p-2">{name.get(x.workingShopId)}</td>
                  <td className="border p-2 text-right">{tr.attendance(x.ouenShifts, x.ouenCasts)}</td>
                  <td className="border p-2 text-right">{tr.count(x.bookings)}</td>
                  <td className="border p-2 text-right">{yen(x.revenueYen)}</td>
                  <td className="border p-2 text-right">{yen(x.backYen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {canExportInterShopReport(user) ? (
        <form method="post" action="/admin/hq/reports/export" className="text-sm">
          <input type="hidden" name="from" value={from} />
          <input type="hidden" name="to" value={to} />
          <button className="rounded border px-3 py-1">{tr.csv}</button>
        </form>
      ) : (
        <p className="text-xs text-gray-500">{tr.csvFinanceOnly}</p>
      )}
    </HqShell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border p-3">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-lg font-bold">{value}</div>
    </div>
  );
}
