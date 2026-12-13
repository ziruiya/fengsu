import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import {
  addDays,
  businessDateOf,
  displayHourLabel,
  formatBusinessDateShort,
  fromBusinessMinutes,
  parseHourLabel,
} from "@/lib/time/tokyo";
import { yen } from "@/lib/format";
import { AdminShell, Flash, Loading, StatusBadge } from "@/components/admin/AdminShell";
import { getOrderCatalog } from "@/server/admin/catalog";
import { getBookingDetail, isUuid, shopScope } from "@/server/admin/ledger";
import { previewQuote, type QuoteDraft } from "@/server/admin/operations";
import { NOMINATION_CODES, PricingError, type NominationCode, type Quote } from "@/server/pricing/engine";
import { getPool } from "@/server/db";
import { readFlash } from "../../flash";
import { submitPhoneOrder, submitReschedule } from "./actions";
import { getLocale } from "@/i18n/server";
import { adminMessages } from "@/i18n/messages/admin";
import { l10n, lineLabel } from "@/i18n/content";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].titles.newBooking };
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const many = (v: string | string[] | undefined) => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []);

export default function NewBookingPage(props: PageProps<"/admin/shops/[shopId]/bookings/new">) {
  return (
    <Suspense fallback={<Loading />}>
      <NewBookingContent {...props} />
    </Suspense>
  );
}

/**
 * 电话/现场受付（与网页同一台账、同一内核、同一计价引擎）。两步：
 *   ① 选日期・女孩・时间・コース等（GET 表单，可反复调整）→ 服务端算出报价与结束时刻
 *   ② 店员向客人复述 时间・コース・合计・取消规定，四项勾选后才可登记为「予約確定」
 * 带 ?reschedule=<预约id> 时是改期/改コース/改派模式：第②步改为「客人同意」。
 */
