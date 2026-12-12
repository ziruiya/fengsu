import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { requireCast } from "@/lib/auth/session";
import {
  getPauseState,
  listMyNotices,
  listMySchedule,
  listMyTasks,
  type MyShift,
  type MyTask,
  type Notice,
} from "@/server/cast/portal";
import {
  addDays,
  businessDateOf,
  businessMinutesOf,
  displayHourLabel,
  formatBusinessDateShort,
  formatHourLabel,
  formatTokyo,
  fromBusinessMinutes,
  MAX_BUSINESS_MINUTES,
} from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { castMessages, type CastMessages } from "@/i18n/messages/cast";
import { commonMessages } from "@/i18n/messages/common";
import { declineTaskAction, pauseAction, respondOuenAction, resumeAction } from "./actions";
import { Badge, CastFrame, pickResult } from "./ui";

export async function generateMetadata(): Promise<Metadata> {
  return { title: castMessages[await getLocale()].titles.home };
}

export default function CastHome({ searchParams }: PageProps<"/cast">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm">…</p>}>
      <CastHomeContent searchParams={searchParams} />
    </Suspense>
  );
}

const LINE_KIND_ORDER = ["course", "nomination", "cast_fee", "extension", "option"];

async function CastHomeContent({ searchParams }: { searchParams: PageProps<"/cast">["searchParams"] }) {
  const user = await requireCast();
  const locale = await getLocale();
  const t = castMessages[locale];
  const result = pickResult(await searchParams);
  const now = new Date();
  const today = businessDateOf(now);
  const [pause, tasks, upcoming, notices] = await Promise.all([
    getPauseState(user.castId),
    listMyTasks(user.castId, today, locale),
    listMySchedule(user.castId, fromBusinessMinutes(today, 0), fromBusinessMinutes(addDays(today, 31), MAX_BUSINESS_MINUTES), locale),
    listMyNotices(user.castId, new Date(now.getTime() - 48 * 3600_000), locale),
  ]);
  const todayShifts = upcoming.filter(
    (s) => businessDateOf(s.from, s.dayCutoffHour) === today && (s.status === "confirmed" || s.status === "requested"),
  );
  const needsResponse = upcoming.filter((s) => s.castResponse === "pending" && (s.status === "confirmed" || s.status === "requested"));

  return (
    <CastFrame user={user} locale={locale} current="today" result={result}>
      <PauseCard t={t} locale={locale} pause={pause} now={now} today={today} />

      {needsResponse.length > 0 && (
        <section>
          <h2 className="mb-2 font-bold">{t.home.ouenTitle(needsResponse.length)}</h2>
          <ul className="space-y-3">
            {needsResponse.map((s) => (
              <OuenConfirmCard key={s.shiftId} t={t} locale={locale} shift={s} />
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-2 font-bold">
          {t.home.todayTitle} <span className="text-sm font-normal text-gray-600">{formatBusinessDateShort(today, locale)}</span>
        </h2>
        {todayShifts.length > 0 && (
          <p className="mb-2 text-sm text-gray-700">
            {t.home.shiftsToday}
            {todayShifts.map((s, i) => (
              <span key={s.shiftId}>
                {i > 0 && "／"}
                {s.shopName} {displayHourLabel(s.from, today)}〜{displayHourLabel(s.to, today)}
                {s.status === "requested" && t.home.requestedSuffix}
              </span>
            ))}
          </p>
        )}
        {tasks.length === 0 ? (
          <p className="rounded border p-3 text-sm text-gray-600">{t.home.noTasks}</p>
        ) : (
          <ul className="divide-y rounded border">
            {tasks.map((task) => (
              <TaskItem key={task.bookingId} t={t} locale={locale} task={task} today={today} />
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-gray-500">{t.home.privacyNote}</p>
      </section>

      <section>
        <h2 className="mb-2 font-bold">{t.home.noticesTitle}</h2>
        {notices.length === 0 ? (
          <p className="text-sm text-gray-600">{t.home.noNotices}</p>
        ) : (
          <ul className="divide-y rounded border text-sm">
            {notices.map((n, i) => (
              <li key={i} className="flex gap-3 p-3">
                <span className="shrink-0 text-xs text-gray-500">{formatTokyo(n.at).slice(5)}</span>
                <span>{noticeText(t, locale, n)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm">
          <Link href="/cast/schedule" className="text-accent underline">
            {t.home.toSchedule}
          </Link>
        </p>
      </section>
    </CastFrame>
  );
}

function PauseCard({
  t,
  locale,
  pause,
  now,
  today,
}: {
  t: CastMessages;
  locale: Locale;
  pause: Awaited<ReturnType<typeof getPauseState>>;
  now: Date;
  today: string;
}) {
  if (pause.paused) {
    return (
      <section className="rounded border-2 border-amber-400 bg-amber-50 p-4">
        <h2 className="font-bold text-amber-900">{t.home.pausedTitle}</h2>
        <p className="mt-1 text-sm text-amber-900">
          {t.home.pausedSince(formatTokyo(pause.since).slice(5))}
          {pause.resumeAt ? t.home.autoResumeAt(formatTokyo(pause.resumeAt).slice(5)) : t.home.untilManual}
        </p>
        <form action={resumeAction} className="mt-3">
          <input type="hidden" name="back" value="/cast" />
          <button type="submit" className="w-full rounded bg-amber-600 py-2 font-bold text-white">
            {t.home.resume}
          </button>
        </form>
      </section>
    );
  }
  // 自动恢复的候选：本营业日内从下一个整半点到 30:00
  const { minutes } = businessMinutesOf(now);
  const options: string[] = [];
  for (let m = Math.ceil((minutes + 1) / 30) * 30; m <= MAX_BUSINESS_MINUTES; m += 30) options.push(formatHourLabel(m));
  return (
    <section className="rounded border p-4">
      <h2 className="font-bold">{t.home.acceptingTitle}</h2>
      <p className="mt-1 text-sm text-gray-600">{t.home.pauseHelp}</p>
      <form action={pauseAction} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <input type="hidden" name="back" value="/cast" />
        <label className="flex items-center gap-1">
          {t.home.resumeLabel}
          <select name="until" defaultValue="" className="rounded border px-2 py-1">
            <option value="">{t.home.resumeManual}</option>
            {options.map((o) => (
              <option key={o} value={o}>
                {t.home.resumeAutoOption(formatBusinessDateShort(today, locale), o)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded border border-amber-600 px-3 py-1.5 font-bold text-amber-700">
          {t.home.pause}
        </button>
      </form>
    </section>
  );
}

function OuenConfirmCard({ t, locale, shift }: { t: CastMessages; locale: Locale; shift: MyShift }) {
  const date = businessDateOf(shift.from, shift.dayCutoffHour);
  return (
    <li className="rounded border border-sky-300 p-3 text-sm">
      <p className="font-bold">
        {formatBusinessDateShort(date, locale)} {displayHourLabel(shift.from, date)}〜{displayHourLabel(shift.to, date)} {shift.shopName}
        <Badge tone="ouen">{t.badge.ouen}</Badge>
        {shift.status === "requested" && <Badge tone="muted">{t.home.managerChecking}</Badge>}
      </p>
      <p className="mt-1 text-gray-600">{t.home.ouenHome(shift.homeShopName)}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <form action={respondOuenAction}>
          <input type="hidden" name="back" value="/cast" />
          <input type="hidden" name="shiftId" value={shift.shiftId} />
          <input type="hidden" name="response" value="acknowledged" />
          <button type="submit" className="rounded bg-sky-700 px-3 py-1.5 text-white">
            {t.home.acknowledge}
          </button>
        </form>
        <details className="flex-1">
          <summary className="cursor-pointer rounded border px-3 py-1.5 text-center">{t.home.hasObjection}</summary>
          <form action={respondOuenAction} className="mt-2 space-y-2">
            <input type="hidden" name="back" value="/cast" />
            <input type="hidden" name="shiftId" value={shift.shiftId} />
            <input type="hidden" name="response" value="objected" />
            <textarea name="note" required maxLength={500} rows={2} placeholder={t.home.objectionPlaceholder} className="w-full rounded border p-2" />
            <button type="submit" className="rounded border border-red-500 px-3 py-1.5 text-red-700">
              {t.home.sendObjection}
            </button>
          </form>
        </details>
      </div>
    </li>
  );
}

function TaskItem({ t, locale, task, today }: { t: CastMessages; locale: Locale; task: MyTask; today: string }) {
  const lines = [...task.lines].sort((a, b) => LINE_KIND_ORDER.indexOf(a.kind) - LINE_KIND_ORDER.indexOf(b.kind));
  const declinable = !task.declined && (task.status === "confirmed" || task.status === "dispatched");
  return (
    <li className="p-3 text-sm">
      <div className="flex items-baseline justify-between">
        <span className="text-base font-bold">
          {displayHourLabel(task.startsAt, today)}〜{displayHourLabel(task.endsAt, today)}
        </span>
        <span>
          {task.declined ? (
            <Badge tone="warn">{t.home.declinedBadge}</Badge>
          ) : (
            <Badge tone={task.status === "completed" ? "muted" : "ok"}>{t.home.taskStatus[task.status]}</Badge>
          )}
        </span>
      </div>
      <p className="mt-1">
        {task.shopName}
        {task.isOuen && <Badge tone="ouen">{t.badge.ouen}</Badge>}
        {task.areaName && <span className="ml-2 text-gray-600">{t.home.area(task.areaName)}</span>}
        <span className="ml-2 text-xs text-gray-500">No.{task.bookingNo}</span>
      </p>
      <p className="mt-1 text-gray-700">{lines.map((l) => l.label).join(commonMessages[locale].listSep)}</p>
      {declinable && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-red-700 underline">{t.home.declineSummary}</summary>
          <form action={declineTaskAction} className="mt-2 space-y-2 rounded bg-red-50 p-2">
            <input type="hidden" name="back" value="/cast" />
            <input type="hidden" name="bookingId" value={task.bookingId} />
            <select name="reasonKind" defaultValue="safety" className="w-full rounded border px-2 py-1">
              {(["safety", "health", "other"] as const).map((k) => (
                <option key={k} value={k}>
                  {t.home.declineReasons[k]}
                </option>
              ))}
            </select>
            <textarea name="note" maxLength={500} rows={2} placeholder={t.home.declineNotePlaceholder} className="w-full rounded border p-2" />
            <button type="submit" className="rounded bg-red-700 px-3 py-1.5 text-white">
              {t.home.declineSubmit}
            </button>
            <p className="text-xs text-gray-600">{t.home.declineHelp}</p>
          </form>
        </details>
      )}
    </li>
  );
}

function noticeText(t: CastMessages, locale: Locale, n: Notice): string {
  if (n.kind === "booking") {
    const date = businessDateOf(n.startsAt);
    const when = `${formatBusinessDateShort(date, locale)} ${displayHourLabel(n.startsAt, date)}`;
    const what =
      n.event === "reschedule"
        ? t.home.bookingRescheduled
        : ((t.home.bookingNotice as Record<string, string>)[n.toStatus ?? ""] ?? t.home.bookingUpdated);
    return `${when} ${n.shopName}：${what}`;
  }
  const date = businessDateOf(n.from);
  return `${formatBusinessDateShort(date, locale)} ${displayHourLabel(n.from, date)}〜 ${n.shopName}：${t.home.shiftNotice[n.event]}`;
}
