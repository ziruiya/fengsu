"use client";

import { useActionState } from "react";
import type { GuestBookingView } from "@/server/guest/booking";
import { formatSlotLabel } from "@/lib/guest-booking";
import { businessDateOf, displayHourLabel } from "@/lib/time/tokyo";
import { cancelOwnAction, lookupAction, type LookupState } from "./actions";

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;

function BookingDetail({ v }: { v: GuestBookingView }) {
  return (
    <div className="space-y-2 text-sm" data-booking-ref={v.bookingRef} data-status={v.status}>
      <p className="font-bold">{v.statusLabel}</p>
      <dl className="grid grid-cols-[7em_1fr] gap-y-1">
        <dt className="text-gray-500">予約番号</dt>
        <dd>{v.bookingRef}</dd>
        <dt className="text-gray-500">日時</dt>
        <dd>
          {formatSlotLabel(v.startsAt, v.shop.dayCutoffHour)}〜
          {displayHourLabel(v.endsAt, businessDateOf(v.startsAt, v.shop.dayCutoffHour))}
        </dd>
        <dt className="text-gray-500">店舗</dt>
        <dd>
          {v.shop.name}（{v.shop.phone}）
        </dd>
        <dt className="text-gray-500">女の子</dt>
        <dd>{v.castName ?? "フリー（おまかせ）"}</dd>
        <dt className="text-gray-500">電話番号</dt>
        <dd>{v.phoneMasked}</dd>
        {v.holdExpiresAt && (v.status === "hold_awaiting_call" || v.status === "calling") && (
          <>
            <dt className="text-gray-500">確認期限</dt>
            <dd>{formatSlotLabel(v.holdExpiresAt, v.shop.dayCutoffHour)} まで</dd>
          </>
        )}
      </dl>
      <table className="w-full border-collapse text-xs">
        <tbody>
          {v.lines.map((l, i) => (
            <tr key={i}>
              <th scope="row" className="border p-1 text-left font-normal">{l.label}</th>
              <td className="border p-1 text-right">{l.amountYen < 0 ? `−${yen(-l.amountYen)}` : yen(l.amountYen)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="border p-1 text-left">合計（税込）</th>
            <td className="border p-1 text-right font-bold">{yen(v.totalYen)}</td>
          </tr>
        </tbody>
      </table>
      {!v.cancel.ok && v.cancel.reason === "too_late" && (
        <p className="text-xs text-gray-600">開始が近いため、キャンセル・変更はお店（{v.shop.phone}）へお電話ください。</p>
      )}
      <p className="text-xs text-gray-500">{v.cancelRule}</p>
    </div>
  );
}

function Messages({ state }: { state: LookupState }) {
  return (
    <>
      {state?.notice && <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">{state.notice}</p>}
      {state?.error && (
        <p id="lookup-err" role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
    </>
  );
}

export function LookupForm() {
  const [state, action, pending] = useActionState<LookupState, FormData>(lookupAction, undefined);
  const current = state?.view;
  return (
    <div className="space-y-3">
      <form action={action} className="space-y-2">
        <input type="hidden" name="intent" value="lookup" />
        <label className="block text-sm">
          予約番号
          <input name="ref" aria-invalid={!!state?.error || undefined} aria-describedby={state?.error ? "lookup-err" : undefined} defaultValue={state?.ref} placeholder="1024-7391" inputMode="numeric" required className="mt-1 w-full rounded border p-2" />
        </label>
        <label className="block text-sm">
          電話番号の下4桁
          <input
            name="last4"
            aria-invalid={!!state?.error || undefined}
            aria-describedby={state?.error ? "lookup-err" : undefined}
            defaultValue={state?.last4}
            inputMode="numeric"
            maxLength={4}
            pattern="[0-9０-９]{4}"
            required
            autoComplete="off"
            className="mt-1 w-full rounded border p-2"
          />
        </label>
        <button type="submit" disabled={pending} className="w-full rounded bg-accent py-3 font-bold text-white disabled:opacity-50">
          {pending ? "処理中…" : "照会する"}
        </button>
      </form>
      <Messages state={state} />
      {current && (
        <div className="space-y-2 rounded border p-3">
          <BookingDetail v={current} />
          {current.cancel.ok && (
            <form action={action}>
              <input type="hidden" name="intent" value="cancel" />
              <input type="hidden" name="ref" value={state?.ref ?? ""} />
              <input type="hidden" name="last4" value={state?.last4 ?? ""} />
              <button type="submit" disabled={pending} className="w-full rounded border border-red-600 py-2 text-red-700 disabled:opacity-50">
                {pending ? "処理中…" : "このご予約をキャンセルする"}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

export function OwnBooking({ initial }: { initial: GuestBookingView }) {
  const [state, cancel, cancelling] = useActionState<LookupState, FormData>(cancelOwnAction, undefined);
  const v = state?.view ?? initial;
  return (
    <div className="space-y-2 rounded border p-3">
      <Messages state={state} />
      <BookingDetail v={v} />
      {v.cancel.ok && (
        <form action={cancel}>
          <input type="hidden" name="bookingRef" value={v.bookingRef} />
          <button type="submit" disabled={cancelling} className="w-full rounded border border-red-600 py-2 text-red-700 disabled:opacity-50">
            {cancelling ? "処理中…" : "このご予約をキャンセルする"}
          </button>
        </form>
      )}
    </div>
  );
}
