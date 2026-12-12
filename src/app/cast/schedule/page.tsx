import Link from "next/link";
import { Suspense } from "react";
import { requireCast } from "@/lib/auth/session";
import { listMySchedule, listShopChoices, type MyShift } from "@/server/cast/portal";
import { MAX_DAYS_AHEAD, SHIFT_STEP_MINUTES } from "@/server/cast/shift-input";
import {
  addDays,
  businessDateOf,
  displayHourLabel,
  formatBusinessDateShort,
  formatBusinessHours,
  formatHourLabel,
  fromBusinessMinutes,
  MAX_BUSINESS_MINUTES,
} from "@/lib/time/tokyo";
import {
  requestCancelAction,
  requestShiftAction,
  respondOuenAction,
  resubmitShiftAction,
  withdrawShiftAction,
} from "../actions";
import { Badge, CastFrame, pickResult } from "../ui";
import type { Metadata } from "next";
import { getLocale } from "@/i18n/server";
import { castMessages, type CastMessages } from "@/i18n/messages/cast";

export async function generateMetadata(): Promise<Metadata> {
  return { title: castMessages[await getLocale()].titles.schedule };
}

export default function CastSchedulePage({ searchParams }: PageProps<"/cast/schedule">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm">…</p>}>
      <ScheduleContent searchParams={searchParams} />
    </Suspense>
  );
}

const DAYS = 7;

