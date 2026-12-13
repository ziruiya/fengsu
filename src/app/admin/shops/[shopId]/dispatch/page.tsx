import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { businessDateOf, displayHourLabel, formatBusinessDateShort, formatTokyo } from "@/lib/time/tokyo";
import { AdminShell, Flash, Loading, StatusBadge, TimeRange, statusTone } from "@/components/admin/AdminShell";
import { shopScope, sweepExpiredHolds } from "@/server/admin/ledger";
import { getDispatchBoard, type DispatchBoardRow } from "@/server/admin/reports";
import { canAccessShop } from "@/server/authz";
import { readFlash } from "../flash";
import { completeAction, dispatchAction, startServiceAction } from "../bookings/[bookingId]/actions";
import type { Locale } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { adminMessages, type AdminMessages } from "@/i18n/messages/admin";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].titles.dispatch };
}

const OVERRUN_MINUTES = 10;

export default function DispatchPage(props: PageProps<"/admin/shops/[shopId]/dispatch">) {
  return (
    <Suspense fallback={<Loading />}>
      <DispatchContent {...props} />
    </Suspense>
  );
}

/**
 * 派单与在途（计划书 §5.2）：確定待派 → 派遣中 → 対応中 → 完了。
 * 超过预计结束 10 分钟〔推测〕仍未完了的单标红，并提示同一女孩在本店的下一单（受影响后单）。
 * 预计结束≠已结束：不完了就不放开相邻枠（占用区间由内核保持）。
 */
async function DispatchContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/dispatch">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId);
  const locale = await getLocale();
  const t = adminMessages[locale];
  const D = t.dispatch;
  const { ok, err } = await readFlash(searchParams);
  await sweepExpiredHolds();
  const scope = shopScope(shop);
  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const rows = (await getDispatchBoard(user, scope, today, locale)) ?? [];
  const canOperate = canAccessShop(user, scope, ["staff", "manager"]);
  const now = new Date().getTime();
  const base = `/admin/shops/${shop.id}`;
  const returnTo = `${base}/dispatch`;

  const waiting = rows.filter((r) => r.status === "confirmed");
  const dispatched = rows.filter((r) => r.status === "dispatched");
  const inService = rows.filter((r) => r.status === "in_service");
  const overrun = inService.filter((r) => r.endsAt.getTime() + OVERRUN_MINUTES * 60_000 < now);
  const linkedBookings = new Set(waiting.map((r) => r.id));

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
      <h1 className="text-xl font-bold">
        {D.heading} {formatBusinessDateShort(today, locale)}
      </h1>

      {overrun.length > 0 && (
        <section role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm">
          <b>{D.overrun(OVERRUN_MINUTES)}</b>
          <ul className="mt-1 list-disc pl-5">
            {overrun.map((r) => {
              const next = r.nextBooking;
              const showLink = next && !linkedBookings.has(next.id);
              if (next) linkedBookings.add(next.id);
              return (
                <li key={r.id}>
                  No.{r.bookingNo} {r.castName}
                  {D.planned(displayHourLabel(r.endsAt, today))}
                  {next && (
                    <>
                      {D.next}{" "}
                      {showLink ? (
                        <Link href={`${base}/bookings/${next.id}`} className="underline">
                          No.{next.bookingNo}
                        </Link>
                      ) : (
                        <>No.{next.bookingNo}</>
                      )}{" "}
                      {D.nextImpact(displayHourLabel(next.startsAt, today))}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <Lane
        title={D.waiting}
        rows={waiting}
        today={today}
        base={base}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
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
        rows={dispatched}
        today={today}
        base={base}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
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
        rows={inService}
        today={today}
        base={base}
        now={now}
        cutoff={shop.day_cutoff_hour}
        t={t}
        locale={locale}
      >
        {(r) =>
          canOperate && (
            <form action={completeAction} className="flex items-center gap-1">
              {hidden(r)}
              <input type="hidden" name="date" value={today} />
              <input name="actualEnd" placeholder={D.endPh} pattern="\d{1,2}:\d{2}" className="w-28 rounded border p-1 text-xs" />
              <button className="rounded bg-sky-700 px-3 py-1 text-xs font-bold text-white">{D.complete}</button>
            </form>
          )
        }
      </Lane>
      <p className="text-xs text-gray-500">{D.help}</p>
    </AdminShell>
  );
}

function Lane({
  title,
  rows,
  today,
  base,
  now,
  cutoff,
  t,
  locale,
  children,
}: {
  t: AdminMessages;
  locale: Locale;
  title: string;
  rows: DispatchBoardRow[];
  today: string;
  base: string;
  now: number;
  cutoff: number;
  children: (r: DispatchBoardRow) => ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-2 font-bold">
        {title} <span className="text-sm font-normal text-gray-500">{t.count(rows.length)}</span>
      </h2>
      {rows.length === 0 ? (
        <p className="rounded border border-dashed p-3 text-sm text-gray-400">{t.none}</p>
      ) : (
        <ul className="divide-y rounded border">
          {rows.map((r) => {
            const late = r.status === "in_service" && r.endsAt.getTime() + OVERRUN_MINUTES * 60_000 < now;
            const behind = r.status === "confirmed" && r.startsAt.getTime() < now;
            return (
              <li
                key={r.id}
                className={`flex flex-wrap items-center gap-3 p-3 text-sm ${late ? "bg-red-50" : behind ? "bg-amber-50" : ""}`}
              >
                <Link href={`${base}/bookings/${r.id}`} className="text-accent underline">
                  No.{r.bookingNo}
                </Link>
                <StatusBadge label={t.status[r.status]} tone={statusTone(r.status)} />
                <span className="font-bold whitespace-nowrap">
                  <TimeRange from={r.startsAt} to={r.endsAt} today={today} cutoff={cutoff} locale={locale} />
                </span>
                <span>
                  {r.castName}
                  {r.isOuen && <StatusBadge label={t.ouen} tone="blue" />}
                </span>
                <span className="text-xs text-gray-600">{r.summary}</span>
                {r.dispatchedAt && (
                  <span className="text-xs text-gray-500">{t.dispatch.dispatchedAt(formatTokyo(r.dispatchedAt).slice(11))}</span>
                )}
                {behind && <StatusBadge label={t.dispatch.behind} tone="amber" />}
                {late && <StatusBadge label={t.dispatch.late} tone="red" />}
                <span className="ml-auto">{children(r)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
