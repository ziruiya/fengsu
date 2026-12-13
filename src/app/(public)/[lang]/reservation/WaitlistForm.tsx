"use client";

import Link from "next/link";
import { localizedPath } from "@/i18n/routing";
import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import { reviewMessages } from "@/i18n/messages/reviews";
import { formatTokyo } from "@/lib/time/tokyo";
import { lookupWaitlistAction, registerWaitlistAction, type WaitlistFormState } from "./waitlist-actions";

export function WaitlistForm({ locale, slot }: { locale: Locale; slot?: { shop: string; cast: string; start: string; label: string } }) {
  const t = reviewMessages[locale];
  const [state, action, pending] = useActionState<WaitlistFormState, FormData>(
    slot ? registerWaitlistAction.bind(null, slot.shop, slot.cast, slot.start) : lookupWaitlistAction, undefined,
  );
  return (
    <section id={slot ? "waitlist-register" : "waitlist"} className="space-y-3">
      <h2 className="g-h2">{slot ? t.register : t.waitlistLookup}</h2>
      {slot && <p className="g-note">{slot.label} · {formatTokyo(new Date(slot.start))} · {t.waitlistHelp}</p>}
      {state?.error && <p role="alert" className="g-alert">{t[state.error]}</p>}
      {state?.status && <p role="status" className="g-ok">{state.startsAt && formatTokyo(state.startsAt)} · {t[state.status]}</p>}
      {state?.schedulePath && <Link href={localizedPath(state.schedulePath, locale)} className="g-btn g-btn-primary">{t.chooseSlot}</Link>}
      {state?.receipt ? (
        <div role="status" className="g-ok">
          <p>{t.waitlistSaved}</p>
          <p className="break-all font-bold">{t.receipt} {state.receipt}</p>
        </div>
      ) : (
        <form action={action} className="g-card space-y-3 p-4">
          {!slot && <label className="block text-sm font-bold">{t.receipt}
            <input required name="receipt" maxLength={36} autoComplete="off" className="g-field font-normal" />
          </label>}
          <label className="block text-sm font-bold">{t.phone}
            <input required name="phone" type="tel" maxLength={24} autoComplete="tel" className="g-field font-normal" />
          </label>
          <button disabled={pending} className="g-btn g-btn-primary">{slot ? t.register : t.lookup}</button>
        </form>
      )}
    </section>
  );
}
