import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { SignedInBar } from "@/components/SignedInBar";
import { Loading } from "@/components/admin/AdminShell";
import { yen } from "@/lib/format";
import { addDays, businessDateOf } from "@/lib/time/tokyo";
import {
  canExportInterShopReport,
  canViewInterShopReport,
  getInterShopReport,
  validRange,
  type InterShopRow,
} from "@/server/dispatch/inter-shop-report";

export const metadata = { title: "店舗間精算レポート" };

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
  const name = new Map(r.shops.map((s) => [s.id, s.name]));
  const cell = (home: string, working: string) => r.rows.find((x) => x.homeShopId === home && x.workingShopId === working);
  const ouenRows = r.rows.filter((x) => x.isOuen);

  return (
    <>
      <SignedInBar user={user} area="管理画面" />
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6">
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/admin" className="text-xs text-gray-500 underline">
            担当店舗
          </Link>
          <h1 className="text-xl font-bold">店舗間精算レポート（所属店 × 勤務店）</h1>
        </div>
        <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            開始
            <input type="date" name="from" defaultValue={from} className="ml-1 rounded border p-1" />
          </label>
          <label>
            終了
            <input type="date" name="to" defaultValue={to} className="ml-1 rounded border p-1" />
          </label>
          <button className="rounded border px-3 py-1">表示</button>
          <Link href={`/admin/hq/reports?from=${addDays(today, -6)}&to=${today}`} className="underline">
            直近7日
          </Link>
          <Link href={`/admin/hq/reports?from=${monthStart}&to=${today}`} className="underline">
            今月
          </Link>
        </form>
        {invalid && (
          <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm">
            期間が正しくないため今月を表示しています（最長 1 年）。
          </p>
        )}

        <section className="grid gap-3 sm:grid-cols-4">
          <Stat label="応援 件数" value={`${r.totals.ouenBookings}件`} />
          <Stat label="応援 売上（勤務店計上）" value={yen(r.totals.ouenRevenueYen)} />
          <Stat label="応援 バック" value={yen(r.totals.ouenBackYen)} />
          <Stat label="応援 出勤" value={`${r.totals.ouenShifts}回`} />
        </section>

        <section>
          <h2 className="mb-2 font-bold">売上マトリクス（行＝所属店、列＝勤務店）</h2>
          <div className="overflow-x-auto">
            <table className="min-w-full border text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="border p-2 text-left">所属店 ＼ 勤務店</th>
                  {r.shops.map((s) => (
                    <th key={s.id} className="border p-2 text-right">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.shops.map((h) => (
                  <tr key={h.id}>
                    <th className="border p-2 text-left font-normal">{h.name}</th>
                    {r.shops.map((w) => {
                      const c = cell(h.id, w.id);
                      return (
                        <td key={w.id} className={`border p-2 text-right ${h.id === w.id ? "bg-gray-50 text-gray-500" : ""}`}>
                          {c && (c.bookings !== 0 || c.revenueYen !== 0) ? (
                            <>
                              <div>{yen(c.revenueYen)}</div>
                              <div className="text-xs text-gray-500">
                                {c.bookings}件・バック {yen(c.backYen)}
                              </div>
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
          <p className="mt-1 text-xs text-gray-500">
            売上は勤務店に計上（完了時の精算記録、取消の反対仕訳を含む）。灰色のマスは自店勤務。店舗間で実際に精算するかは未定（データのみ保持）。
          </p>
        </section>

        <section>
          <h2 className="mb-2 font-bold">応援明細</h2>
          {ouenRows.length === 0 ? (
            <p className="text-sm text-gray-500">この期間の応援はありません。</p>
          ) : (
            <table className="min-w-full border text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="border p-2 text-left">所属店</th>
                  <th className="border p-2 text-left">勤務店</th>
                  <th className="border p-2 text-right">出勤（回／人）</th>
                  <th className="border p-2 text-right">件数</th>
                  <th className="border p-2 text-right">売上</th>
                  <th className="border p-2 text-right">バック</th>
                </tr>
              </thead>
              <tbody>
                {ouenRows.map((x: InterShopRow) => (
                  <tr key={`${x.homeShopId}:${x.workingShopId}`}>
                    <td className="border p-2">{name.get(x.homeShopId)}</td>
                    <td className="border p-2">{name.get(x.workingShopId)}</td>
                    <td className="border p-2 text-right">
                      {x.ouenShifts}回／{x.ouenCasts}人
                    </td>
                    <td className="border p-2 text-right">{x.bookings}件</td>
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
            <button className="rounded border px-3 py-1">CSV 出力（記録されます）</button>
          </form>
        ) : (
          <p className="text-xs text-gray-500">CSV 出力は経理権限のみ。</p>
        )}
      </main>
    </>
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
