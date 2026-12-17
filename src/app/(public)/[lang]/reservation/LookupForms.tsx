"use client";

import { useActionState, useId } from "react";
import type { GuestBookingView } from "@/server/guest/booking";
import { formatSlotLabel } from "@/lib/guest-booking";
import { businessDateOf, formatGuestDisplayHourLabel } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { ReviewForm } from "./ReviewForm";
import { reviewMessages } from "@/i18n/messages/reviews";
import { cancelOwnAction, lookupAction, type LookupState } from "./actions";

export function BookingDetail({ v, locale }: { v: GuestBookingView; locale: Locale }) {
  const m = guestMessages[locale];
  const t = m.lookup;
  const yen = commonMessages[locale].yen;
  return (
    <div className="space-y-3 text-sm" data-booking-ref={v.bookingRef} data-status={v.status}>
      <p className="inline-block rounded-full bg-ink px-3 py-1 text-xs font-bold text-white">{v.statusLabel}</p>
      <dl className="g-dl tabular-nums">
        <dt>{t.bookingNo}</dt>
        <dd>{v.bookingRef}</dd>
        <dt>{m.reserve.when}</dt>
        <dd>
          {formatSlotLabel(v.startsAt, v.shop.dayCutoffHour, locale)}〜
          {formatGuestDisplayHourLabel(v.endsAt, businessDateOf(v.startsAt, v.shop.dayCutoffHour))}
        </dd>
        <dt>{m.reserve.shop}</dt>
        <dd>
          {v.shop.name}（{v.shop.phone}）
        </dd>
        <dt>{m.reserve.girl}</dt>
        <dd>{v.castName ?? m.reserve.freeShort}</dd>
        {v.areaName && (
          <>
            <dt>{m.reserve.areaShort}</dt>
            <dd>{v.areaName}</dd>
          </>
        )}
        <dt>{t.phone}</dt>
        <dd>{v.phoneMasked}</dd>
        {v.holdExpiresAt && (v.status === "hold_awaiting_call" || v.status === "calling") && (
          <>
            <dt>{m.complete.deadline}</dt>
            <dd>{m.complete.until(formatSlotLabel(v.holdExpiresAt, v.shop.dayCutoffHour, locale))}</dd>
          </>
        )}
      </dl>
      <table className="g-table">
        <tbody>
          {v.lines.map((l, i) => (
            <tr key={i}>
              <th scope="row">{l.label}</th>
              <td>{l.amountYen < 0 ? `−${yen(-l.amountYen)}` : yen(l.amountYen)}</td>
            </tr>
          ))}
          <tr className="g-total">
            <th scope="row">{m.reserve.total}</th>
            <td>{yen(v.totalYen)}</td>
          </tr>
        </tbody>
      </table>
      {!v.cancel.ok && v.cancel.reason === "too_late" && <p className="g-info text-xs">{t.lateNote(v.shop.phone)}</p>}
      <p className="g-note">{v.cancelRule}</p>
    </div>
  );
}

function Messages({ state, errorId }: { state: LookupState; errorId: string }) {
  return (
    <>
      {state?.notice && (
        <p role="status" className="g-ok">
          {state.notice}
        </p>
      )}
      {state?.error && (
        <p id={errorId} role="alert" className="g-alert">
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
      <form action={action} className="g-card space-y-4 p-4">
        <input type="hidden" name="intent" value="lookup" />
        <input type="hidden" name="lang" value={locale} />
        <label className="block text-sm font-bold">
          {t.bookingNo}
          <input
            name="ref"
            {...invalidProps}
            defaultValue={state?.ref}
            placeholder="1024-7391"
            inputMode="numeric"
            required
            className="g-field font-normal tabular-nums"
          />
        </label>
        <label className="block text-sm font-bold">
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
            className="g-field font-normal tabular-nums"
          />
        </label>
        <button type="submit" disabled={pending} className="g-btn g-btn-primary w-full">
          {pending ? t.processing : t.submit}
        </button>
      </form>
      <Messages state={state} errorId={errorId} />
      {current && (
        <div className="g-card space-y-4 p-4">
          <BookingDetail v={current} locale={locale} />
          {state?.review && <p className="g-info">{reviewMessages[locale].title} · {reviewMessages[locale][state.review]}</p>}
          {state?.dimensions && state.ref && state.last4 && (
            <ReviewForm key={current.bookingRef} locale={locale} refNumber={state.ref} last4={state.last4} dimensions={state.dimensions} />
          )}
          {current.cancel.ok && (
            <form action={action}>
              <input type="hidden" name="intent" value="cancel" />
              <input type="hidden" name="lang" value={locale} />
              <input type="hidden" name="ref" value={state?.ref ?? ""} />
              <input type="hidden" name="last4" value={state?.last4 ?? ""} />
              <button type="submit" disabled={pending} className="g-btn g-btn-danger w-full">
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
    <div className="g-card space-y-4 p-4">
      <Messages state={state} errorId={errorId} />
      <BookingDetail v={v} locale={locale} />
      {v.cancel.ok && (
        <form action={cancel}>
          <input type="hidden" name="bookingRef" value={v.bookingRef} />
          <input type="hidden" name="lang" value={locale} />
          <button type="submit" disabled={cancelling} className="g-btn g-btn-danger w-full">
            {cancelling ? t.processing : t.cancel}
          </button>
        </form>
      )}
    </div>
  );
}
