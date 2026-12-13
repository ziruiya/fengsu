import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { businessDateOf, displayHourLabel, formatBusinessDateShort, formatTokyo } from "@/lib/time/tokyo";
import { AdminShell, Flash, Loading, StatusBadge, statusTone } from "@/components/admin/AdminShell";
import { shopScope } from "@/server/admin/ledger";
import { countTodayDispatches, getDispatchBoard, type DispatchBoardRow } from "@/server/admin/reports";
import { canAccessShop } from "@/server/authz";
import { readFlash } from "../flash";
import { completeAction, dispatchAction, startServiceAction } from "../bookings/[bookingId]/actions";
import { getLocale } from "@/i18n/server";
import { adminMessages, type AdminMessages } from "@/i18n/messages/admin";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].dispatch.heading };
}

const OVERRUN_MINUTES = 10;
const MINUTE_MS = 60_000;

export default function DispatchPage(props: PageProps<"/admin/shops/[shopId]/dispatch">) {
  return (
    <Suspense fallback={<Loading />}>
      <DispatchContent {...props} />
    </Suspense>
  );
}

async function DispatchContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/dispatch">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId);
  const locale = await getLocale();
  const t = adminMessages[locale];
  const D = t.dispatch;
  const { ok, err } = await readFlash(searchParams);
  const scope = shopScope(shop);
  const now = new Date();
  const today = businessDateOf(now, shop.day_cutoff_hour);
  const [board, todayTotal] = await Promise.all([
    getDispatchBoard(user, scope, today, locale),
    countTodayDispatches(user, scope, today),
  ]);
  const rows = board ?? [];
  const canOperate = canAccessShop(user, scope, ["staff", "manager"]);
  const base = `/admin/shops/${shop.id}`;
  const returnTo = `${base}/dispatch`;

  const waiting = rows.filter((r) => r.status === "confirmed");
  const dispatched = rows.filter((r) => r.status === "dispatched");
  const inService = rows.filter((r) => r.status === "in_service");
  const overdue = rows.filter((r) => dispatchAlerts(r, now.getTime()).length > 0).length;
  const hasCarryover = rows.some((r) => businessDateOf(r.startsAt, shop.day_cutoff_hour) < today);

  const hidden = (r: DispatchBoardRow) => (
    <>
      <input type="hidden" name="shopId" value={shop.id} />
      <input type="hidden" name="bookingId" value={r.id} />
      <input type="hidden" name="returnTo" value={returnTo} />
    </>
  );

  return (
    <AdminShell user={user} shop={shop} active="dispatch" locale={locale}>
      <Flash ok={ok} err={err} locale={locale} />
      <header>
        <h1 className="text-xl font-bold">{D.heading}</h1>
        <p className="mt-1 text-sm text-gray-600">{D.intro}</p>
      </header>
      <section className="rounded-lg border bg-gray-50 p-3">
        <p className="text-sm text-gray-600">{formatBusinessDateShort(today, locale)}</p>
        <dl className="mt-1 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <div className="flex items-baseline gap-2"><dt>{D.todayTotal}</dt><dd className="font-bold">{t.count(todayTotal ?? 0)}</dd></div>
          <div className="flex items-baseline gap-2"><dt>{D.activeCount}</dt><dd className="font-bold">{t.count(inService.length)}</dd></div>
          <div className={`flex items-baseline gap-2 ${overdue > 0 ? "font-bold text-red-700" : ""}`}>
            <dt>{D.overdueCount}</dt><dd className="font-bold">{t.count(overdue)}</dd>
          </div>
        </dl>
        {hasCarryover && <p className="mt-1 text-xs text-gray-600">{D.carryover}</p>}
      </section>

      <Lane
        title={D.waiting}
        note={D.waitingNote}
        rows={waiting}
        today={today}
        base={base}
        now={now.getTime()}
        t={t}
      >
        {(r) =>
          canOperate && (
            <form action={dispatchAction}>
              {hidden(r)}
              <button className="rounded bg-sky-700 px-3 py-1 text-xs font-bold text-white">{D.dispatch}</button>
            </form>
          )
        }
      </Lane>
      <Lane
        title={D.dispatched}
        note={D.dispatchedNote}
        rows={dispatched}
        today={today}
        base={base}
        now={now.getTime()}
        t={t}
      >
        {(r) =>
          canOperate && (
            <form action={startServiceAction}>
              {hidden(r)}
              <button className="rounded bg-sky-700 px-3 py-1 text-xs font-bold text-white">{D.start}</button>
            </form>
          )
        }
      </Lane>
      <Lane
        title={D.inService}
        note={D.inServiceNote}
        rows={inService}
        today={today}
        base={base}
        now={now.getTime()}
        t={t}
      >
        {(r) =>
          canOperate && (
            <form action={completeAction} className="flex items-center gap-1">
              {hidden(r)}
              <input type="hidden" name="date" value={today} />
              <input name="actualEnd" aria-label={D.actualEnd} placeholder={D.endPh} pattern="\d{1,2}:\d{2}" className="w-28 rounded border p-1 text-xs" />
              <button className="rounded bg-sky-700 px-3 py-1 text-xs font-bold text-white">{D.complete}</button>
            </form>
          )
        }
      </Lane>
      <p className="text-xs text-gray-500">{D.help}</p>
    </AdminShell>
  );
}

