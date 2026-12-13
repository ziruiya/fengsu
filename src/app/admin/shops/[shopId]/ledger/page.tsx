import { customerMessages } from "@/i18n/messages/customers";
import { WaitlistTask } from "./WaitlistTask";
import { listWaitlistTasks, waitlistTaskVersion } from "@/server/guest/waitlist";
import { reviewMessages } from "@/i18n/messages/reviews";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import { yen } from "@/lib/format";
import { AdminShell, Flash, Loading, StatusBadge, TimeRange, statusTone } from "@/components/admin/AdminShell";
import { LedgerAlarm } from "@/components/admin/LedgerAlarm";
import { getLedger, getLedgerFeed, shopScope, sweepExpiredHolds, type LedgerRow } from "@/server/admin/ledger";
import { readFlash } from "../flash";
import type { Locale } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { adminMessages, type AdminMessages } from "@/i18n/messages/admin";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].titles.ledger };
}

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
  const locale = await getLocale();
  const t = adminMessages[locale];
  const L = t.ledger;
  const { ok, err } = await readFlash(searchParams);
  await sweepExpiredHolds();
  const scope = shopScope(shop);
  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const [cols, feed, waitlist] = await Promise.all([getLedger(user, scope, today, locale), getLedgerFeed(user, scope, null), listWaitlistTasks(user, scope)]);
  if (!cols || !feed) return null;
  const now = new Date().getTime();
  const base = `/admin/shops/${shop.id}`;

  return (
    <AdminShell user={user} shop={shop} active="ledger" locale={locale}>
      <LedgerAlarm feedUrl={`${base}/ledger/feed`} initialCursor={feed.cursor} initialAwaiting={feed.awaiting} initialWaitlistVersion={waitlistTaskVersion(waitlist)} labels={t.alarm} />
      <Flash ok={ok} err={err} locale={locale} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-xl font-bold">
          {L.heading} {formatBusinessDateShort(today, locale)}
        </h1>
        <Link href={`${base}/bookings/new`} className="rounded bg-accent px-3 py-1.5 text-sm text-white">
          {L.newBooking}
        </Link>
      </div>

      {waitlist.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">{reviewMessages[locale].waitlistTasks}</h2>
          {waitlist.map((task) => <WaitlistTask key={task.id} shopId={shop.id} locale={locale} task={task} />)}
        </section>
      )}

      <Column
        title={L.awaiting}
        hint={L.awaitingHint}
        rows={cols.awaiting}
        base={base}
        today={today}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
        showDeadline
      />
      <Column
        title={L.calling}
        rows={cols.calling}
        base={base}
        today={today}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
        showDeadline
        showClaim
      />
      <Column
        title={L.confirmedToday}
        rows={cols.confirmedToday}
        base={base}
        today={today}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
      />
      <Column
        title={L.inProgress}
        rows={cols.inProgress}
        base={base}
        today={today}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
      />
      <Column
        title={L.unsettled}
        rows={cols.unsettled}
        base={base}
        today={today}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
        showPayment
      />
      <Column
        title={L.confirmedLater}
        rows={cols.confirmedLater}
        base={base}
        today={today}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
      />
      <Column
        title={L.endedToday}
        rows={cols.endedToday}
        base={base}
        today={today}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
      />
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
  t,
  locale,
}: {
  t: AdminMessages;
  locale: Locale;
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
        {title} <span className="text-sm font-normal text-gray-500">{t.count(rows.length)}</span>
      </h2>
      {hint && <p className="mb-2 text-xs text-gray-500">{hint}</p>}
      {rows.length === 0 ? (
        <p className="rounded border border-dashed p-3 text-sm text-gray-400">{t.none}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-sm">
            <thead className="bg-gray-50 text-xs text-gray-600">
              <tr>
                <th className="border p-2 text-left">{t.ledger.col.no}</th>
                <th className="border p-2 text-left">{t.ledger.col.status}</th>
                <th className="border p-2 text-left">{t.ledger.col.time}</th>
                <th className="border p-2 text-left">{t.ledger.col.cast}</th>
                <th className="border p-2 text-left">{t.ledger.col.content}</th>
                <th className="border p-2 text-right">{t.ledger.col.price}</th>
                <th className="border p-2 text-left">{t.ledger.col.customer}</th>
                {showDeadline && <th className="border p-2 text-left">{t.ledger.col.deadline}</th>}
                {showClaim && <th className="border p-2 text-left">{t.ledger.col.claim}</th>}
                {showPayment && <th className="border p-2 text-left">{t.ledger.col.payment}</th>}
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
                    <StatusBadge label={t.status[r.status]} tone={statusTone(r.status)} />{" "}
                    <StatusBadge label={t.channel[r.channel]} tone="gray" />{" "}
                    {r.isBlacklistedWebBooking && <StatusBadge label={customerMessages[locale].blacklist} tone="red" />}
                  </td>
                  <td className="border p-2 whitespace-nowrap">
                    <TimeRange from={r.startsAt} to={r.endsAt} today={today} cutoff={cutoff} locale={locale} />
                  </td>
                  <td className="border p-2 whitespace-nowrap">
                    {r.castName}
                    {r.isOuen && <StatusBadge label={t.ouen} tone="blue" />}
                  </td>
                  <td className="border p-2 text-xs">{r.summary}</td>
                  <td className="border p-2 text-right whitespace-nowrap">{yen(r.totalYen, locale)}</td>
                  <td className="border p-2 whitespace-nowrap">
                    <span className="font-mono">{r.phoneMasked}</span>
                    {r.customerName && <span className="ml-1 text-xs text-gray-600">{r.customerName}</span>}
                  </td>
                  {showDeadline && (
                    <td className="border p-2 whitespace-nowrap">
                      <Deadline row={r} now={now} today={today} t={t} />
                    </td>
                  )}
                  {showClaim && <td className="border p-2 whitespace-nowrap">{r.claimedByName ?? t.dash}</td>}
                  {showPayment && <td className="border p-2">{t.paymentState[r.paymentState]}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Deadline({ row, now, today, t }: { row: LedgerRow; now: number; today: string; t: AdminMessages }) {
  if (!row.callDeadlineAt) return <>{t.dash}</>;
  const left = Math.floor((row.callDeadlineAt.getTime() - now) / 60_000);
  const firstOverdue = row.status === "hold_awaiting_call" && row.firstCallDueAt && row.firstCallDueAt.getTime() < now;
  const secondOverdue = row.secondCallDueAt && row.secondCallDueAt.getTime() < now && row.callAttempts < 2;
  return (
    <span>
      {displayHourLabel(row.callDeadlineAt, today)}
      {t.ledger.left(Math.max(left, 0))}
      {firstOverdue && <StatusBadge label={t.ledger.firstOverdue} tone="red" />}
      {!firstOverdue && secondOverdue && <StatusBadge label={t.ledger.secondDue} tone="amber" />}
      <span className="ml-1 text-xs text-gray-500">{t.ledger.attempts(row.callAttempts)}</span>
    </span>
  );
}

function rowTone(r: LedgerRow, now: number): string {
  if (r.callDeadlineAt && r.callDeadlineAt.getTime() - now < 3 * 60_000) return "bg-red-50";
  if (r.status === "hold_awaiting_call" && r.firstCallDueAt && r.firstCallDueAt.getTime() < now) return "bg-amber-50";
  if (r.status === "in_service" && r.endsAt.getTime() + 10 * 60_000 < now) return "bg-red-50";
  return "";
}
