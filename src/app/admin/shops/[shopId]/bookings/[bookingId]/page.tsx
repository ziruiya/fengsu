import { CustomerStrip } from "@/components/admin/CustomerStrip";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { businessDateOf, displayHourLabel, formatBusinessDateShort, formatTokyo } from "@/lib/time/tokyo";
import { yen } from "@/lib/format";
import { AdminShell, Flash, Loading, StatusBadge, statusTone } from "@/components/admin/AdminShell";
import { RevealPhone } from "@/components/admin/RevealPhone";
import { canAccessShop } from "@/server/authz";
import { getBookingDetail, shopScope, type BookingDetail } from "@/server/admin/ledger";
import { readFlash } from "../../flash";
import type { Locale } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { adminMessages, type AdminMessages } from "@/i18n/messages/admin";
import { lineLabel } from "@/i18n/content";
import {
  ackAlertAction,
  claimAction,
  completeAction,
  confirmAction,
  dispatchAction,
  logCallAction,
  paymentAction,
  releaseAction,
  revealPhoneAction,
  safetyAction,
  startServiceAction,
  terminateAction,
} from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].titles.booking };
}

export default function BookingPage(props: PageProps<"/admin/shops/[shopId]/bookings/[bookingId]">) {
  return (
    <Suspense fallback={<Loading />}>
      <BookingContent {...props} />
    </Suspense>
  );
}

