"use client";

import { useActionState, useId } from "react";
import type { GuestBookingView } from "@/server/guest/booking";
import { formatSlotLabel } from "@/lib/guest-booking";
import { businessDateOf, displayHourLabel } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { cancelOwnAction, lookupAction, type LookupState } from "./actions";

function BookingDetail({ v, locale }: { v: GuestBookingView; locale: Locale }) {
  const m = guestMessages[locale];
  const t = m.lookup;
  const yen = commonMessages[locale].yen;
  return (
    <div className="space-y-2 text-sm" data-booking-ref={v.bookingRef} data-status={v.status}>
      <p className="font-bold">{v.statusLabel}</p>
      <dl className="grid grid-cols-[7em_1fr] gap-y-1">
        <dt className="text-gray-600">{t.bookingNo}</dt>
        <dd>{v.bookingRef}</dd>
        <dt className="text-gray-600">{m.reserve.when}</dt>
        <dd>
          {formatSlotLabel(v.startsAt, v.shop.dayCutoffHour, locale)}〜
          {displayHourLabel(v.endsAt, businessDateOf(v.startsAt, v.shop.dayCutoffHour))}
        </dd>
        <dt className="text-gray-600">{m.reserve.shop}</dt>
        <dd>
          {v.shop.name}（{v.shop.phone}）
        </dd>
        <dt className="text-gray-600">{m.reserve.girl}</dt>
        <dd>{v.castName ?? m.reserve.freeShort}</dd>
        <dt className="text-gray-600">{t.phone}</dt>
        <dd>{v.phoneMasked}</dd>
        {v.holdExpiresAt && (v.status === "hold_awaiting_call" || v.status === "calling") && (
          <>
            <dt className="text-gray-600">{m.complete.deadline}</dt>
            <dd>{m.complete.until(formatSlotLabel(v.holdExpiresAt, v.shop.dayCutoffHour, locale))}</dd>
          </>
        )}
      </dl>
      <table className="w-full border-collapse text-xs">
        <tbody>
          {v.lines.map((l, i) => (
            <tr key={i}>
              <th scope="row" className="border p-1 text-left font-normal">
                {l.label}
              </th>
              <td className="border p-1 text-right">{l.amountYen < 0 ? `−${yen(-l.amountYen)}` : yen(l.amountYen)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="border p-1 text-left">
              {m.reserve.total}
            </th>
            <td className="border p-1 text-right font-bold">{yen(v.totalYen)}</td>
          </tr>
        </tbody>
      </table>
      {!v.cancel.ok && v.cancel.reason === "too_late" && <p className="text-xs text-gray-600">{t.lateNote(v.shop.phone)}</p>}
      <p className="text-xs text-gray-600">{v.cancelRule}</p>
    </div>
  );
}

function Messages({ state, errorId }: { state: LookupState; errorId: string }) {
  return (
    <>
      {state?.notice && (
        <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">
          {state.notice}
        </p>
      )}
      {state?.error && (
        <p id={errorId} role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
    </>
  );
}

export function LookupForm({ locale }: { locale: Locale }) {
  const [state, action, pending] = useActionState<LookupState, FormData>(lookupAction, undefined);
  const errorId = useId();
  const t = guestMessages[locale].lookup;
  const current = state?.view;
  const invalidProps = { "aria-invalid": !!state?.error || undefined, "aria-describedby": state?.error ? errorId : undefined };
  return (
    <div className="space-y-3">
      <form action={action} className="space-y-2">
        <input type="hidden" name="intent" value="lookup" />
        <input type="hidden" name="lang" value={locale} />
        <label className="block text-sm">
          {t.bookingNo}
          <input
            name="ref"
            {...invalidProps}
            defaultValue={state?.ref}
            placeholder="1024-7391"
            inputMode="numeric"
            required
            className="mt-1 w-full rounded border p-2"
          />
        </label>
        <label className="block text-sm">
          {t.last4}
          <input
            name="last4"
            {...invalidProps}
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
          {pending ? t.processing : t.submit}
        </button>
      </form>
      <Messages state={state} errorId={errorId} />
      {current && (
        <div className="space-y-2 rounded border p-3">
          <BookingDetail v={current} locale={locale} />
          {current.cancel.ok && (
            <form action={action}>
              <input type="hidden" name="intent" value="cancel" />
              <input type="hidden" name="lang" value={locale} />
              <input type="hidden" name="ref" value={state?.ref ?? ""} />
              <input type="hidden" name="last4" value={state?.last4 ?? ""} />
              <button type="submit" disabled={pending} className="w-full rounded border border-red-600 py-3 text-red-700 disabled:opacity-50">
                {pending ? t.processing : t.cancel}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

export function OwnBooking({ initial, locale }: { initial: GuestBookingView; locale: Locale }) {
  const [state, cancel, cancelling] = useActionState<LookupState, FormData>(cancelOwnAction, undefined);
  const errorId = useId();
  const t = guestMessages[locale].lookup;
  const v = state?.view ?? initial;
  return (
    <div className="space-y-2 rounded border p-3">
      <Messages state={state} errorId={errorId} />
      <BookingDetail v={v} locale={locale} />
      {v.cancel.ok && (
        <form action={cancel}>
          <input type="hidden" name="bookingRef" value={v.bookingRef} />
          <input type="hidden" name="lang" value={locale} />
          <button type="submit" disabled={cancelling} className="w-full rounded border border-red-600 py-3 text-red-700 disabled:opacity-50">
            {cancelling ? t.processing : t.cancel}
          </button>
        </form>
      )}
    </div>
  );
}