async function ScheduleContent({ searchParams }: { searchParams: PageProps<"/cast/schedule">["searchParams"] }) {
  const user = await requireCast();
  const locale = await getLocale();
  const t = castMessages[locale];
  const sp = await searchParams;
  const result = pickResult(sp);
  const today = businessDateOf(new Date());
  const from = clampWeekStart(typeof sp.from === "string" ? sp.from : today, today);
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(from, i));
  const [shifts, shops] = await Promise.all([
    listMySchedule(user.castId, fromBusinessMinutes(from, 0), fromBusinessMinutes(addDays(from, DAYS - 1), MAX_BUSINESS_MINUTES), locale),
    listShopChoices(user, locale),
  ]);
  const self = `/cast/schedule${from === today ? "" : `?from=${from}`}`;
  const byDate = new Map<string, MyShift[]>(dates.map((d) => [d, []]));
  for (const s of shifts) byDate.get(businessDateOf(s.from, s.dayCutoffHour))?.push(s);

  const requestDates = Array.from({ length: MAX_DAYS_AHEAD + 1 }, (_, i) => addDays(today, i));
  const times: string[] = [];
  for (let m = 6 * 60; m <= MAX_BUSINESS_MINUTES; m += SHIFT_STEP_MINUTES) times.push(formatHourLabel(m));
  const prev = addDays(from, -DAYS) < today ? today : addDays(from, -DAYS);

  return (
    <CastFrame user={user} locale={locale} current="schedule" result={result}>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h1 className="text-lg font-bold">{t.schedule.title}</h1>
          <div className="flex gap-3 text-sm">
            {from > today && (
              <Link href={prev === today ? "/cast/schedule" : `/cast/schedule?from=${prev}`} className="underline">
                {t.schedule.prev}
              </Link>
            )}
            {addDays(from, DAYS) <= addDays(today, MAX_DAYS_AHEAD) && (
              <Link href={`/cast/schedule?from=${addDays(from, DAYS)}`} className="underline">
                {t.schedule.next}
              </Link>
            )}
          </div>
        </div>
        <p className="mb-3 text-xs text-gray-500">{t.schedule.help}</p>
        <ol className="space-y-2">
          {dates.map((d) => (
            <li key={d} className="rounded border">
              <h2 className={`border-b px-3 py-1.5 text-sm font-bold ${d === today ? "bg-pink-50" : "bg-gray-50"}`}>
                {formatBusinessDateShort(d, locale)}
                {d === today && <span className="ml-1 text-xs font-normal text-accent">{t.schedule.todayMark}</span>}
              </h2>
              {byDate.get(d)!.length === 0 ? (
                <p className="px-3 py-2 text-sm text-gray-400">{t.schedule.none}</p>
              ) : (
                <ul className="divide-y">
                  {byDate.get(d)!.map((s) => (
                    <ShiftRow key={s.shiftId} t={t} shift={s} date={d} back={self} />
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded border p-4">
        <h2 className="mb-1 font-bold">{t.schedule.requestTitle}</h2>
        <p className="mb-3 text-xs text-gray-600">{t.schedule.requestHelp}</p>
        <form action={requestShiftAction} className="grid grid-cols-2 gap-2 text-sm">
          <input type="hidden" name="back" value={self} />
          <label className="col-span-2">
            <span className="block text-xs text-gray-600">{t.schedule.shop}</span>
            <select name="shopId" required className="w-full rounded border px-2 py-1.5">
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.isHome ? t.schedule.homeSuffix : t.schedule.ouenSuffix} {t.schedule.hours(formatBusinessHours(s.openMinute, s.closeMinute))}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2">
            <span className="block text-xs text-gray-600">{t.schedule.date}</span>
            <select name="businessDate" required defaultValue={from === today ? addDays(today, 1) : from} className="w-full rounded border px-2 py-1.5">
              {requestDates.map((d) => (
                <option key={d} value={d}>
                  {formatBusinessDateShort(d, locale)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="block text-xs text-gray-600">{t.schedule.start}</span>
            <select name="start" required defaultValue="18:00" className="w-full rounded border px-2 py-1.5">
              {times.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="block text-xs text-gray-600">{t.schedule.end}</span>
            <select name="end" required defaultValue="24:00" className="w-full rounded border px-2 py-1.5">
              {times.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="col-span-2 mt-1 rounded bg-accent py-2 font-bold text-white">
            {t.schedule.submit}
          </button>
        </form>
      </section>
    </CastFrame>
  );
}

/** 表示開始日は今日〜（今日＋MAX_DAYS_AHEAD）の範囲に丸める */
function clampWeekStart(v: string, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return today;
  try {
    addDays(v, 0);
  } catch {
    return today;
  }
  if (v < today) return today;
  const max = addDays(today, MAX_DAYS_AHEAD);
  return v > max ? max : v;
}

function ShiftRow({ t, shift: s, date, back }: { t: CastMessages; shift: MyShift; date: string; back: string }) {
  const hidden = (
    <>
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="shiftId" value={s.shiftId} />
    </>
  );
  const muted = s.status === "cancelled" || s.status === "rejected";
  return (
    <li className={`px-3 py-2 text-sm ${muted ? "text-gray-400" : ""}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <span className="font-bold">
          {displayHourLabel(s.from, date)}〜{displayHourLabel(s.to, date)} {s.shopName}
          {s.isOuen && <Badge tone="ouen">{t.badge.ouen}</Badge>}
        </span>
        <span>
          <StatusBadge t={t} shift={s} />
        </span>
      </div>

      {s.status === "requested" && (
        <p className="mt-1 text-xs text-gray-600">
          {s.isOuen
            ? t.schedule.approvalOuen(s.shopName, s.hostApproved, s.homeShopName, s.homeApproved)
            : t.schedule.approvalSingle}
        </p>
      )}
      {s.status === "rejected" && s.rejectedNote && <p className="mt-1 text-xs">{t.schedule.fromShop(s.rejectedNote)}</p>}
      {s.status === "frozen" && <p className="mt-1 text-xs text-amber-800">{t.schedule.frozenHelp}</p>}
      {s.status === "confirmed" && s.booked.length > 0 && (
        <p className="mt-1 text-xs text-gray-700">
          {t.schedule.booked(s.booked.map((b) => `${displayHourLabel(b.from, date)}〜${displayHourLabel(b.to, date)}`).join(", "))}
        </p>
      )}
      {s.isOuen && s.castResponse && !muted && (
        <p className="mt-1 text-xs">
          {t.schedule.yourResponse}
          {s.castResponse === "pending"
            ? t.schedule.responsePending
            : s.castResponse === "acknowledged"
              ? t.schedule.responseAck
              : t.schedule.responseObjected(s.castResponseNote ?? "")}
        </p>
      )}

      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {(s.status === "requested" || s.status === "frozen") && (
          <form action={withdrawShiftAction}>
            {hidden}
            <button type="submit" className="rounded border px-2 py-1">
              {t.schedule.withdraw}
            </button>
          </form>
        )}
        {s.status === "frozen" && (
          <form action={resubmitShiftAction}>
            {hidden}
            <button type="submit" className="rounded border border-accent px-2 py-1 text-accent">
              {t.schedule.resubmit}
            </button>
          </form>
        )}
        {s.isOuen && s.castResponse === "pending" && (s.status === "requested" || s.status === "confirmed") && (
          <form action={respondOuenAction}>
            {hidden}
            <input type="hidden" name="response" value="acknowledged" />
            <button type="submit" className="rounded bg-sky-700 px-2 py-1 text-white">
              {t.schedule.ackOuen}
            </button>
          </form>
        )}
        {s.isOuen && s.castResponse !== "objected" && (s.status === "requested" || s.status === "confirmed") && (
          <details className="w-full">
            <summary className="cursor-pointer text-red-700 underline">{t.schedule.objectOuen}</summary>
            <form action={respondOuenAction} className="mt-1 space-y-1">
              {hidden}
              <input type="hidden" name="response" value="objected" />
              <textarea name="note" required maxLength={500} rows={2} placeholder={t.schedule.objectionPlaceholder} className="w-full rounded border p-2" />
              <button type="submit" className="rounded border border-red-500 px-2 py-1 text-red-700">
                {t.schedule.sendObjection}
              </button>
            </form>
          </details>
        )}
        {s.status === "confirmed" && !s.cancelPending && (
          <details className="w-full">
            <summary className="cursor-pointer underline">{t.schedule.cancelSummary}</summary>
            <form action={requestCancelAction} className="mt-1 space-y-1">
              {hidden}
              <textarea name="reason" required maxLength={500} rows={2} placeholder={t.schedule.cancelPlaceholder} className="w-full rounded border p-2" />
              <button type="submit" className="rounded border px-2 py-1">
                {t.schedule.cancelSubmit}
              </button>
              <p className="text-gray-500">
                {s.isOuen ? t.schedule.cancelOuenHelp : t.schedule.cancelHelp}
                {t.schedule.cancelMoreHelp}
              </p>
            </form>
          </details>
        )}
      </div>
    </li>
  );
}

function StatusBadge({ t, shift: s }: { t: CastMessages; shift: MyShift }) {
  const st = t.schedule.status;
  switch (s.status) {
    case "confirmed":
      return s.cancelPending ? <Badge tone="warn">{st.confirmedCancelPending}</Badge> : <Badge tone="ok">{st.confirmed}</Badge>;
    case "requested":
      return <Badge tone="warn">{st.requested}</Badge>;
    case "frozen":
      return <Badge tone="warn">{st.frozen}</Badge>;
    case "rejected":
      return <Badge tone="muted">{st.rejected}</Badge>;
    case "cancelled":
      return <Badge tone="muted">{st.cancelled}</Badge>;
  }
}
