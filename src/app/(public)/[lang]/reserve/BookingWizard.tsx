"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import type { DraftContext, DraftRef, PreviewResult, Selection, SubmitResult } from "@/server/guest/booking";
import { normalizePhone } from "@/lib/guest-booking";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { previewAction, submitAction } from "./actions";

/**
 * 预约 ②〜⑤ 步。合计金额每次都由服务端计价引擎重算（与下单同源同版本），浏览器只负责显示。
 */
export function BookingWizard({
  draftRef,
  ctx,
  idempotencyKey,
  locale,
}: {
  draftRef: DraftRef;
  ctx: DraftContext;
  idempotencyKey: string;
  locale: Locale;
}) {
  const m = guestMessages[locale];
  const t = m.reserve;
  const yen = commonMessages[locale].yen;
  const firstCourse = ctx.courses.find((c) => c.available)!;
  const [step, setStep] = useState(2);
  const [sel, setSel] = useState<Selection>({
    courseId: firstCourse.courseId,
    extensionMinutes: 0,
    nomination: ctx.nominations[0].code,
    optionIds: [],
    dispatchAreaId: null,
    firstVisit: false,
  });
  const [contact, setContact] = useState({ phone: "", name: "", note: "" });
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [result, setResult] = useState<Extract<SubmitResult, { ok: false }> | null>(null);
  const [pending, startTransition] = useTransition();
  const [submitting, startSubmit] = useTransition();
  const [showErrors, setShowErrors] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const areaRef = useRef<HTMLSelectElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const movedRef = useRef(false);

  // 切换步骤后把焦点移到该步标题（首屏不抢焦点）
  useEffect(() => {
    if (!movedRef.current) return;
    headingRef.current?.focus();
  }, [step]);

  useEffect(() => {
    let alive = true;
    startTransition(async () => {
      const p = await previewAction(draftRef, sel, locale);
      if (alive) setPreview(p);
    });
    return () => {
      alive = false;
    };
  }, [draftRef, sel, locale]);

  const date = businessDateOf(ctx.start, ctx.shop.dayCutoffHour);
  const when = `${formatBusinessDateShort(date, locale)} ${displayHourLabel(ctx.start, date)}〜`;
  const course = ctx.courses.find((c) => c.courseId === sel.courseId)!;
  const phoneOk = normalizePhone(contact.phone) !== null;
  const areaMissing = !!ctx.dispatchAreas && sel.dispatchAreaId === null;

  const goTo = (next: number) => {
    movedRef.current = true;
    setShowErrors(false);
    setStep(next);
  };
  // 「次へ」不置灰：点击时校验，不通过就显示错误并聚焦第一个有问题的输入
  const next = () => {
    if (step === 3 && areaMissing) {
      setShowErrors(true);
      areaRef.current?.focus();
      return;
    }
    if (step === 4 && !phoneOk) {
      setShowErrors(true);
      phoneRef.current?.focus();
      return;
    }
    goTo(step + 1);
  };
  const phoneError = (showErrors || contact.phone !== "") && !phoneOk;

  const toggleOption = (id: string) =>
    setSel((s) => ({ ...s, optionIds: s.optionIds.includes(id) ? s.optionIds.filter((x) => x !== id) : [...s.optionIds, id] }));

  const submit = () =>
    startSubmit(async () => {
      setResult(await submitAction(draftRef, sel, contact, idempotencyKey, locale));
    });

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t.heading}</h1>
      <ol className="flex gap-1 text-xs" aria-label={t.stepsLabel}>
        {t.steps.map((label, i) => (
          <li
            key={label}
            aria-current={i + 1 === step ? "step" : undefined}
            className={`flex-1 rounded px-1 py-1 text-center ${i + 1 === step ? "bg-accent font-bold text-white" : i + 1 < step ? "bg-pink-100" : "bg-gray-100 text-gray-600"}`}
          >
            {i + 1}.{label}
          </li>
        ))}
      </ol>

      <div className="sticky top-0 z-10 flex items-center justify-between rounded border bg-white px-3 py-2 shadow-sm">
        <span className="text-sm">{t.total}</span>
        <span className="text-lg font-bold">
          <span data-total aria-live="polite" aria-atomic="true">
            {preview?.ok ? yen(preview.totalYen) : "-"}
          </span>
          {pending && <span className="ml-1 text-xs font-normal text-gray-500">{t.calculating}</span>}
        </span>
      </div>
      {preview && !preview.ok && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">
          {preview.message}
        </p>
      )}

      <section className="rounded border p-3 text-sm">
        <h2 className="mb-1 font-bold">{t.step1}</h2>
        <p>
          {when}／{ctx.shop.name}／{ctx.cast ? `${ctx.cast.stageName}（${ctx.cast.age}）` : t.free}
          {ctx.cast?.isOuen && ctx.shop.showOuenBadge && (
            <span className="ml-1 rounded bg-sky-100 px-1 text-xs text-sky-800">{guestMessages[locale].badge.ouen}</span>
          )}
        </p>
        <Link
          href={localizedPath(ctx.cast ? `/girl/${ctx.cast.id}` : `/shop/${ctx.shop.slug}/schedule?d=${date}`, locale)}
          className="text-xs text-accent underline"
        >
          {t.changeDate}
        </Link>
      </section>

      {step === 2 && (
        <section className="space-y-3">
          <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">{t.step2}</h2>
          <ul className="space-y-1">
            {ctx.courses.map((c) => (
              <li key={c.courseId}>
                <label className={`flex items-center justify-between rounded border p-3 ${c.available ? "" : "text-gray-500"}`}>
                  <span>
                    <input
                      type="radio"
                      name="course"
                      className="mr-2"
                      disabled={!c.available}
                      checked={sel.courseId === c.courseId}
                      onChange={() => setSel((s) => ({ ...s, courseId: c.courseId, extensionMinutes: 0 }))}
                    />
                    {c.name}（{t.minutes(c.minutes)}）
                    {!c.available && <span className="ml-1 text-xs">{t.notFromHere}</span>}
                  </span>
                  <span>{yen(c.amountYen)}</span>
                </label>
              </li>
            ))}
          </ul>
          {ctx.extensions.length > 0 && (
            <label className="block text-sm">
              {t.extension}
              <select
                className="mt-1 w-full rounded border p-2"
                value={sel.extensionMinutes}
                onChange={(e) => setSel((s) => ({ ...s, extensionMinutes: Number(e.target.value) }))}
              >
                <option value={0}>{t.noExtension}</option>
                {ctx.extensions.map((e) => (
                  <option key={e.minutes} value={e.minutes}>
                    {t.extensionOption(e.minutes, yen(e.amountYen))}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="text-xs text-gray-600">{t.coursePriceNote}</p>
        </section>
      )}

      {step === 3 && (
        <section className="space-y-4">
          <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">{t.step3}</h2>
          <fieldset className="space-y-1">
            <legend className="mb-1 text-sm text-gray-600">{t.nominationKind}</legend>
            {ctx.nominations.map((n) => (
              <label key={n.code} className="flex items-center justify-between rounded border p-3">
                <span>
                  <input
                    type="radio"
                    name="nomination"
                    className="mr-2"
                    checked={sel.nomination === n.code}
                    onChange={() => setSel((s) => ({ ...s, nomination: n.code }))}
                  />
                  {n.label}
                </span>
                <span>{n.amountYen === 0 ? m.price.free : n.amountYen < 0 ? `−${yen(-n.amountYen)}` : `+${yen(n.amountYen)}`}</span>
              </label>
            ))}
            {ctx.cast && <p className="text-xs text-gray-600">{t.castFeeNote}</p>}
          </fieldset>
          {ctx.options.length > 0 && (
            <fieldset className="space-y-1">
              <legend className="mb-1 text-sm text-gray-600">{t.options}</legend>
              {ctx.options.map((o) => {
                const included = o.includedFromCourseMinutes !== null && course.minutes >= o.includedFromCourseMinutes;
                return (
                  <label key={o.optionId} className="flex items-center justify-between rounded border p-3">
                    <span>
                      <input type="checkbox" className="mr-2" checked={sel.optionIds.includes(o.optionId)} onChange={() => toggleOption(o.optionId)} />
                      {o.name}
                    </span>
                    <span>{included ? t.included : o.amountYen === 0 ? m.price.free : `+${yen(o.amountYen)}`}</span>
                  </label>
                );
              })}
            </fieldset>
          )}
          {ctx.dispatchAreas && (
            <label className="block text-sm">
              {t.area}
              <select
                ref={areaRef}
                required
                aria-invalid={showErrors && areaMissing}
                aria-describedby={showErrors && areaMissing ? "area-err" : undefined}
                className="mt-1 w-full rounded border p-2"
                value={sel.dispatchAreaId ?? ""}
                onChange={(e) => setSel((s) => ({ ...s, dispatchAreaId: e.target.value || null }))}
              >
                <option value="">{t.chooseArea}</option>
                {ctx.dispatchAreas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.amountYen !== null ? t.areaFee(a.amountYen === 0 ? m.price.free : yen(a.amountYen)) : ""}
                  </option>
                ))}
              </select>
              <span className="text-xs text-gray-600">{t.areaNote(ctx.shop.name)}</span>
              {showErrors && areaMissing && (
                <span id="area-err" className="block text-xs text-red-700">
                  {m.errors.chooseArea}
                </span>
              )}
            </label>
          )}
          {ctx.admissionFeeYen > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={sel.firstVisit} onChange={(e) => setSel((s) => ({ ...s, firstVisit: e.target.checked }))} />
              {t.firstVisit(yen(ctx.admissionFeeYen))}
            </label>
          )}
        </section>
      )}

      {step === 4 && (
        <section className="space-y-3">
          <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">{t.step4}</h2>
          <div className="text-sm">
          <label htmlFor="guest-phone" className="block">
            {t.phone}
            <span className="ml-1 rounded bg-accent px-1 text-xs text-white">{t.required}</span>
          </label>
            <input
              id="guest-phone"
              ref={phoneRef}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              className="mt-1 w-full rounded border p-2"
              placeholder="090-1234-5678"
              value={contact.phone}
              onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))}
              aria-invalid={phoneError}
              aria-describedby={phoneError ? "phone-help phone-err" : "phone-help"}
            />
            <p id="phone-help" className="text-xs text-gray-500">
              {t.phoneHelp}
            </p>
            {phoneError && (
              <p id="phone-err" className="text-xs text-red-700">
                {t.phoneInvalid}
              </p>
            )}
          </div>
          <label className="block text-sm">
            {t.name}
            <input
              autoComplete="nickname"
              maxLength={50}
              className="mt-1 w-full rounded border p-2"
              value={contact.name}
              onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))}
            />
          </label>
          <label className="block text-sm">
            {t.note}
            <textarea
              maxLength={500}
              rows={3}
              className="mt-1 w-full rounded border p-2"
              value={contact.note}
              onChange={(e) => setContact((c) => ({ ...c, note: e.target.value }))}
            />
          </label>
        </section>
      )}

      {step === 5 && (
        <section className="space-y-3 text-sm">
          <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">{t.step5}</h2>
          <dl className="grid grid-cols-[6em_1fr] gap-y-1">
            <dt className="text-gray-600">{t.when}</dt>
            <dd>
              {when}（{t.minutes(course.minutes + sel.extensionMinutes)}）
            </dd>
            <dt className="text-gray-600">{t.shop}</dt>
            <dd>{ctx.shop.name}</dd>
            <dt className="text-gray-600">{t.girl}</dt>
            <dd>{ctx.cast ? ctx.cast.stageName : t.freeShort}</dd>
            <dt className="text-gray-600">{t.phone}</dt>
            <dd>{contact.phone}</dd>
            {contact.name && (
              <>
                <dt className="text-gray-600">{t.name}</dt>
                <dd>{contact.name}</dd>
              </>
            )}
          </dl>
          {preview?.ok && (
            <table className="w-full border-collapse">
              <tbody>
                {preview.lines.map((l, i) => (
                  <tr key={i}>
                    <th scope="row" className="border p-2 text-left font-normal">{l.label}</th>
                    <td className="border p-2 text-right">{l.amountYen < 0 ? `−${yen(-l.amountYen)}` : yen(l.amountYen)}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row" className="border p-2 text-left">
                    {t.total}
                  </th>
                  <td className="border p-2 text-right font-bold">{yen(preview.totalYen)}</td>
                </tr>
              </tbody>
            </table>
          )}
          {ctx.extraCostNote && <p className="text-xs text-gray-600">{ctx.extraCostNote}</p>}
          <div className="rounded bg-gray-50 p-3 text-xs leading-relaxed">
            <p className="font-bold">{t.flowTitle}</p>
            <p>{t.flow(ctx.shop.phone, ctx.holdMinutes)}</p>
            <p className="mt-1">{ctx.cancelRule}</p>
          </div>
          {result && (
            <p role="alert" className="rounded bg-red-50 p-2 text-red-700">
              {result.message}
            </p>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={submitting || !preview?.ok}
            className="w-full rounded bg-accent py-3 font-bold text-white disabled:opacity-50"
          >
            {submitting ? t.submitting : t.submit}
          </button>
        </section>
      )}

      <div className="flex gap-2">
        {step > 2 && (
          <button type="button" onClick={() => goTo(step - 1)} className="flex-1 rounded border py-3">
            {t.back}
          </button>
        )}
        {step < 5 && (
          <button
            type="button"
            onClick={next}
            disabled={!preview?.ok}
            className="flex-1 rounded bg-accent py-3 font-bold text-white disabled:opacity-50"
          >
            {t.next}
          </button>
        )}
      </div>
    </div>
  );
}
