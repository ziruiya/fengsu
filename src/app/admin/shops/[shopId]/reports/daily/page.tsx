import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { addDays, businessDateOf, formatBusinessDateShort } from "@/lib/time/tokyo";
import { yen } from "@/lib/format";
import { AdminShell, Loading, StatusBadge } from "@/components/admin/AdminShell";
import { CHANNEL_LABELS, STATUS_LABELS, shopScope } from "@/server/admin/ledger";
import { getDailyReport } from "@/server/admin/reports";
import { getOuenOutReport } from "@/server/dispatch/settlement";
import { NOMINATION_LABELS, type LineKind, type NominationCode } from "@/server/pricing/engine";
import type { BookingChannel, BookingStatus } from "@/server/booking/kernel";

export const metadata = { title: "日報" };

const LINE_LABELS: Record<LineKind, string> = {
  course: "コース",
  nomination: "指名料",
  cast_fee: "特別指名料",
  time_surcharge: "時間帯料金",
  option: "オプション",
  extension: "延長",
  area_fee: "交通費",
  admission_fee: "入会金",
};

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
  const sp = await searchParams;
  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const scope = shopScope(shop);
  const [r, ouenOut] = await Promise.all([getDailyReport(user, scope, date), getOuenOutReport(user, scope, date, date)]);
  if (!r) return null;
  const base = `/admin/shops/${shop.id}/reports/daily`;

  return (
    <AdminShell user={user} shop={shop} active="reports">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">日報 {formatBusinessDateShort(date)}</h1>
        <Link href={`${base}?date=${addDays(date, -1)}`} className="text-sm underline">
          ← 前日
        </Link>
        {date < today && (
          <Link href={`${base}?date=${addDays(date, 1)}`} className="text-sm underline">
            翌日 →
          </Link>
        )}
        <form method="get" className="ml-auto text-sm">
          <input type="date" name="date" defaultValue={date} className="rounded border p-1" />
          <button className="ml-1 rounded border px-2 py-1">表示</button>
        </form>
      </div>
      <p className="text-xs text-gray-500">
        営業日内に開始した当店（勤務店）の予約が対象。売上は対応完了の予約の確定料金（応援キャストの分も当店に計上）。
      </p>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="売上" value={yen(r.revenueYen)} />
        <Tile label="本数" value={`${r.completed}本`} />
        <Tile label="客単価" value={r.averageYen === null ? "-" : yen(r.averageYen)} />
        <Tile label="入金（返金差引）" value={yen(r.receivedYen - r.refundedYen)} />
        <Tile label="未収" value={`${yen(r.unpaidYen)}（${r.unpaidBookings}件）`} warn={r.unpaidBookings > 0} />
        <Tile label="返金" value={yen(r.refundedYen)} />
        <Tile label="応援キャストの本数" value={`${r.ouenIn}本`} />
        <Tile label="未完了（進行中・確定済）" value={`${r.open}件`} />
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Table title="売上の内訳" head={["項目", "金額"]}>
          {(Object.keys(LINE_LABELS) as LineKind[])
            .filter((k) => r.byLineKind[k] !== undefined)
            .map((k) => (
              <tr key={k}>
                <td className="border p-2">{LINE_LABELS[k]}</td>
                <td className="border p-2 text-right">{yen(r.byLineKind[k] as number)}</td>
              </tr>
            ))}
        </Table>
        <Table title="指名" head={["区分", "本数"]}>
          {(Object.entries(r.nominations) as [NominationCode, number][]).map(([k, n]) => (
            <tr key={k}>
              <td className="border p-2">{NOMINATION_LABELS[k]}</td>
              <td className="border p-2 text-right">{n}</td>
            </tr>
          ))}
        </Table>
        <Table title="コース別" head={["コース", "本数", "金額"]}>
          {r.byCourse.map((c) => (
            <tr key={c.label}>
              <td className="border p-2">{c.label}</td>
              <td className="border p-2 text-right">{c.count}</td>
              <td className="border p-2 text-right">{yen(c.amountYen)}</td>
            </tr>
          ))}
        </Table>
        <Table title="オプション別" head={["オプション", "件数", "金額"]}>
          {r.byOption.map((c) => (
            <tr key={c.label}>
              <td className="border p-2">{c.label}</td>
              <td className="border p-2 text-right">{c.count}</td>
              <td className="border p-2 text-right">{yen(c.amountYen)}</td>
            </tr>
          ))}
        </Table>
        <Table title="受付経路（当日開始の全予約）" head={["経路", "件数"]}>
          {(Object.entries(r.channels) as [BookingChannel, number][]).map(([k, n]) => (
            <tr key={k}>
              <td className="border p-2">{CHANNEL_LABELS[k]}</td>
              <td className="border p-2 text-right">{n}</td>
            </tr>
          ))}
        </Table>
        <Table title="取消・無断キャンセル等（理由別）" head={["区分", "件数"]}>
          {(Object.entries(r.terminals) as [BookingStatus, number][]).map(([k, n]) => (
            <tr key={k}>
              <td className="border p-2">{STATUS_LABELS[k]}</td>
              <td className="border p-2 text-right">{n}</td>
            </tr>
          ))}
        </Table>
      </div>

      <Table title="キャスト別" head={["キャスト", "本数", "うち指名", "売上"]}>
        {r.byCast.map((c) => (
          <tr key={c.castId}>
            <td className="border p-2">
              {c.stageName} {c.isOuen && <StatusBadge label="応援" tone="blue" />}
            </td>
            <td className="border p-2 text-right">{c.completed}</td>
            <td className="border p-2 text-right">{c.nominated}</td>
            <td className="border p-2 text-right">{yen(c.revenueYen)}</td>
          </tr>
        ))}
      </Table>

      {r.backYen !== null && (
        <section className="rounded border p-4 text-sm">
          <h2 className="mb-1 font-bold">バック（女性報酬）計上</h2>
          <p>
            合計 {yen(r.backYen)}
            {r.backPending ? <span className="ml-2 text-red-700">契約未登録で未計算 {r.backPending}件</span> : null}
          </p>
          <p className="text-xs text-gray-500">本人の契約で計算（応援でも所属店の契約のまま）。個人別明細は本人・本部・経理のみ閲覧できます。</p>
        </section>
      )}

      {ouenOut && ouenOut.length > 0 && (
        <Table title="当店所属キャストの他店応援" head={["勤務店", "出勤", "人数", "予約"]}>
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

function Table({ title, head, children }: { title: string; head: string[]; children: ReactNode }) {
  const rows = Array.isArray(children) ? children.flat() : [children];
  const empty = rows.filter(Boolean).length === 0;
  return (
    <section>
      <h2 className="mb-1 font-bold">{title}</h2>
      {empty ? (
        <p className="rounded border border-dashed p-3 text-sm text-gray-400">なし</p>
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
