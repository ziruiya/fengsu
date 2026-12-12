import Link from "next/link";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import { yen } from "@/lib/format";
import { AdminShell, Flash, Loading, StatusBadge, statusTone } from "@/components/admin/AdminShell";
import { LedgerAlarm } from "@/components/admin/LedgerAlarm";
import {
  CHANNEL_LABELS,
  PAYMENT_STATE_LABELS,
  STATUS_LABELS,
  getLedger,
  getLedgerFeed,
  shopScope,
  sweepExpiredHolds,
  type LedgerRow,
} from "@/server/admin/ledger";
import { readFlash } from "../flash";

export const metadata = { title: "予約台帳" };

export default function LedgerPage(props: PageProps<"/admin/shops/[shopId]/ledger">) {
  return (
    <Suspense fallback={<Loading />}>
      <LedgerContent {...props} />
    </Suspense>
  );
}

async function LedgerContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/ledger">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId);
  const { ok, err } = await readFlash(searchParams);
  await sweepExpiredHolds();
  const scope = shopScope(shop);
  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const [cols, feed] = await Promise.all([getLedger(user, scope, today), getLedgerFeed(user, scope, null)]);
  if (!cols || !feed) return null;
  const now = new Date().getTime();
  const base = `/admin/shops/${shop.id}`;

  return (
    <AdminShell user={user} shop={shop} active="ledger">
      <LedgerAlarm feedUrl={`${base}/ledger/feed`} initialCursor={feed.cursor} initialAwaiting={feed.awaiting} />
      <Flash ok={ok} err={err} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-bold">予約台帳 {formatBusinessDateShort(today)}</h1>
        <Link href={`${base}/bookings/new`} className="rounded bg-accent px-3 py-1.5 text-sm text-white">
          電話・来店で受付
        </Link>
      </div>

      <Column title="電話確認待ち" hint="確認期限の早い順。5分以内に1回目、10分以内に2回目の発信。" rows={cols.awaiting} base={base} today={today} now={now} cutoff={shop.day_cutoff_hour} showDeadline />
      <Column title="電話確認中" rows={cols.calling} base={base} today={today} now={now} cutoff={shop.day_cutoff_hour} showDeadline showClaim />
      <Column title="本日の確定予約" rows={cols.confirmedToday} base={base} today={today} now={now} cutoff={shop.day_cutoff_hour} />
      <Column title="派遣中・対応中" rows={cols.inProgress} base={base} today={today} now={now} cutoff={shop.day_cutoff_hour} />
      <Column title="精算待ち" rows={cols.unsettled} base={base} today={today} now={now} cutoff={shop.day_cutoff_hour} showPayment />
      <Column title="明日以降の確定予約" rows={cols.confirmedLater} base={base} today={today} now={now} cutoff={shop.day_cutoff_hour} />
      <Column title="本日終了・取消" rows={cols.endedToday} base={base} today={today} now={now} cutoff={shop.day_cutoff_hour} />
    </AdminShell>
  );
}