async function BookingContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/bookings/[bookingId]">) {
  const { shopId, bookingId } = await params;
  const { user, shop } = await requireShopAccess(shopId);
  const locale = await getLocale();
  const t = adminMessages[locale];
  const T = t.booking;
  const money = (n: number) => yen(n, locale);
  const { ok, err } = await readFlash(searchParams);
  const b = await getBookingDetail(user, shopScope(shop), bookingId, locale);
  // 别店的单与不存在的单一样：404（验收⑧）
  if (!b) notFound();
  const canOperate = canAccessShop(user, { id: shop.id, corporationId: shop.corporation_id }, ["staff", "manager"]);
  const isManager = canAccessShop(user, { id: shop.id, corporationId: shop.corporation_id }, ["manager"]);
  const date = businessDateOf(b.startsAt, shop.day_cutoff_hour);
  const hidden = (
    <>
      <input type="hidden" name="shopId" value={shop.id} />
      <input type="hidden" name="bookingId" value={b.id} />
    </>
  );
  const base = `/admin/shops/${shop.id}`;

  return (
    <AdminShell user={user} shop={shop} active="ledger" locale={locale}>
      <p className="text-sm">
        <Link href={`${base}/ledger`} className="underline">
          {T.back}
        </Link>
      </p>
      <Flash ok={ok} err={err} locale={locale} />
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">{T.heading(b.bookingNo)}</h1>
        <StatusBadge label={t.status[b.status]} tone={statusTone(b.status)} />
        <StatusBadge label={t.channel[b.channel]} tone="gray" />
        {b.isOuen && <StatusBadge label={T.ouenFrom(b.homeShopName)} tone="blue" />}
      </header>

      {b.customer && <CustomerStrip customer={b.customer} locale={locale} />}

      {b.status === "expired_store_unhandled" && isManager && !b.alertAcked && (
        <form action={ackAlertAction} className="rounded border border-red-300 bg-red-50 p-3 text-sm">
          {hidden}
          <b>{T.missedTitle}</b>
          {T.missedBody}
          <input name="note" placeholder={T.ackNote} className="mx-2 rounded border p-1" />
          <button className="rounded border border-red-400 px-2 py-0.5">{T.ack}</button>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card title={T.details}>
          <dl className="grid grid-cols-[6rem_1fr] gap-y-1 text-sm">
            <dt className="text-gray-500">{shop.business_type === "dispatch" ? T.arrivalWhen : T.when}</dt>
            <dd>
              {formatBusinessDateShort(date, locale)} {displayHourLabel(b.startsAt, date)}〜{displayHourLabel(b.endsAt, date)}
              {b.actualEndAt && <span className="ml-2 text-xs">{T.actualEnd(displayHourLabel(b.actualEndAt, date))}</span>}
            </dd>
            <dt className="text-gray-500">{T.cast}</dt>
            <dd>{b.castName}</dd>
            {b.dispatchAreaName && (
              <>
                <dt className="text-gray-500">{T.area}</dt>
                <dd>{b.dispatchAreaName}</dd>
              </>
            )}
            {(b.venueKind || b.venueName || b.venueAddress) && (
              <>
                <dt className="text-gray-500">{T.venue}</dt>
                <dd className="break-words">
                  {b.venueKind && <div>{T.venueKinds[b.venueKind]}</div>}
                  {b.venueName && <div>{b.venueName}</div>}
                  {b.venueAddress && <div>{b.venueAddress}</div>}
                </dd>
              </>
            )}
            {b.holdExpiresAt && ["hold_awaiting_call", "calling"].includes(b.status) && (
              <>
                <dt className="text-gray-500">{T.deadline}</dt>
                <dd className="font-bold text-red-700">{formatTokyo(b.holdExpiresAt)}</dd>
              </>
            )}
            <dt className="text-gray-500">{T.claim}</dt>
            <dd>{b.claimedByName ?? t.dash}</dd>
            {b.confirmedAt && (
              <>
                <dt className="text-gray-500">{T.confirmedBy}</dt>
                <dd>
                  {b.confirmedByName} {formatTokyo(b.confirmedAt)}
                </dd>
              </>
            )}
            {b.dispatchedAt && (
              <>
                <dt className="text-gray-500">{T.dispatchedBy}</dt>
                <dd>
                  {b.dispatchedByName} {formatTokyo(b.dispatchedAt)}
                </dd>
              </>
            )}
          </dl>
        </Card>

        <Card title={T.customer}>
          <div className="space-y-2 text-sm">
            <RevealPhone
              masked={b.phoneMasked}
              shopId={shop.id}
              bookingId={b.id}
              action={revealPhoneAction}
              labels={{ reveal: T.reveal, revealed: T.revealed, forbidden: t.err.forbidden, notFound: t.err.not_found }}
            />
            <p>
              {T.name}：{b.customerName ?? t.dash}
            </p>
            <p className="whitespace-pre-wrap">
              {T.note}：{b.customerNote ?? t.dash}
            </p>
            {b.phoneReveals.length > 0 && (
              <details className="text-xs text-gray-600">
                <summary>{T.reveals(b.phoneReveals.length)}</summary>
                <ul>
                  {b.phoneReveals.map((r, i) => (
                    <li key={i}>
                      {formatTokyo(r.at)} {r.actorName ?? t.dash}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </Card>

        <Card title={T.price(b.quote.priceBookVersion)}>
          {b.quote.partySize > 1 && <p className="mb-2 text-sm">人数 {b.quote.partySize} ×{b.quote.partyMultiplierBp / 10_000}</p>}
          <table className="w-full text-sm">
            <tbody>
              {b.quote.lines.map((l, i) => (
                <tr key={i}>
                  <td>{lineLabel(l, locale)}</td>
                  <td className="text-right">{money(l.amountYen)}</td>
                </tr>
              ))}
              <tr className="border-t font-bold">
                <td>{T.total}</td>
                <td className="text-right">{money(b.totalYen)}</td>
              </tr>
            </tbody>
          </table>
        </Card>

        <Card title={T.settlement(t.paymentState[b.paymentState], money(b.netReceivedYen))}>
          {b.payments.length === 0 ? (
            <p className="text-sm text-gray-500">{T.noPayments}</p>
          ) : (
            <ul className="text-sm">
              {b.payments.map((p) => (
                <li key={p.id}>
                  {formatTokyo(p.recordedAt)} {p.kind === "refund" ? T.refund : T.receive} {t.paymentMethod[p.method]}{" "}
                  {p.kind === "refund" ? "−" : ""}
                  {money(p.amountYen)} {p.recordedByName}
                  {p.note && <span className="text-xs text-gray-600">（{p.note}）</span>}
                </li>
              ))}
            </ul>
          )}
          {canOperate && ["in_service", "completed"].includes(b.status) && (
            <form action={paymentAction} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
              {hidden}
              <select name="kind" className="rounded border p-1">
                <option value="receive">{T.receive}</option>
                <option value="refund">{T.refund}</option>
              </select>
              <select name="method" className="rounded border p-1">
                <option value="cash">{t.paymentMethod.cash}</option>
                <option value="card">{t.paymentMethod.card}</option>
                <option value="other">{t.paymentMethod.other}</option>
              </select>
              <input
                name="amount"
                type="number"
                min={1}
                step={1}
                defaultValue={Math.max(b.totalYen - b.netReceivedYen, 0) || undefined}
                className="w-28 rounded border p-1"
                required
              />
              <input name="note" placeholder={T.paymentNote} className="rounded border p-1" />
              <button className="rounded bg-gray-800 px-3 py-1 text-white">{T.record}</button>
            </form>
          )}
          <p className="mt-2 text-xs text-gray-500">{T.paymentHelp}</p>
        </Card>
      </div>

      {canOperate && <Operations b={b} hidden={hidden} date={date} base={base} t={t} locale={locale} />}

      <div className="grid gap-4 md:grid-cols-2">
        <Card title={T.attempts(b.attempts.length)}>
          {b.attempts.length === 0 ? (
            <p className="text-sm text-gray-500">{t.none}</p>
          ) : (
            <ul className="text-sm">
              {b.attempts.map((a) => (
                <li key={a.id}>
                  {formatTokyo(a.calledAt)} {t.callResult[a.result]} {a.staffName}
                  {a.nextContactAt && <span className="text-xs">{T.nextContact(formatTokyo(a.nextContactAt))}</span>}
                  {a.note && <span className="text-xs text-gray-600">「{a.note}」</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={T.history}>
          <ul className="text-sm">
            {b.events.map((e) => (
              <li key={e.id}>
                {formatTokyo(e.at)}{" "}
                {e.kind === "status"
                  ? `${e.fromStatus ? t.status[e.fromStatus] : T.created} → ${e.toStatus ? t.status[e.toStatus] : ""}`
                  : e.kind === "reschedule"
                    ? T.changed
                    : T.memo(String(e.detail.reason ?? ""))}
                <span className="ml-1 text-xs text-gray-500">
                  {e.actorName ?? t.actor[e.actorRole] ?? e.actorRole} ／ {t.source[e.source] ?? e.source}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </AdminShell>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded border p-4">
      <h2 className="mb-2 font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Operations({
  b,
  hidden,
  date,
  base,
  t,
  locale,
}: {
  b: BookingDetail;
  hidden: ReactNode;
  date: string;
  base: string;
  t: AdminMessages;
  locale: Locale;
}) {
  const T = t.booking;
  const holdLike = b.status === "hold_awaiting_call" || b.status === "calling";
  return (
    <section className="space-y-4 rounded border-2 border-gray-300 p-4">
      <h2 className="font-bold">{T.ops}</h2>

      {b.status === "hold_awaiting_call" && (
        <form action={claimAction}>
          {hidden}
          <button className="rounded bg-accent px-4 py-2 text-sm font-bold text-white">{T.claimAndCall}</button>
        </form>
      )}

      {holdLike && (
        <form action={logCallAction} className="flex flex-wrap items-end gap-2 text-sm">
          {hidden}
          <label>
            {T.callResult}
            <select name="result" className="ml-1 rounded border p-1" required>
              {Object.entries(t.callResult).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {T.nextContactLabel}
            <input
              type="datetime-local"
              name="nextContactAt"
              className="ml-1 rounded border p-1"
              defaultValue={b.secondCallDueAt ? toLocalInput(b.secondCallDueAt) : undefined}
            />
          </label>
          <input name="note" placeholder={T.memoPh} className="rounded border p-1" />
          <button className="rounded bg-gray-800 px-3 py-1 text-white">{T.logCall}</button>
        </form>
      )}

      {b.status === "calling" && (
        <form action={confirmAction} className="space-y-2 rounded bg-green-50 p-3 text-sm">
          {hidden}
          <p className="font-bold">{T.readbackTitle}</p>
          <label className="mr-4 inline-flex items-center gap-1">
            <input type="checkbox" name="rb_time" value="1" required /> {T.rbTime}
          </label>
          <label className="mr-4 inline-flex items-center gap-1">
            <input type="checkbox" name="rb_course" value="1" required /> {T.rbCourse}
          </label>
          <label className="mr-4 inline-flex items-center gap-1">
            <input type="checkbox" name="rb_total" value="1" required /> {T.rbTotal(yen(b.totalYen, locale))}
          </label>
          <label className="mr-4 inline-flex items-center gap-1">
            <input type="checkbox" name="rb_cancel" value="1" required /> {T.rbCancel}
          </label>
          {b.venueKind && (
            <label className="ml-4 inline-flex items-center gap-1">
              <input type="checkbox" name="rb_venue" value="1" required /> {T.rbVenue}
            </label>
          )}
          <div>
            <button className="rounded bg-green-700 px-4 py-2 font-bold text-white">{T.confirm}</button>
          </div>
        </form>
      )}

      {b.status === "calling" && (
        <form action={releaseAction}>
          {hidden}
          <button className="text-sm underline">{T.release}</button>
        </form>
      )}

      {b.status === "confirmed" && (
        <form action={dispatchAction}>
          {hidden}
          <button className="rounded bg-sky-700 px-4 py-2 text-sm font-bold text-white">{T.dispatch}</button>
        </form>
      )}

      {b.status === "dispatched" && (
        <form action={startServiceAction}>
          {hidden}
          <button className="rounded bg-sky-700 px-4 py-2 text-sm font-bold text-white">{T.start}</button>
        </form>
      )}

      {b.status === "in_service" && (
        <form action={completeAction} className="flex flex-wrap items-end gap-2 text-sm">
          {hidden}
          <input type="hidden" name="date" value={date} />
          <label>
            {T.actualEndLabel}
            <input name="actualEnd" placeholder={T.endPh} pattern="\d{1,2}:\d{2}" className="ml-1 w-24 rounded border p-1" />
          </label>
          <button className="rounded bg-sky-700 px-4 py-1.5 font-bold text-white">{T.complete}</button>
        </form>
      )}

      {(b.status === "dispatched" || b.status === "in_service") && (
        <form action={safetyAction} className="flex flex-wrap items-end gap-2 text-sm">
          {hidden}
          <input name="note" placeholder={T.safetyPh} className="w-72 rounded border p-1" />
          <button className="rounded border border-red-400 px-3 py-1 text-red-700">{T.safety}</button>
          <span className="text-xs text-gray-500">{T.safetyHelp}</span>
        </form>
      )}

      {(holdLike || b.status === "confirmed") && (
        <p className="text-sm">
          <Link href={`${base}/bookings/new?reschedule=${b.id}`} className="underline">
            {T.reschedule}
          </Link>
        </p>
      )}

      {(holdLike || b.status === "confirmed") && (
        <form action={terminateAction} className="flex flex-wrap items-end gap-2 border-t pt-3 text-sm">
          {hidden}
          <select name="to" className="rounded border p-1" required>
            {holdLike && <option value="invalid_number">{T.term.invalid_number}</option>}
            <option value="cancelled_by_customer">{T.term.cancelled_by_customer}</option>
            <option value="cancelled_by_store">{T.term.cancelled_by_store}</option>
            {holdLike && <option value="rejected">{T.term.rejected}</option>}
            {b.status === "confirmed" && <option value="no_show">{T.term.no_show}</option>}
          </select>
          <input name="reason" placeholder={T.reasonPh} className="w-64 rounded border p-1" />
          <button className="rounded border border-gray-500 px-3 py-1">{T.terminate}</button>
        </form>
      )}
    </section>
  );
}

/** datetime-local 用（東京時間） */
function toLocalInput(d: Date): string {
  return formatTokyo(d).replace(" ", "T");
}
