import Link from "next/link";
import { Suspense } from "react";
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
import { declineTaskAction, pauseAction, respondOuenAction, resumeAction } from "./actions";
import { Badge, CastFrame, pickResult } from "./ui";

export const metadata = { title: "キャスト画面" };

export default function CastHome({ searchParams }: PageProps<"/cast">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm">読み込み中…</p>}>
      <CastHomeContent searchParams={searchParams} />
    </Suspense>
  );
}

const TASK_STATUS_LABELS: Record<MyTask["status"], string> = {
  confirmed: "確定",
  dispatched: "案内済み",
  in_service: "接客中",
  completed: "終了",
};

const LINE_KIND_ORDER = ["course", "nomination", "cast_fee", "extension", "option"];

async function CastHomeContent({ searchParams }: { searchParams: PageProps<"/cast">["searchParams"] }) {
  const user = await requireCast();
  const result = pickResult(await searchParams);
  const now = new Date();
  const today = businessDateOf(now);
  const [pause, tasks, upcoming, notices] = await Promise.all([
    getPauseState(user.castId),
    listMyTasks(user.castId, today),
    listMySchedule(user.castId, fromBusinessMinutes(today, 0), fromBusinessMinutes(addDays(today, 31), MAX_BUSINESS_MINUTES)),
    listMyNotices(user.castId, new Date(now.getTime() - 48 * 3600_000)),
  ]);
  const todayShifts = upcoming.filter(
    (s) => businessDateOf(s.from, s.dayCutoffHour) === today && (s.status === "confirmed" || s.status === "requested"),
  );
  const needsResponse = upcoming.filter((s) => s.castResponse === "pending" && (s.status === "confirmed" || s.status === "requested"));

  return (
    <CastFrame user={user} current="today" result={result}>
      <PauseCard pause={pause} now={now} today={today} />

      {needsResponse.length > 0 && (
        <section>
          <h2 className="mb-2 font-bold">応援出勤の確認（{needsResponse.length}件）</h2>
          <ul className="space-y-3">
            {needsResponse.map((s) => (
              <OuenConfirmCard key={s.shiftId} shift={s} />
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-2 font-bold">
          今日のお仕事 <span className="text-sm font-normal text-gray-600">{formatBusinessDateShort(today)}</span>
        </h2>
        {todayShifts.length > 0 && (
          <p className="mb-2 text-sm text-gray-700">
            出勤：
            {todayShifts.map((s, i) => (
              <span key={s.shiftId}>
                {i > 0 && "／"}
                {s.shopName} {displayHourLabel(s.from, today)}〜{displayHourLabel(s.to, today)}
                {s.status === "requested" && "（申請中）"}
              </span>
            ))}
          </p>
        )}
        {tasks.length === 0 ? (
          <p className="rounded border p-3 text-sm text-gray-600">確定した予約はまだありません。</p>
        ) : (
          <ul className="divide-y rounded border">
            {tasks.map((t) => (
              <TaskItem key={t.bookingId} task={t} today={today} />
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-gray-500">
          お客様の電話番号・お名前は表示されません。確認中（仮予約）の予約は確定後に表示されます。
        </p>
      </section>

      <section>
        <h2 className="mb-2 font-bold">お知らせ（48時間）</h2>
        {notices.length === 0 ? (
          <p className="text-sm text-gray-600">新しいお知らせはありません。</p>
        ) : (
          <ul className="divide-y rounded border text-sm">
            {notices.map((n, i) => (
              <li key={i} className="flex gap-3 p-3">
                <span className="shrink-0 text-xs text-gray-500">{formatTokyo(n.at).slice(5)}</span>
                <span>{noticeText(n)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm">
          <Link href="/cast/schedule" className="text-accent underline">
            出勤表・出勤申請へ →
          </Link>
        </p>
      </section>
    </CastFrame>
  );
}

function PauseCard({ pause, now, today }: { pause: Awaited<ReturnType<typeof getPauseState>>; now: Date; today: string }) {
  if (pause.paused) {
    return (
      <section className="rounded border-2 border-amber-400 bg-amber-50 p-4">
        <h2 className="font-bold text-amber-900">予約受付を一時停止中</h2>
        <p className="mt-1 text-sm text-amber-900">
          {formatTokyo(pause.since).slice(5)} から停止中。
          {pause.resumeAt ? `${formatTokyo(pause.resumeAt).slice(5)} に自動で再開します。` : "再開ボタンを押すまで新しい予約は入りません。"}
        </p>
        <form action={resumeAction} className="mt-3">
          <input type="hidden" name="back" value="/cast" />
          <button type="submit" className="w-full rounded bg-amber-600 py-2 font-bold text-white">
            受付を再開する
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
      <h2 className="font-bold">予約受付：受付中</h2>
      <p className="mt-1 text-sm text-gray-600">
        体調・安全などの理由で、新しい予約を止めたいときに使います。店舗への連絡は不要です。入っている予約はそのまま残ります。
      </p>
      <form action={pauseAction} className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <input type="hidden" name="back" value="/cast" />
        <label className="flex items-center gap-1">
          再開
          <select name="until" defaultValue="" className="rounded border px-2 py-1">
            <option value="">手動で再開するまで</option>
            {options.map((o) => (
              <option key={o} value={o}>
                {formatBusinessDateShort(today)} {o} に自動再開
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded border border-amber-600 px-3 py-1.5 font-bold text-amber-700">
          受付を一時停止
        </button>
      </form>
    </section>
  );
}

function OuenConfirmCard({ shift }: { shift: MyShift }) {
  const date = businessDateOf(shift.from, shift.dayCutoffHour);
  return (
    <li className="rounded border border-sky-300 p-3 text-sm">
      <p className="font-bold">
        {formatBusinessDateShort(date)} {displayHourLabel(shift.from, date)}〜{displayHourLabel(shift.to, date)} {shift.shopName}
        <Badge tone="ouen">応援</Badge>
        {shift.status === "requested" && <Badge tone="muted">店長確認中</Badge>}
      </p>
      <p className="mt-1 text-gray-600">所属：{shift.homeShopName}。内容を確認して回答してください。</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <form action={respondOuenAction}>
          <input type="hidden" name="back" value="/cast" />
          <input type="hidden" name="shiftId" value={shift.shiftId} />
          <input type="hidden" name="response" value="acknowledged" />
          <button type="submit" className="rounded bg-sky-700 px-3 py-1.5 text-white">
            確認しました
          </button>
        </form>
        <details className="flex-1">
          <summary className="cursor-pointer rounded border px-3 py-1.5 text-center">異議がある</summary>
          <form action={respondOuenAction} className="mt-2 space-y-2">
            <input type="hidden" name="back" value="/cast" />
            <input type="hidden" name="shiftId" value={shift.shiftId} />
            <input type="hidden" name="response" value="objected" />
            <textarea name="note" required maxLength={500} rows={2} placeholder="理由（両店の店長に届きます）" className="w-full rounded border p-2" />
            <button type="submit" className="rounded border border-red-500 px-3 py-1.5 text-red-700">
              異議を送る
            </button>
          </form>
        </details>
      </div>
    </li>
  );
}

function TaskItem({ task, today }: { task: MyTask; today: string }) {
  const lines = [...task.lines].sort((a, b) => LINE_KIND_ORDER.indexOf(a.kind) - LINE_KIND_ORDER.indexOf(b.kind));
  const declinable = !task.declined && (task.status === "confirmed" || task.status === "dispatched");
  return (
    <li className="p-3 text-sm">
      <div className="flex items-baseline justify-between">
        <span className="text-base font-bold">
          {displayHourLabel(task.startsAt, today)}〜{displayHourLabel(task.endsAt, today)}
        </span>
        <span>
          {task.declined ? <Badge tone="warn">辞退済み・店舗対応中</Badge> : <Badge tone={task.status === "completed" ? "muted" : "ok"}>{TASK_STATUS_LABELS[task.status]}</Badge>}
        </span>
      </div>
      <p className="mt-1">
        {task.shopName}
        {task.isOuen && <Badge tone="ouen">応援</Badge>}
        {task.areaName && <span className="ml-2 text-gray-600">エリア：{task.areaName}</span>}
        <span className="ml-2 text-xs text-gray-500">No.{task.bookingNo}</span>
      </p>
      <p className="mt-1 text-gray-700">{lines.map((l) => l.label).join("・")}</p>
      {declinable && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-red-700 underline">この予約を辞退する（安全・体調など）</summary>
          <form action={declineTaskAction} className="mt-2 space-y-2 rounded bg-red-50 p-2">
            <input type="hidden" name="back" value="/cast" />
            <input type="hidden" name="bookingId" value={task.bookingId} />
            <select name="reasonKind" defaultValue="safety" className="w-full rounded border px-2 py-1">
              <option value="safety">安全上の理由</option>
              <option value="health">体調不良</option>
              <option value="other">その他</option>
            </select>
            <textarea name="note" maxLength={500} rows={2} placeholder="店舗への補足（任意）" className="w-full rounded border p-2" />
            <button type="submit" className="rounded bg-red-700 px-3 py-1.5 text-white">
              辞退を店舗に伝える
            </button>
            <p className="text-xs text-gray-600">お客様への連絡・振替はスタッフが行います。</p>
          </form>
        </details>
      )}
    </li>
  );
}

const BOOKING_NOTICE: Record<string, string> = {
  confirmed: "予約が確定しました",
  dispatched: "ご案内になりました",
  cancelled_by_customer: "お客様都合でキャンセルになりました",
  cancelled_by_store: "店舗都合でキャンセルになりました",
  rejected: "予約は不成立になりました",
  no_show: "お客様が来店されませんでした",
};

const SHIFT_NOTICE: Record<Extract<Notice, { kind: "shift" }>["event"], string> = {
  confirmed: "出勤が確定しました",
  rejected: "出勤申請は見送りになりました",
  cancelled: "出勤の取消が承認されました",
  cancel_rejected: "出勤の取消申請は見送りになりました",
  frozen: "お休み登録により申請中の出勤が保留になりました",
};

function noticeText(n: Notice): string {
  if (n.kind === "booking") {
    const date = businessDateOf(n.startsAt);
    const when = `${formatBusinessDateShort(date)} ${displayHourLabel(n.startsAt, date)}`;
    const what = n.event === "reschedule" ? "予約の時間が変更されました" : (BOOKING_NOTICE[n.toStatus ?? ""] ?? "予約が更新されました");
    return `${when} ${n.shopName}：${what}`;
  }
  const date = businessDateOf(n.from);
  return `${formatBusinessDateShort(date)} ${displayHourLabel(n.from, date)}〜 ${n.shopName}：${SHIFT_NOTICE[n.event]}`;
}