function dispatchAlerts(row: DispatchBoardRow, now: number) {
  const startDelay = now - row.startsAt.getTime();
  const endDelay = now - row.endsAt.getTime();
  const alerts: { kind: "behind" | "late"; minutes: number }[] = [];
  if (row.status === "confirmed" && startDelay > 0) {
    alerts.push({ kind: "behind", minutes: Math.max(1, Math.floor(startDelay / MINUTE_MS)) });
  }
  if (endDelay >= OVERRUN_MINUTES * MINUTE_MS) {
    alerts.push({ kind: "late", minutes: Math.floor(endDelay / MINUTE_MS) });
  }
  return alerts;
}

function Lane({
  title,
  note,
  rows,
  today,
  base,
  now,
  t,
  children,
}: {
  title: string;
  note: string;
  rows: DispatchBoardRow[];
  today: string;
  base: string;
  now: number;
  t: AdminMessages;
  children: (r: DispatchBoardRow) => ReactNode;
}) {
  const D = t.dispatch;
  return (
    <section>
      <h2 className="font-bold">
        {title} <span className="text-sm font-normal text-gray-600">{t.count(rows.length)}</span>
      </h2>
      <p className="mb-2 text-sm text-gray-600">{note}</p>
      {rows.length === 0 ? (
        <p className="rounded border border-dashed p-3 text-sm text-gray-600">{t.none}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const alerts = dispatchAlerts(r, now);
            return (
              <li
                key={r.id}
                className={`grid items-center gap-4 rounded-lg border p-4 text-sm lg:grid-cols-[minmax(8rem,1fr)_minmax(18rem,3fr)_auto] ${alerts.length ? "border-red-300 bg-red-50" : "bg-white"}`}
              >
                <div className="min-w-0 space-y-1">
                  <h3 className="wrap-break-word text-base font-bold">{r.castName}</h3>
                  <Link href={`${base}/bookings/${r.id}`} className="text-accent underline">
                    No.{r.bookingNo}
                  </Link>
                  <div className="flex flex-wrap gap-1">
                    <StatusBadge label={title} tone={statusTone(r.status)} />
                    {r.isOuen && <StatusBadge label={t.ouen} tone="blue" />}
                    {alerts.map(({ kind, minutes }) => (
                      <StatusBadge key={kind} label={`${D[kind]} ${minutes}${D.minutes}`} tone="red" />
                    ))}
                  </div>
                </div>

                <div className="min-w-0 space-y-2">
                  <dl className="flex flex-wrap gap-x-5 gap-y-1">
                    <div>
                      <dt className="text-xs text-gray-600">{D.area}</dt>
                      <dd className="font-semibold">{r.areaName ?? D.missing}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-600">{D.destination}</dt>
                      <dd className="wrap-break-word font-semibold">
                        {r.venueKind ? t.booking.venueKinds[r.venueKind] : D.missing}
                        {r.venueKind === "hotel" && ` · ${r.venueName?.trim() || D.missingHotel}`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-600">{D.arrival}</dt>
                      <dd className="font-semibold tabular-nums">{displayHourLabel(r.startsAt, today)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-600">{D.end}</dt>
                      <dd className="font-semibold tabular-nums">{displayHourLabel(r.endsAt, today)}</dd>
                    </div>
                  </dl>
                  <Progress row={r} t={D} />
                  {alerts.some(({ kind }) => kind === "late") && r.nextBooking && (
                    <p className="text-xs text-red-800">
                      {D.next}{" "}
                      <Link href={`${base}/bookings/${r.nextBooking.id}`} className="underline">
                        No.{r.nextBooking.bookingNo}
                      </Link>{" "}
                      {displayHourLabel(r.nextBooking.startsAt, today)} {D.nextImpact}
                    </p>
                  )}
                </div>

                {children(r)}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Progress({ row, t }: { row: DispatchBoardRow; t: AdminMessages["dispatch"] }) {
  const steps = [
    { label: t.confirmedStep, status: "confirmed", at: row.confirmedAt },
    { label: t.dispatchedStep, status: "dispatched", at: row.dispatchedAt },
    { label: t.serviceStep, status: "in_service", at: row.serviceStartedAt },
    { label: t.endStep, status: "completed", at: null },
  ];

  return (
    <ol className="grid grid-cols-4 gap-1 text-xs">
      {steps.map(({ label, status, at }) => (
        <li
          key={status}
          aria-current={row.status === status ? "step" : undefined}
          className={`border-t-4 pt-1 ${at ? "border-sky-700 text-sky-900" : "border-gray-300 text-gray-600"} ${row.status === status ? "font-bold" : ""}`}
        >
          <span className="block">{label}</span>
          {at && <time className="tabular-nums" dateTime={at.toISOString()}>{formatTokyo(at)}</time>}
        </li>
      ))}
    </ol>
  );
}