async function NewBookingContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/bookings/new">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId, ["staff", "manager"]);
  const locale = await getLocale();
  const t = adminMessages[locale];
  const N = t.newBooking;
  const money = (n: number) => yen(n, locale);
  const { err, sp } = await readFlash(searchParams);
  const scope = shopScope(shop);
  const base = `/admin/shops/${shop.id}`;

  const rescheduleId = one(sp.reschedule);
  const original = rescheduleId && isUuid(rescheduleId) ? await getBookingDetail(user, scope, rescheduleId, locale) : null;
  if (rescheduleId && (!original || !["hold_awaiting_call", "calling", "confirmed"].includes(original.status))) {
    return (
      <AdminShell user={user} shop={shop} active="new" locale={locale}>
        <p className="text-sm">{N.notReschedulable}</p>
      </AdminShell>
    );
  }

  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const date = validDate(one(sp.date)) ?? (original ? businessDateOf(original.startsAt, shop.day_cutoff_hour) : today);
  const catalog = await getOrderCatalog(scope, date);

  // 表单当前值（改期模式下以原单为初值）
  const v = {
    cast: one(sp.cast) ?? original?.castId ?? "",
    start: one(sp.start) ?? (original ? displayHourLabel(original.startsAt, date) : ""),
    course: one(sp.course) ?? original?.quote.courseId ?? "",
    nom: (one(sp.nom) ?? original?.quote.nomination ?? "main") as NominationCode,
    opts: sp.course !== undefined ? many(sp.opt) : (original?.quote.optionIds ?? []),
    ext: Number(one(sp.ext) ?? original?.quote.extensionMinutes ?? 0),
    area: one(sp.area) ?? original?.quote.dispatchAreaId ?? "",
    first: sp.course !== undefined ? one(sp.first) === "1" : (original?.quote.firstVisit ?? false),
  };

  let draft: QuoteDraft | null = null;
  let q: Quote | null = null;
  let previewError: string | null = null;
  if (catalog && v.cast && v.start && v.course) {
    try {
      const minutes = parseHourLabel(v.start);
      if (!NOMINATION_CODES.includes(v.nom)) throw new Error("bad nomination");
      draft = {
        castId: v.cast,
        startsAt: fromBusinessMinutes(date, minutes),
        courseId: v.course,
        nomination: v.nom,
        optionIds: v.opts,
        extensionMinutes: Number.isFinite(v.ext) ? v.ext : 0,
        dispatchAreaId: v.area || null,
        firstVisit: v.first,
      };
      const pointsDiscountYen = -(original?.quote.lines.find((l) => l.kind === "points_discount")?.amountYen ?? 0);
      q = await previewQuote(getPool(), shop.id, draft, pointsDiscountYen, original ? {
        id: original.id, channel: original.channel, partySize: original.quote.partySize,
      } : undefined);
    } catch (e) {
      draft = null;
      previewError = e instanceof PricingError ? `pricing.${e.code}` : "invalid.time_format";
    }
  }
  const endsAt = draft && q ? new Date(draft.startsAt.getTime() + (q.courseMinutes + draft.extensionMinutes) * 60_000) : null;
  const selectedCast = catalog?.casts.find((c) => c.castId === v.cast);
  const fitsFree =
    draft && endsAt && selectedCast
      ? selectedCast.free.some((f) => f.from.getTime() <= draft.startsAt.getTime() && f.to.getTime() >= endsAt.getTime())
      : null;

  return (
    <AdminShell user={user} shop={shop} active="new" locale={locale}>
      <h1 className="text-xl font-bold">{original ? N.rescheduleHeading(original.bookingNo) : N.heading}</h1>
      {original && (
        <p className="text-sm text-gray-600">
          {N.before(
            `${formatBusinessDateShort(businessDateOf(original.startsAt, shop.day_cutoff_hour), locale)} ${displayHourLabel(original.startsAt, businessDateOf(original.startsAt, shop.day_cutoff_hour))}`,
            original.castName,
            original.summary ?? "",
            money(original.totalYen),
          )}
        </p>
      )}
      <Flash err={err} locale={locale} />
      {!catalog ? (
        <p className="text-sm text-red-700">{N.noBook}</p>
      ) : (
        <>
          <form method="get" className="space-y-4 rounded border p-4">
            {original && <input type="hidden" name="reschedule" value={original.id} />}
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-sm">
                {N.date}
                <select name="date" defaultValue={date} className="ml-2 rounded border p-1">
                  {Array.from({ length: 8 }, (_, i) => addDays(today, i)).map((d) => (
                    <option key={d} value={d}>
                      {formatBusinessDateShort(d, locale)}
                    </option>
                  ))}
                </select>
              </label>
              <button className="rounded border px-3 py-1 text-sm" type="submit">
                {N.showDay}
              </button>
            </div>

            <fieldset>
              <legend className="mb-1 text-sm font-bold">{N.castLegend(formatBusinessDateShort(date, locale))}</legend>
              {catalog.casts.length === 0 ? (
                <p className="text-sm text-gray-500">{N.noCasts}</p>
              ) : (
                <ul className="grid gap-1 sm:grid-cols-2">
                  {catalog.casts.map((c) => (
                    <li key={c.castId}>
                      <label className="flex items-start gap-2 rounded border p-2 text-sm">
                        <input type="radio" name="cast" value={c.castId} defaultChecked={c.castId === v.cast} required />
                        <span>
                          <b>{c.stageName}</b> {c.isOuen && <StatusBadge label={t.ouen} tone="blue" />}
                          <br />
                          <span className="text-xs text-gray-600">
                            {N.shifts(
                              c.shifts
                                .map((s) => `${displayHourLabel(s.from, date)}〜${displayHourLabel(s.to, date)}`)
                                .join(", "),
                            )}
                          </span>
                          <br />
                          <span className="text-xs text-green-800">
                            {N.free(
                              c.free.length === 0
                                ? t.none
                                : c.free
                                    .map((f) => `${displayHourLabel(f.from, date)}〜${displayHourLabel(f.to, date)}`)
                                    .join(", "),
                            )}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-1 text-xs text-gray-500">{N.freeHelp}</p>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                {N.start}
                <input
                  name="start"
                  defaultValue={v.start}
                  placeholder={N.startPh}
                  className="mt-1 block w-full rounded border p-1"
                  required
                  pattern="\d{1,2}:\d{2}"
                />
              </label>
              <label className="text-sm">
                {N.course}
                <select name="course" defaultValue={v.course} className="mt-1 block w-full rounded border p-1" required>
                  <option value="">{N.select}</option>
                  {catalog.book.courses.map((c) => (
                    <option key={c.courseId} value={c.courseId}>
                      {l10n(c.name, c.nameZh, locale)}（{t.minutes(c.minutes)}）{money(c.amountYen)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                {N.nomination}
                <select name="nom" defaultValue={v.nom} className="mt-1 block w-full rounded border p-1">
                  {catalog.nominations.map((n) => (
                    <option key={n.code} value={n.code}>
                      {t.nomination[n.code]}（{money(n.amountYen)}）
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                {N.extension}
                <select name="ext" defaultValue={String(v.ext)} className="mt-1 block w-full rounded border p-1">
                  <option value="0">{t.none}</option>
                  {catalog.book.extensions.map((e) => (
                    <option key={e.minutes} value={e.minutes}>
                      {t.minutes(e.minutes)} {money(e.amountYen)}
                    </option>
                  ))}
                </select>
              </label>
              {shop.business_type === "dispatch" && catalog.book.areaFees.length > 0 && (
                <label className="text-sm">
                  {N.area}
                  <select name="area" defaultValue={v.area} className="mt-1 block w-full rounded border p-1">
                    <option value="">{N.select}</option>
                    {catalog.book.areaFees.map((a) => (
                      <option key={a.dispatchAreaId} value={a.dispatchAreaId}>
                        {N.areaFee(l10n(a.name, a.nameZh, locale), money(a.amountYen))}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="first" value="1" defaultChecked={v.first} />
                {N.firstVisit(money(catalog.book.admissionFeeYen))}
              </label>
            </div>
            {catalog.book.options.length > 0 && (
              <fieldset>
                <legend className="mb-1 text-sm font-bold">{N.options}</legend>
                <div className="flex flex-wrap gap-3">
                  {catalog.book.options.map((o) => (
                    <label key={o.optionId} className="flex items-center gap-1 text-sm">
                      <input type="checkbox" name="opt" value={o.optionId} defaultChecked={v.opts.includes(o.optionId)} />
                      {l10n(o.name, o.nameZh, locale)} {money(o.amountYen)}
                      {o.includedFromCourseMinutes && (
                        <span className="text-xs text-gray-500">{N.freeFrom(o.includedFromCourseMinutes)}</span>
                      )}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <button className="rounded bg-gray-800 px-4 py-1.5 text-sm text-white" type="submit">
              {N.calc}
            </button>
          </form>

          {previewError && <Flash err={previewError} locale={locale} />}

          {draft && q && endsAt && (
            <section className="space-y-3 rounded border-2 border-accent p-4">
              <h2 className="font-bold">{N.review}</h2>
              <p className="text-sm">
                {formatBusinessDateShort(date, locale)} {displayHourLabel(draft.startsAt, date)}〜{displayHourLabel(endsAt, date)}{" "}
                {selectedCast?.stageName ?? N.noShiftThatDay}
                {fitsFree === false && <StatusBadge label={N.outsideFree} tone="red" />}
              </p>
              <table className="text-sm">
                <tbody>
                  {q.lines.map((l, i) => (
                    <tr key={i}>
                      <td className="pr-6">{lineLabel(l, locale)}</td>
                      <td className="text-right">{money(l.amountYen)}</td>
                    </tr>
                  ))}
                  <tr className="border-t font-bold">
                    <td className="pr-6">{N.totalWithBook(q.priceBookVersion)}</td>
                    <td className="text-right">{money(q.totalYen)}</td>
                  </tr>
                </tbody>
              </table>
              {catalog.book.extraCostNote && (
                <p className="text-xs text-gray-600">{l10n(catalog.book.extraCostNote, catalog.book.extraCostNoteZh, locale)}</p>
              )}

              <form action={original ? submitReschedule : submitPhoneOrder} className="space-y-3">
                <input type="hidden" name="shopId" value={shop.id} />
                {original && <input type="hidden" name="bookingId" value={original.id} />}
                <input type="hidden" name="date" value={date} />
                <input type="hidden" name="cast" value={draft.castId} />
                <input type="hidden" name="start" value={v.start} />
                <input type="hidden" name="course" value={draft.courseId} />
                <input type="hidden" name="nom" value={draft.nomination} />
                {draft.optionIds.map((o) => (
                  <input key={o} type="hidden" name="opt" value={o} />
                ))}
                <input type="hidden" name="ext" value={draft.extensionMinutes} />
                <input type="hidden" name="area" value={draft.dispatchAreaId ?? ""} />
                <input type="hidden" name="first" value={draft.firstVisit ? "1" : ""} />
                <input type="hidden" name="expectedTotal" value={q.totalYen} />

                {original ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="consent" value="1" required />
                    {N.consent(money(q.totalYen))}
                  </label>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="text-sm">
                        {N.channel}
                        <select name="channel" className="mt-1 block w-full rounded border p-1" defaultValue="phone">
                          <option value="phone">{t.channel.phone}</option>
                          <option value="walk_in">{t.channel.walk_in}</option>
                        </select>
                      </label>
                      <label className="text-sm">
                        {N.phone}
                        <input
                          name="phone"
                          inputMode="tel"
                          autoComplete="off"
                          required
                          className="mt-1 block w-full rounded border p-1"
                        />
                      </label>
                      <label className="text-sm">
                        {N.customerName}
                        <input name="customerName" autoComplete="off" className="mt-1 block w-full rounded border p-1" />
                      </label>
                    </div>
                    {shop.business_type === "dispatch" && (
                      <fieldset className="grid gap-3 sm:grid-cols-3">
                        <legend className="text-sm font-bold">{t.booking.venue}</legend>
                        <label className="text-sm">
                          {t.booking.venueKind}
                          <select name="venueKind" required defaultValue="" className="mt-1 block w-full rounded border p-1">
                            <option value="">—</option>
                            {Object.entries(t.booking.venueKinds).map(([kind, label]) => (
                              <option key={kind} value={kind}>{label}</option>
                            ))}
                          </select>
                        </label>
                        <label className="text-sm">
                          {t.booking.venueName}
                          <input name="venueName" maxLength={200} className="mt-1 block w-full rounded border p-1" />
                        </label>
                        <label className="text-sm">
                          {t.booking.venueAddress}
                          <input name="venueAddress" maxLength={300} autoComplete="off" className="mt-1 block w-full rounded border p-1" />
                        </label>
                      </fieldset>
                    )}
                    <label className="block text-sm">
                      {N.note}
                      <textarea name="note" rows={2} className="mt-1 block w-full rounded border p-1" />
                    </label>
                    <fieldset className="rounded bg-amber-50 p-3 text-sm">
                      <legend className="font-bold">{N.readback}</legend>
                      <label className="mr-4 inline-flex items-center gap-1">
                        <input type="checkbox" name="rb_time" value="1" required /> {t.booking.rbTime}
                      </label>
                      <label className="mr-4 inline-flex items-center gap-1">
                        <input type="checkbox" name="rb_course" value="1" required /> {t.booking.rbCourse}
                      </label>
                      <label className="mr-4 inline-flex items-center gap-1">
                        <input type="checkbox" name="rb_total" value="1" required /> {t.booking.rbTotal(money(q.totalYen))}
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <input type="checkbox" name="rb_cancel" value="1" required /> {t.booking.rbCancel}
                      </label>
                    </fieldset>
                  </>
                )}
                <button className="rounded bg-accent px-4 py-2 text-sm font-bold text-white" type="submit">
                  {original ? N.submitChange : N.submitNew}
                </button>
                {original && (
                  <Link href={`${base}/bookings/${original.id}`} className="ml-4 text-sm underline">
                    {N.cancel}
                  </Link>
                )}
              </form>
            </section>
          )}
        </>
      )}
    </AdminShell>
  );
}

function validDate(v: string | undefined): string | null {
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}
