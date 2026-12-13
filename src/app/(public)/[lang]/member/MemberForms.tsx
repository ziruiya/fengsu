"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import { memberMessages } from "@/i18n/messages/member";
import { claimMemberAction, memberAuthAction } from "./actions";

export function MemberAuthForm({ locale, mode, corporations, girl }: {
  locale: Locale;
  mode: "login" | "register";
  corporations: { id: string; name: string }[];
  girl: string;
}) {
  const t = memberMessages[locale];
  const register = mode === "register";
  const [error, action, pending] = useActionState(memberAuthAction.bind(null, locale, mode), null);
  return (
    <form action={action} className="g-card space-y-3 p-4">
      {error && <p role="alert" className="g-alert">{error}</p>}
      <input type="hidden" name="girl" value={girl} />
      {register && corporations.length > 1 && (
        <label className="block text-sm font-bold">{t.chain}
          <select name="corporation" className="g-field font-normal" required>
            {corporations.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}
      {register && corporations.length === 1 && <input type="hidden" name="corporation" value={corporations[0].id} />}
      <label className="block text-sm font-bold">{t.phone}
        <input className="g-field font-normal" name="phone" type="tel" autoComplete={register ? "tel" : "username"} required maxLength={40} />
      </label>
      <label className="block text-sm font-bold">{t.password}
        <input className="g-field font-normal" name="password" type="password" autoComplete={register ? "new-password" : "current-password"}
          required minLength={register ? 8 : undefined} maxLength={128} />
      </label>
      {register && (
        <label className="block text-sm font-bold">{t.name}
          <input className="g-field font-normal" name="name" autoComplete="name" required maxLength={50} />
        </label>
      )}
      <button className="g-btn g-btn-primary w-full" disabled={pending}>{register ? t.register : t.login}</button>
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
