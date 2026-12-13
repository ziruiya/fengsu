"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import type { DraftContext, DraftRef, PreviewResult, Selection, SubmitResult } from "@/server/guest/booking";
import { memberMessages } from "@/i18n/messages/member";
import type { Redemption } from "@/server/members";
import { normalizePhone } from "@/lib/guest-booking";
import { businessDateOf, displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { OuenBadge } from "@/components/guest/ui";
import { previewAction, submitAction } from "./actions";

/**
 * 预约 ②〜⑤ 步。合计金额每次都由服务端计价引擎重算（与下单同源同版本），浏览器只负责显示。
 */
export function BookingWizard({
  draftRef,
  ctx,
  idempotencyKey,
  locale,
  initialContact,
  redemption,
  heldCoupons,
}: {
  draftRef: DraftRef;
  ctx: DraftContext;
  idempotencyKey: string;
  locale: Locale;
  initialContact?: { phone: string; name: string };
  redemption: Redemption | null;
  heldCoupons: { code: string; title: string; declaration_required: boolean }[];
}) {
  const m = guestMessages[locale];
  const t = m.reserve;
  const pointsText = memberMessages[locale];
  const yen = commonMessages[locale].yen;
  const firstCourse = ctx.courses.find((c) => c.available)!;
  const [step, setStep] = useState(2);
  const [sel, setSel] = useState<Selection>({
    courseId: firstCourse.courseId,
    extensionMinutes: 0,
    nomination: ctx.nominations[0].code,
    optionIds: [],
    dispatchAreaId: null,
    venue: null,
    firstVisit: false,
  });
  const [couponCode, setCouponCode] = useState("");
  const [couponProof, setCouponProof] = useState({ ref: "", last4: "" });
  const [contact, setContact] = useState({ phone: initialContact?.phone ?? "", name: initialContact?.name ?? "", note: "" });
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [result, setResult] = useState<Extract<SubmitResult, { ok: false }> | null>(null);
  const [pending, startTransition] = useTransition();
  const [submitting, startSubmit] = useTransition();
  const [showErrors, setShowErrors] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const areaRef = useRef<HTMLSelectElement>(null);
  const venueKindRef = useRef<HTMLInputElement>(null);
  const venueNameRef = useRef<HTMLInputElement>(null);
  const venueAddressRef = useRef<HTMLInputElement>(null);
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

  const venue = sel.venue;
  const venueIssue = !ctx.dispatchAreas ? null
    : !venue ? { message: m.errors.chooseVenue, field: "kind" }
    : venue.kind === "hotel" && !venue.name.trim() ? { message: m.errors.venueNameRequired, field: "name" }
    : venue.kind !== "hotel" && !venue.address.trim() ? { message: m.errors.venueAddressRequired, field: "address" }
    : null;

  const goTo = (next: number) => {
    movedRef.current = true;
    setShowErrors(false);
    if (next <= 3 && sel.points) setSel((s) => ({ ...s, points: 0 }));
    setStep(next);
  };
  // 「次へ」不置灰：点击时校验，不通过就显示错误并聚焦第一个有问题的输入
  const next = () => {
    if (step === 3 && (areaMissing || venueIssue)) {
      setShowErrors(true);
      if (areaMissing) areaRef.current?.focus();
      else if (venueIssue?.field === "kind") venueKindRef.current?.focus();
      else if (venueIssue?.field === "name") venueNameRef.current?.focus();
      else venueAddressRef.current?.focus();
      return;
    }
    if (step === 4 && !phoneOk) {
      setShowErrors(true);
      phoneRef.current?.focus();
      return;
    }
    goTo(step + 1);
  };
  const subtotal = preview?.ok ? preview.lines.reduce((total, line) =>
    line.kind === "points_discount" ? total : total + line.amountYen, 0) : null;
  const minPoints = redemption ? Math.ceil(redemption.minimum / redemption.unit) * redemption.unit : 0;
  const eligible = redemption && subtotal !== null ? Math.min(redemption.balance, Math.floor(subtotal / redemption.yenPerPoint)) : 0;
  const optionCount = redemption && eligible >= minPoints ? Math.floor((eligible - minPoints) / redemption.unit) + 1 : 0;
  const phoneError = (showErrors || contact.phone !== "") && !phoneOk;

  const toggleOption = (id: string) =>
    setSel((s) => ({ ...s, optionIds: s.optionIds.includes(id) ? s.optionIds.filter((x) => x !== id) : [...s.optionIds, id] }));

  const submit = () =>
    startSubmit(async () => {
      setResult(await submitAction(draftRef, sel, contact, idempotencyKey, locale));
    });

  // 单选/复选卡片：选中时臙脂描边＋淡底，整块可点（≥ 56px 高）
  const choice =
    "flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-xl border bg-surface px-4 py-3 has-[:checked]:border-accent has-[:checked]:bg-accent/5 has-[:checked]:ring-1 has-[:checked]:ring-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50";
  const price = "shrink-0 text-sm font-bold tabular-nums";

  return (
    <div className="space-y-5">
      <h1 className="pt-1 text-2xl font-bold">{t.heading}</h1>
      <div>
        <ol className="flex gap-1.5" aria-label={t.stepsLabel}>
          {t.steps.map((label, i) => (
            <li key={label} aria-current={i + 1 === step ? "step" : undefined} className="flex-1">
              <span className={`block h-1 rounded-full ${i + 1 <= step ? "bg-accent" : "bg-line"}`} aria-hidden="true" />
              <span className="sr-only">
                {i + 1}. {label}
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-1.5 text-xs text-muted tabular-nums" aria-hidden="true">
          {step} / {t.steps.length}　{t.steps[step - 1]}
        </p>
      </div>

      <section className="g-card flex items-start justify-between gap-3 p-4 text-sm">
        <div className="min-w-0">
          <h2 className="sr-only">{t.step1}</h2>
          <p className="text-lg font-bold tabular-nums">{when}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted">
            <span>{ctx.shop.name}</span>
            <span aria-hidden="true">／</span>
            <span className="font-bold text-foreground">{ctx.cast ? `${ctx.cast.stageName}（${ctx.cast.age}）` : t.free}</span>
            {ctx.cast?.isOuen && ctx.shop.showOuenBadge && <OuenBadge locale={locale} />}
          </p>
        </div>
        <Link
          href={localizedPath(ctx.cast ? `/girl/${ctx.cast.id}` : `/shop/${ctx.shop.slug}/schedule?d=${date}`, locale)}
          className="shrink-0 py-1 text-xs g-link"
        >
          {t.changeDate}
        </Link>
      </section>
      {preview && !preview.ok && (
        <p role="alert" className="g-alert">
          {preview.message}
        </p>
      )}

      {step === 2 && (
        <section className="space-y-3">
          <h2 ref={headingRef} tabIndex={-1} className="g-h2 mb-0 outline-none">{t.step2}</h2>
          <ul className="space-y-2">
            {ctx.courses.map((c) => (
              <li key={c.courseId}>
                <label className={choice}>
                  <span className="flex items-center">
                    <input
                      type="radio"
                      name="course"
                      className="mr-3 size-5 shrink-0 accent-accent"
                      disabled={!c.available}
                      checked={sel.courseId === c.courseId}
                      onChange={() => setSel((s) => ({ ...s, courseId: c.courseId, extensionMinutes: 0 }))}
                    />
                    <span>
                      {c.name}（{t.minutes(c.minutes)}）
                      {!c.available && <span className="block text-xs text-muted">{t.notFromHere}</span>}
                    </span>
                  </span>
                  <span className={price}>{yen(c.amountYen)}</span>
                </label>
              </li>
            ))}
          </ul>
          {ctx.extensions.length > 0 && (
            <label className="block text-sm font-bold">
              {t.extension}
              <select
                className="g-field font-normal"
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
          <p className="g-note">{t.coursePriceNote}</p>
        </section>
      )}

      {step === 3 && (
        <section className="space-y-5">
          <h2 ref={headingRef} tabIndex={-1} className="g-h2 mb-0 outline-none">{t.step3}</h2>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-bold">{t.nominationKind}</legend>
            {ctx.nominations.map((n) => (
              <label key={n.code} className={choice}>
                <span className="flex items-center">
                  <input
                    type="radio"
                    name="nomination"
                    className="mr-3 size-5 shrink-0 accent-accent"
                    checked={sel.nomination === n.code}
                    onChange={() => setSel((s) => ({ ...s, nomination: n.code }))}
                  />
                  {n.label}
                </span>
                <span className={price}>{n.amountYen === 0 ? m.price.free : n.amountYen < 0 ? `−${yen(-n.amountYen)}` : `+${yen(n.amountYen)}`}</span>
              </label>
            ))}
            {ctx.cast && <p className="g-note">{t.castFeeNote}</p>}
          </fieldset>
          {ctx.options.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-bold">{t.options}</legend>
              {ctx.options.map((o) => {
                const included = o.includedFromCourseMinutes !== null && course.minutes >= o.includedFromCourseMinutes;
                return (
                  <label key={o.optionId} className={choice}>
                    <span className="flex items-center">
                      <input type="checkbox" className="mr-3 size-5 shrink-0 accent-accent" checked={sel.optionIds.includes(o.optionId)} onChange={() => toggleOption(o.optionId)} />
                      {o.name}
                    </span>
                    <span className={price}>{included ? t.included : o.amountYen === 0 ? m.price.free : `+${yen(o.amountYen)}`}</span>
                  </label>
                );
              })}
            </fieldset>
          )}
          {ctx.dispatchAreas && (
            <label className="block text-sm font-bold">
              {t.area}
              <select
                ref={areaRef}
                required
                aria-invalid={showErrors && areaMissing}
                aria-describedby={showErrors && areaMissing ? "area-err" : undefined}
                className="g-field font-normal"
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
              <span className="mt-1 block g-note font-normal">{t.areaNote(ctx.shop.name)}</span>
              {showErrors && areaMissing && (
                <span id="area-err" className="mt-1 block text-xs font-bold text-[#b42318]">
                  {m.errors.chooseArea}
                </span>
              )}
            </label>
          )}
          {ctx.dispatchAreas && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-bold">{t.venue}</legend>
              {(["hotel", "home", "other"] as const).map((kind) => (
                <label key={kind} className={choice}>
                  <span>
                    <input type="radio" name="venue-kind" className="mr-3 accent-accent"
                      ref={kind === "hotel" ? venueKindRef : undefined}
                      aria-describedby={showErrors && venueIssue?.field === "kind" ? "venue-err" : undefined}
                      checked={venue?.kind === kind}
                      onChange={() => setSel((s) => ({
                        ...s, venue: { name: s.venue?.name ?? "", address: s.venue?.address ?? "", kind },
                      }))} />
                    {t.venueKinds[kind]}
                  </span>
                </label>
              ))}
              {venue && (
                <>
                  <label className="block text-sm font-bold">
                    {t.venueName}
                    <input ref={venueNameRef} className="g-field font-normal" maxLength={200}
                      required={venue.kind === "hotel"} value={venue.name}
                      aria-describedby={showErrors && venueIssue?.field === "name" ? "venue-err" : undefined}
                      onChange={(e) => setSel({ ...sel, venue: { ...venue, name: e.target.value } })} />
                  </label>
                  <label className="block text-sm font-bold">
                    {t.venueAddress}
                    <input ref={venueAddressRef} className="g-field font-normal" maxLength={300}
                      required={venue.kind !== "hotel"} value={venue.address}
                      aria-describedby={showErrors && venueIssue?.field === "address" ? "venue-err" : undefined}
                      onChange={(e) => setSel({ ...sel, venue: { ...venue, address: e.target.value } })} />
                  </label>
                </>
              )}
              {showErrors && venueIssue && <p id="venue-err" role="alert" className="text-xs font-bold text-[#b42318]">{venueIssue.message}</p>}
            </fieldset>
          )}
          {Object.keys(ctx.partyRates).length > 1 && (
            <label className="block text-sm font-bold">
              人数
              <select className="g-field" value={sel.partySize ?? 1}
                onChange={(e) => setSel((s) => ({ ...s, partySize: Number(e.target.value) }))}>
                {Object.entries(ctx.partyRates).map(([size, bp]) => <option key={size} value={size}>{size} ×{bp / 10_000}</option>)}
              </select>
            </label>
          )}
          {ctx.admissionFeeYen > 0 && (
            <label className={`${choice} justify-start text-sm`}>
              <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={sel.firstVisit} onChange={(e) => setSel((s) => ({ ...s, firstVisit: e.target.checked }))} />
              {t.firstVisit(yen(ctx.admissionFeeYen))}
            </label>
          )}
        </section>
      )}

      {step === 4 && (
        <section className="space-y-3">
          <h2 ref={headingRef} tabIndex={-1} className="g-h2 mb-0 outline-none">{t.step4}</h2>
          <fieldset className="space-y-2">
            <legend className="font-bold">{locale === "ja" ? "クーポン" : "优惠券"}</legend>
            {heldCoupons.map((coupon) => (
              <label key={coupon.code} className="block text-sm">
                <input type="checkbox" checked={sel.couponCodes?.includes(coupon.code) ?? false}
                  onChange={(e) => setSel((s) => ({ ...s, couponCodes: e.target.checked
                    ? [...new Set([...(s.couponCodes ?? []), coupon.code])].slice(0, 10)
                    : (s.couponCodes ?? []).filter((code) => code !== coupon.code) }))} /> {coupon.title}
                {coupon.declaration_required && (locale === "ja" ? "（申告制）" : "（需申报）")}
              </label>
            ))}
            <div className="flex items-end gap-2">
              <label className="grow text-sm">{locale === "ja" ? "クーポンコード" : "优惠券码"}
                <input className="g-field" value={couponCode} maxLength={24} onChange={(e) => setCouponCode(e.target.value)} />
              </label>
              <button type="button" className="g-btn g-btn-primary" disabled={!/^[A-Za-z0-9_-]{24}$/.test(couponCode.trim()) || (sel.couponCodes?.length ?? 0) >= 10}
                onClick={() => {
                  setSel((s) => ({ ...s, couponProof, couponCodes: [...new Set([...(s.couponCodes ?? []), couponCode.trim()])] }));
                  setCouponCode("");
                }}>{locale === "ja" ? "追加" : "添加"}</button>
            </div>
            <details className="text-sm">
              <summary>{locale === "ja" ? "別の端末で受け取ったクーポン" : "在其他设备领到的券"}</summary>
              <label>{locale === "ja" ? "予約番号・PIN" : "预约编号及 PIN"}
                <input className="g-field" value={couponProof.ref} maxLength={80} onChange={(e) => setCouponProof({ ...couponProof, ref: e.target.value })} />
              </label>
              <label>{locale === "ja" ? "電話番号の下4桁" : "电话号码末四位"}
                <input className="g-field" value={couponProof.last4} inputMode="numeric" maxLength={8} onChange={(e) => setCouponProof({ ...couponProof, last4: e.target.value })} />
              </label>
            </details>
            {(sel.couponCodes ?? []).filter((code) => !heldCoupons.some((c) => c.code === code)).map((code) => (
              <button type="button" key={code} className="g-link block text-sm"
                onClick={() => setSel((s) => ({ ...s, couponCodes: (s.couponCodes ?? []).filter((c) => c !== code) }))}>
                {locale === "ja" ? "削除" : "移除"} {code}
              </button>
            ))}
            <label className="block text-sm">
              <input type="checkbox" checked={sel.couponDeclared ?? false}
                onChange={(e) => setSel((s) => ({ ...s, couponDeclared: e.target.checked }))} />{" "}
              {locale === "ja" ? "申告制クーポンの利用を申告する" : "申报使用所选的申告制优惠券"}
            </label>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="font-bold">{pointsText.points}</legend>
            {redemption ? (
              <>
                <p className="text-sm tabular-nums">{pointsText.heldPoints} {redemption.balance} pt</p>
                <label className="block text-sm font-bold">
                  {pointsText.usePoints}
                  <input className="g-field font-normal tabular-nums disabled:opacity-50" type="number" min={0} step={redemption.unit}
                    max={subtotal === null ? redemption.balance : Math.max(optionCount ? minPoints + (optionCount - 1) * redemption.unit : 0, sel.points ?? 0)}
                    disabled={redemption.balance < minPoints}
                    value={sel.points ?? 0} onChange={(e) => setSel((s) => ({ ...s, points: Number(e.target.value) }))} />
                  <span className="g-note">
                    {redemption.balance >= minPoints && <>{pointsText.pointUnit} {redemption.unit} pt · </>}
                    {pointsText.pointMinimum.replace("{points}", String(minPoints))}
                  </span>
                </label>
              </>
            ) : (
              <p className="text-sm">
                {pointsText.pointsLoginHint}{" "}
                <Link className="underline" href={localizedPath("/member/login", locale)}>{pointsText.pointsLoginAction}</Link>{" · "}
                <Link className="underline" href={localizedPath("/member/register", locale)}>{pointsText.register}</Link>
              </p>
            )}
          </fieldset>
          {preview && !preview.ok && <p className="g-alert" role="alert">{preview.message}</p>}
          <div className="text-sm">
            <label htmlFor="guest-phone" className="block font-bold">
              {t.phone}
              <span className="ml-1.5 rounded-full bg-accent px-2 py-0.5 text-[11px] text-white">{t.required}</span>
            </label>
            <input
              id="guest-phone"
              ref={phoneRef}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              className="g-field tabular-nums"
              placeholder="090-1234-5678"
              value={contact.phone}
              onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))}
              aria-invalid={phoneError}
              aria-describedby={phoneError ? "phone-help phone-err" : "phone-help"}
            />
            <p id="phone-help" className="mt-1 g-note">
              {t.phoneHelp}
            </p>
            {phoneError && (
              <p id="phone-err" className="mt-1 text-xs font-bold text-[#b42318]">
                {t.phoneInvalid}
              </p>
            )}
          </div>
          <label className="block text-sm font-bold">
            {t.name}
            <input
              autoComplete="nickname"
              maxLength={50}
              className="g-field font-normal"
              value={contact.name}
              onChange={(e) => setContact((c) => ({ ...c, name: e.target.value }))}
            />
          </label>
          <label className="block text-sm font-bold">
            {t.note}
            <textarea
              maxLength={500}
              rows={3}
              className="g-field font-normal"
              value={contact.note}
              onChange={(e) => setContact((c) => ({ ...c, note: e.target.value }))}
            />
          </label>
        </section>
      )}

      {step === 5 && (
        <section className="space-y-4 text-sm">
          <h2 ref={headingRef} tabIndex={-1} className="g-h2 mb-0 outline-none">{t.step5}</h2>
          <dl className="g-dl">
            <dt>{ctx.dispatchAreas ? t.arrivalWhen : t.when}</dt>
            <dd>
              {when}（{t.minutes(course.minutes + sel.extensionMinutes)}）
            </dd>
            <dt>{t.shop}</dt>
            <dd>{ctx.shop.name}</dd>
            {sel.partySize && sel.partySize > 1 ? <><dt>人数</dt><dd>{sel.partySize} ×{ctx.partyRates[sel.partySize] / 10_000}</dd></> : null}
            <dt>{t.girl}</dt>
            <dd>{ctx.cast ? ctx.cast.stageName : t.freeShort}</dd>
            {ctx.dispatchAreas && (
              <>
                <dt>{t.areaShort}</dt>
                <dd>{ctx.dispatchAreas.find((a) => a.id === sel.dispatchAreaId)?.name ?? "-"}</dd>
              </>
            )}
            {ctx.dispatchAreas && venue && (
              <>
                <dt>{t.venue}</dt>
                <dd>{[t.venueKinds[venue.kind], venue.name.trim(), venue.address.trim()].filter(Boolean).join(" ／ ")}</dd>
              </>
            )}
            <dt>{t.phone}</dt>
            <dd>{contact.phone}</dd>
            {contact.name && (
              <>
                <dt>{t.name}</dt>
                <dd>{contact.name}</dd>
              </>
            )}
          </dl>
          {preview?.ok && (
            <table className="g-table">
              <tbody>
                {preview.lines.map((l, i) => (
                  <tr key={i}>
                    <th scope="row">{l.label}</th>
                    <td>{l.amountYen < 0 ? `−${yen(-l.amountYen)}` : yen(l.amountYen)}</td>
                  </tr>
                ))}
                <tr className="g-total">
                  <th scope="row">{t.total}</th>
                  <td>{yen(preview.totalYen)}</td>
                </tr>
              </tbody>
            </table>
          )}
          {ctx.extraCostNote && <p className="g-note">{ctx.extraCostNote}</p>}
          <div className="g-info space-y-1 text-xs leading-relaxed">
            <p className="font-bold">{t.flowTitle}</p>
            <p>{t.flow(ctx.shop.phone, ctx.holdMinutes)}</p>
            <p className="mt-1">{ctx.cancelRule}</p>
          </div>
          {result && (
            <p role="alert" className="g-alert">
              {result.message}
            </p>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={submitting || pending || !preview?.ok}
            className="g-btn g-btn-primary w-full text-base"
          >
            {submitting ? t.submitting : t.submit}
          </button>
        </section>
      )}

      {/* 底部固定条：合计（服务端重算）＋返回／下一步，手机上始终在拇指位置 */}
      <div className="sticky bottom-0 z-20 -mx-4 border-t bg-surface/95 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-xs text-muted">{t.total}</span>
          <span className="text-xl font-bold tabular-nums">
            {pending && <span className="mr-2 text-xs font-normal text-muted">{t.calculating}</span>}
            <span data-total aria-live="polite" aria-atomic="true">
              {preview?.ok ? yen(preview.totalYen) : "-"}
            </span>
          </span>
        </div>
        <div className="flex gap-2">
          {step > 2 && (
            <button type="button" onClick={() => goTo(step - 1)} className="g-btn g-btn-ghost flex-1">
              {t.back}
            </button>
          )}
          {step < 5 && (
            <button type="button" onClick={next} disabled={pending || !preview?.ok} className="g-btn g-btn-primary flex-[2]">
              {t.next}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
