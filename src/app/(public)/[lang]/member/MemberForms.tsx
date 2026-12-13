"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import { memberMessages } from "@/i18n/messages/member";
import { claimMemberAction, memberAuthAction } from "./actions";

export function MemberAuthForm({ locale, girl }: { locale: Locale; girl: string }) {
  const t = memberMessages[locale];
  const [error, action, pending] = useActionState(memberAuthAction.bind(null, locale, "login"), null);
  return (
    <form action={action} className="g-card space-y-3 p-4">
      {error && <p role="alert" className="g-alert">{error}</p>}
      <input type="hidden" name="girl" value={girl} />
      <label className="block text-sm font-bold">{t.phone}
        <input className="g-field font-normal" name="phone" type="tel" autoComplete="username" required maxLength={40} />
      </label>
      <label className="block text-sm font-bold">{t.password}
        <input className="g-field font-normal" name="password" type="password" autoComplete="current-password" required maxLength={128} />
      </label>
      <button className="g-btn g-btn-primary w-full" disabled={pending}>{t.login}</button>
    </form>
  );
}

export function ClaimForm({ locale }: { locale: Locale }) {
  const t = memberMessages[locale];
  const [error, action, pending] = useActionState(claimMemberAction.bind(null, locale), null);
  return (
    <form action={action} className="g-card space-y-3 p-4">
      {error && <p role="alert" className="g-alert">{error}</p>}
      <label className="block text-sm font-bold">{t.bookingRef}
        <input className="g-field font-normal" name="ref" required maxLength={40} autoComplete="off" />
      </label>
      <label className="block text-sm font-bold">{t.last4}
        <input className="g-field font-normal" name="last4" inputMode="numeric" required maxLength={12} autoComplete="off" />
      </label>
      <button className="g-btn g-btn-primary w-full" disabled={pending}>{t.claimAction}</button>
    </form>
  );
}
