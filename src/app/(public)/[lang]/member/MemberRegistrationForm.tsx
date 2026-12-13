"use client";

import Link from "next/link";
import { useActionState, useState, type FormEvent } from "react";
import type { Locale } from "@/i18n/config";
import { memberMessages, registrationMessages } from "@/i18n/messages/member";
import { localizedPath } from "@/i18n/routing";
import { normalizePhone } from "@/lib/guest-booking";
import { memberAuthAction } from "./actions";

export function MemberRegistrationForm({ locale, corporations }: {
  locale: Locale;
  corporations: { id: string; name: string; smsRequired: boolean }[];
}) {
  const t = memberMessages[locale];
  const r = registrationMessages[locale];
  const available = corporations.find((c) => !c.smsRequired);
  const [step, setStep] = useState(0);
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [corporationId, setCorporationId] = useState(available?.id ?? "");
  const corporation = corporations.find((c) => c.id === corporationId);
  const canRegister = corporation && !corporation.smsRequired;
  const [error, action, pending] = useActionState(memberAuthAction.bind(null, locale, "register"), null);

  function checkPhone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!available) return;
    const normalized = normalizePhone(phone);
    setPhoneError(!normalized);
    if (normalized) {
      setPhone(normalized);
      setStep(2);
    }
  }

  function checkDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canRegister && password.length >= 8 && name.trim()) setStep(3);
  }

  function submitRegistration(form: FormData) {
    if (!canRegister || pending) return;
    form.set("phone", phone);
    form.set("password", password);
    form.set("name", name.trim());
    form.set("corporation", corporationId);
    action(form);
  }

  return (
    <>
      <ol aria-label={r.progress} className="grid grid-cols-5 gap-1 text-center text-xs">
        {r.steps.map((label, index) => (
          <li key={label} aria-current={index === step ? "step" : undefined}
            className={index === step ? "border-b-2 border-accent pb-2 font-bold" : "border-b pb-2"}>
            {label}
          </li>
        ))}
      </ol>
      {step === 0 && (
        <section className="g-card space-y-3 p-4">
          <h2 className="text-lg font-bold">{r.free}</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {r.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}
          </ul>
          <div className="flex flex-wrap gap-3 text-sm">
            <Link className="underline" href={localizedPath("/member/terms", locale)}>{r.terms}</Link>
            <Link className="underline" href={localizedPath("/member/privacy", locale)}>{r.privacy}</Link>
          </div>
          <button type="button" className="g-btn g-btn-primary w-full" onClick={() => setStep(1)}>{r.agree}</button>
        </section>
      )}
      {step === 1 && (
        <form key="phone" onSubmit={checkPhone} className="g-card space-y-3 p-4">
          <label className="block text-sm font-bold">{t.phone}
            <input className="g-field font-normal" name="phone" type="tel" autoComplete="tel" required maxLength={40}
              value={phone} onChange={(event) => setPhone(event.target.value)} aria-describedby="registration-phone-hint"
              disabled={!available} />
          </label>
          <p id="registration-phone-hint" className="g-note">{r.phoneHint}</p>
          {available ? (
            <p className="g-note">{r.passwordMode} {corporations.some((c) => c.smsRequired) && r.mixedChains}</p>
          ) : (
            <p role="alert" className="g-alert">{corporations.length ? t.smsUnavailable : r.noChains}</p>
          )}
          {phoneError && <p role="alert" className="g-alert">{r.phoneError}</p>}
          <button className="g-btn g-btn-primary w-full" disabled={!available}>{r.next}</button>
          <button type="button" className="g-btn g-btn-ghost" onClick={() => setStep(0)}>{r.back}</button>
        </form>
      )}
      {step === 2 && (
        <form key="details" onSubmit={checkDetails} className="g-card space-y-3 p-4">
          <label className="block text-sm font-bold">{t.password}
            <input className="g-field font-normal" name="password" type="password" autoComplete="new-password"
              required minLength={8} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)}
              aria-describedby="registration-password-hint" />
          </label>
          <p id="registration-password-hint" className="g-note">{r.passwordHint}</p>
          <label className="block text-sm font-bold">{t.name}
            <input className="g-field font-normal" name="name" autoComplete="name" required pattern=".*\S.*" maxLength={50}
              value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          {corporations.length > 1 && (
            <label className="block text-sm font-bold">{t.chain}
              <select className="g-field font-normal" name="corporation" value={corporationId}
                onChange={(event) => setCorporationId(event.target.value)}>
                {corporations.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          {!canRegister && <p role="alert" className="g-alert">{t.smsUnavailable}</p>}
          <button className="g-btn g-btn-primary w-full" disabled={!canRegister}>{r.next}</button>
          <button type="button" className="g-btn g-btn-ghost" onClick={() => setStep(1)}>{r.back}</button>
        </form>
      )}
      {step === 3 && canRegister && (
        <form key="confirm" action={submitRegistration} className="g-card space-y-3 p-4">
          {error && <p role="alert" className="g-alert">{error}</p>}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="font-bold">{t.phone}</dt><dd>{phone}</dd>
            <dt className="font-bold">{t.password}</dt><dd>••••••••</dd>
            <dt className="font-bold">{t.name}</dt><dd className="break-all">{name.trim()}</dd>
            <dt className="font-bold">{t.chain}</dt><dd>{corporation.name}</dd>
          </dl>
          <button className="g-btn g-btn-primary w-full" disabled={pending}>{r.submit}</button>
          <div className="flex flex-wrap gap-2">
            {r.steps.slice(0, 3).map((label, index) => (
              <button key={label} type="button" className="g-btn g-btn-ghost" disabled={pending}
                onClick={() => setStep(index)}>{r.edit(label)}</button>
            ))}
          </div>
        </form>
      )}
    </>
  );
}
