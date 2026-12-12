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

export const metadata = { title: "出勤表" };

export default function CastSchedulePage({ searchParams }: PageProps<"/cast/schedule">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm">読み込み中…</p>}>
      <ScheduleContent searchParams={searchParams} />
    </Suspense>
  );
}

const DAYS = 7;

async function ScheduleContent({ searchParams }: { searchParams: PageProps<"/cast/schedule">["searchParams"] }) {
  const user = await requireCast();
  const sp = await searchParams;
  const result = pickResult(sp);
  const today = businessDateOf(new Date());
  const from = clampWeekStart(typeof sp.from === "string" ? sp.from : today, today);
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(from, i));
  const [shifts, shops] = await Promise.all([
    listMySchedule(user.castId, fromBusinessMinutes(from, 0), fromBusinessMinutes(addDays(from, DAYS - 1), MAX_BUSINESS_MINUTES)),
    listShopChoices(user),
  ]);
  const self = `/cast/schedule${from === today ? "" : `?from=${from}`}`;
  const byDate = new Map<string, MyShift[]>(dates.map((d) => [d, []]));
  for (const s of shifts) byDate.get(businessDateOf(s.from, s.dayCutoffHour))?.push(s);

  const requestDates = Array.from({ length: MAX_DAYS_AHEAD + 1 }, (_, i) => addDays(today, i));
  const times: string[] = [];
  for (let m = 6 * 60; m <= MAX_BUSINESS_MINUTES; m += SHIFT_STEP_MINUTES) times.push(formatHourLabel(m));
  const prev = addDays(from, -DAYS) < today ? today : addDays(from, -DAYS);

  return (
    <CastFrame user={user} current="schedule" result={result}>
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h1 className="text-lg font-bold">わたしの出勤表</h1>
          <div className="flex gap-3 text-sm">
            {from > today && (
              <Link href={prev === today ? "/cast/schedule" : `/cast/schedule?from=${prev}`} className="underline">
                ← 前の7日
              </Link>
            )}
            {addDays(from, DAYS) <= addDays(today, MAX_DAYS_AHEAD) && (
              <Link href={`/cast/schedule?from=${addDays(from, DAYS)}`} className="underline">
                次の7日 →
              </Link>
            )}
          </div>
        </div>
        <p className="mb-3 text-xs text-gray-500">
          全店舗の出勤をまとめて表示しています。時刻は30時制（例：26:00＝翌2:00）。お客様の画面に出るのは「確定」の出勤だけです。
        </p>
        <ol className="space-y-2">
          {dates.map((d) => (
            <li key={d} className="rounded border">
              <h2 className={`border-b px-3 py-1.5 text-sm font-bold ${d === today ? "bg-pink-50" : "bg-gray-50"}`}>
                {formatBusinessDateShort(d)}
                {d === today && <span className="ml-1 text-xs font-normal text-accent">今日</span>}
              </h2>
              {byDate.get(d)!.length === 0 ? (
                <p className="px-3 py-2 text-sm text-gray-400">出勤なし</p>
              ) : (
                <ul className="divide-y">
                  {byDate.get(d)!.map((s) => (
                    <ShiftRow key={s.shiftId} shift={s} date={d} back={self} />
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded border p-4">
        <h2 className="mb-1 font-bold">出勤を申請する</h2>
        <p className="mb-3 text-xs text-gray-600">
          店長が確認するとお客様の画面に表示されます。所属店以外を選ぶと応援出勤の申請になり、両店の店長の確認が必要です。別店舗の出勤とは移動時間を空けてください。
        </p>
        <form action={requestShiftAction} className="grid grid-cols-2 gap-2 text-sm">
          <input type="hidden" name="back" value={self} />
          <label className="col-span-2">
            <span className="block text-xs text-gray-600">店舗</span>
            <select name="shopId" required className="w-full rounded border px-2 py-1.5">
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.isHome ? "（所属）" : "（応援）"} 営業 {formatBusinessHours(s.openMinute, s.closeMinute)}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2">
            <span className="block text-xs text-gray-600">日付</span>
            <select name="businessDate" required defaultValue={from === today ? addDays(today, 1) : from} className="w-full rounded border px-2 py-1.5">
              {requestDates.map((d) => (
                <option key={d} value={d}>
                  {formatBusinessDateShort(d)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="block text-xs text-gray-600">開始</span>
            <select name="start" required defaultValue="18:00" className="w-full rounded border px-2 py-1.5">
              {times.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="block text-xs text-gray-600">終了</span>
            <select name="end" required defaultValue="24:00" className="w-full rounded border px-2 py-1.5">
              {times.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="col-span-2 mt-1 rounded bg-accent py-2 font-bold text-white">
            申請する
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

function ShiftRow({ shift: s, date, back }: { shift: MyShift; date: string; back: string }) {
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
          {s.isOuen && <Badge tone="ouen">応援</Badge>}
        </span>
        <span>
          <StatusBadge shift={s} />
        </span>
      </div>

      {s.status === "requested" && (
        <p className="mt-1 text-xs text-gray-600">
          {s.isOuen
            ? `確認状況：${s.shopName}店長 ${s.hostApproved ? "済" : "待ち"}／${s.homeShopName}店長 ${s.homeApproved ? "済" : "待ち"}`
            : "店長の確認待ち"}
        </p>
      )}
      {s.status === "rejected" && s.rejectedNote && <p className="mt-1 text-xs">店舗より：{s.rejectedNote}</p>}
      {s.status === "frozen" && <p className="mt-1 text-xs text-amber-800">お休み登録の期間と重なったため保留中です。お休みが解除されたら再申請できます。</p>}
      {s.status === "confirmed" && s.booked.length > 0 && (
        <p className="mt-1 text-xs text-gray-700">
          予約あり：{s.booked.map((b) => `${displayHourLabel(b.from, date)}〜${displayHourLabel(b.to, date)}`).join("、")}
        </p>
      )}
      {s.isOuen && s.castResponse && !muted && (
        <p className="mt-1 text-xs">
          あなたの回答：
          {s.castResponse === "pending" ? "未回答" : s.castResponse === "acknowledged" ? "確認済み" : `異議あり（${s.castResponseNote ?? ""}）`}
        </p>
      )}

      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {(s.status === "requested" || s.status === "frozen") && (
          <form action={withdrawShiftAction}>
            {hidden}
            <button type="submit" className="rounded border px-2 py-1">
              申請を取り下げる
            </button>
          </form>
        )}
        {s.status === "frozen" && (
          <form action={resubmitShiftAction}>
            {hidden}
            <button type="submit" className="rounded border border-accent px-2 py-1 text-accent">
              再申請する
            </button>
          </form>
        )}
        {s.isOuen && s.castResponse === "pending" && (s.status === "requested" || s.status === "confirmed") && (
          <form action={respondOuenAction}>
            {hidden}
            <input type="hidden" name="response" value="acknowledged" />
            <button type="submit" className="rounded bg-sky-700 px-2 py-1 text-white">
              応援を確認しました
            </button>
          </form>
        )}
        {s.isOuen && s.castResponse !== "objected" && (s.status === "requested" || s.status === "confirmed") && (
          <details className="w-full">
            <summary className="cursor-pointer text-red-700 underline">応援に異議がある</summary>
            <form action={respondOuenAction} className="mt-1 space-y-1">
              {hidden}
              <input type="hidden" name="response" value="objected" />
              <textarea name="note" required maxLength={500} rows={2} placeholder="理由（両店の店長に届きます）" className="w-full rounded border p-2" />
              <button type="submit" className="rounded border border-red-500 px-2 py-1 text-red-700">
                異議を送る
              </button>
            </form>
          </details>
        )}
        {s.status === "confirmed" && !s.cancelPending && (
          <details className="w-full">
            <summary className="cursor-pointer underline">この出勤の取消を申請する</summary>
            <form action={requestCancelAction} className="mt-1 space-y-1">
              {hidden}
              <textarea name="reason" required maxLength={500} rows={2} placeholder="理由（店長に届きます）" className="w-full rounded border p-2" />
              <button type="submit" className="rounded border px-2 py-1">
                取消を申請する
              </button>
              <p className="text-gray-500">
                {s.isOuen ? "応援出勤の取消は両店の店長の承認が必要です。" : "店長の承認後に取消になります。"}
                入っている予約はスタッフがお客様に連絡します。急な体調不良などで今日の予約を止めたいときは「今日」画面の受付一時停止も使えます。
              </p>
            </form>
          </details>
        )}
      </div>
    </li>
  );
}

function StatusBadge({ shift: s }: { shift: MyShift }) {
  switch (s.status) {
    case "confirmed":
      return s.cancelPending ? <Badge tone="warn">確定・取消申請中</Badge> : <Badge tone="ok">確定</Badge>;
    case "requested":
      return <Badge tone="warn">申請中</Badge>;
    case "frozen":
      return <Badge tone="warn">保留（お休み）</Badge>;
    case "rejected":
      return <Badge tone="muted">見送り</Badge>;
    case "cancelled":
      return <Badge tone="muted">取消</Badge>;
  }
}