function Column({
  title,
  hint,
  rows,
  base,
  today,
  now,
  showDeadline,
  showClaim,
  showPayment,
  cutoff,
}: {
  title: string;
  hint?: string;
  rows: LedgerRow[];
  base: string;
  today: string;
  now: number;
  showDeadline?: boolean;
  showClaim?: boolean;
  showPayment?: boolean;
  cutoff: number;
}) {
  return (
    <section>
      <h2 className="mb-1 font-bold">
        {title} <span className="text-sm font-normal text-gray-500">{rows.length}件</span>
      </h2>
      {hint && <p className="mb-2 text-xs text-gray-500">{hint}</p>}
      {rows.length === 0 ? (
        <p className="rounded border border-dashed p-3 text-sm text-gray-400">なし</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-sm">
            <thead className="bg-gray-50 text-xs text-gray-600">
              <tr>
                <th className="border p-2 text-left">No.</th>
                <th className="border p-2 text-left">状態</th>
                <th className="border p-2 text-left">時間</th>
                <th className="border p-2 text-left">キャスト</th>
                <th className="border p-2 text-left">内容</th>
                <th className="border p-2 text-right">料金</th>
                <th className="border p-2 text-left">お客様</th>
                {showDeadline && <th className="border p-2 text-left">確認期限</th>}
                {showClaim && <th className="border p-2 text-left">担当</th>}
                {showPayment && <th className="border p-2 text-left">精算</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={rowTone(r, now)}>
                  <td className="border p-2">
                    <Link href={`${base}/bookings/${r.id}`} className="text-accent underline">
                      {r.bookingNo}
                    </Link>
                  </td>
                  <td className="border p-2">
                    <StatusBadge label={STATUS_LABELS[r.status]} tone={statusTone(r.status)} />{" "}
                    <StatusBadge label={CHANNEL_LABELS[r.channel]} tone="gray" />
                  </td>
                  <td className="border p-2 whitespace-nowrap">
                    <RowTime row={r} today={today} cutoff={cutoff} />
                  </td>
                  <td className="border p-2 whitespace-nowrap">
                    {r.castName}
                    {r.isOuen && <StatusBadge label="応援" tone="blue" />}
                  </td>
                  <td className="border p-2 text-xs">{r.summary}</td>
                  <td className="border p-2 text-right whitespace-nowrap">{yen(r.totalYen)}</td>
                  <td className="border p-2 whitespace-nowrap">
                    <span className="font-mono">{r.phoneMasked}</span>
                    {r.customerName && <span className="ml-1 text-xs text-gray-600">{r.customerName}</span>}
                  </td>
                  {showDeadline && (
                    <td className="border p-2 whitespace-nowrap">
                      <Deadline row={r} now={now} today={today} />
                    </td>
                  )}
                  {showClaim && <td className="border p-2 whitespace-nowrap">{r.claimedByName ?? "-"}</td>}
                  {showPayment && <td className="border p-2">{PAYMENT_STATE_LABELS[r.paymentState]}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}


function RowTime({ row, today, cutoff }: { row: LedgerRow; today: string; cutoff: number }) {
  const d = businessDateOf(row.startsAt, cutoff);
  return (
    <>
      {d !== today && <span className="mr-1">{formatBusinessDateShort(d)}</span>}
      {displayHourLabel(row.startsAt, d)}〜{displayHourLabel(row.endsAt, d)}
    </>
  );
}

function Deadline({ row, now, today }: { row: LedgerRow; now: number; today: string }) {
  if (!row.callDeadlineAt) return <>-</>;
  const left = Math.floor((row.callDeadlineAt.getTime() - now) / 60_000);
  const firstOverdue = row.status === "hold_awaiting_call" && row.firstCallDueAt && row.firstCallDueAt.getTime() < now;
  const secondOverdue = row.secondCallDueAt && row.secondCallDueAt.getTime() < now && row.callAttempts < 2;
  return (
    <span>
      {displayHourLabel(row.callDeadlineAt, today)}（残り{Math.max(left, 0)}分）
      {firstOverdue && <StatusBadge label="1回目未発信" tone="red" />}
      {!firstOverdue && secondOverdue && <StatusBadge label="2回目の発信時刻" tone="amber" />}
      <span className="ml-1 text-xs text-gray-500">発信{row.callAttempts}回</span>
    </span>
  );
}

function rowTone(r: LedgerRow, now: number): string {
  if (r.callDeadlineAt && r.callDeadlineAt.getTime() - now < 3 * 60_000) return "bg-red-50";
  if (r.status === "hold_awaiting_call" && r.firstCallDueAt && r.firstCallDueAt.getTime() < now) return "bg-amber-50";
  if (r.status === "in_service" && r.endsAt.getTime() + 10 * 60_000 < now) return "bg-red-50";
  return "";
}

