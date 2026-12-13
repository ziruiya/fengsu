import { Fragment } from "react";
import { StatusBadge } from "@/components/admin/AdminShell";
import type { Locale } from "@/i18n/config";
import { lineLabel } from "@/i18n/content";
import { settlementMessages } from "@/i18n/messages/settlement";
import { yen } from "@/lib/format";
import { formatTokyo } from "@/lib/time/tokyo";
import type { BackReview } from "@/server/settlement/back-reviews";
import { updateBackReviewAction } from "./actions";

export function BackReviewDetails({ reviews, locale, castId, from, to, canReview }: {
  reviews: BackReview[];
  locale: Locale;
  castId: string;
  from: string;
  to: string;
  canReview: boolean;
}) {
  const { backs: t, review: r, payments } = settlementMessages[locale];
  const money = (n: number) => yen(n, locale);
  const action = updateBackReviewAction.bind(null, castId, from, to);
  if (reviews.length === 0) return <p className="text-sm text-gray-500">{t.empty}</p>;

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-500">{r.monthly}</p>
      {reviews.map((review) => {
        const grouped = Map.groupBy(review.entries, (entry) => entry.bookingId);
        const uncalculated = review.entries.some((entry) => entry.active && entry.backYen === null);
        return (
          <section key={review.id} className="space-y-2 rounded border p-3">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <h3 className="font-bold">{review.period} · #{review.id}</h3>
              <StatusBadge label={r.status[review.status]} tone={review.status === "pending" ? "amber" : "green"} />
              <span>{t.total} {money(review.entries.reduce((total, entry) => total + (entry.backYen ?? 0), 0))}</span>
              {review.reviewedAt && (
                <span>{r.reviewedBy} {review.reviewedBy} · {formatTokyo(review.reviewedAt)}</span>
              )}
              {canReview && review.status !== "settled" && (
                <form action={action}>
                  <input type="hidden" name="id" value={review.id} />
                  <input type="hidden" name="revision" value={review.revision} />
                  <button className="rounded border px-2 py-1 disabled:opacity-50" name="step"
                    value={review.status === "pending" ? "review" : "lock"} disabled={uncalculated}>
                    {review.status === "pending" ? r.approve : r.lock}
                  </button>
                </form>
              )}
              {uncalculated && <span className="text-amber-800">{r.missingContract}</span>}
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full border text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-600">
                  <tr>
                    {[r.order, r.payments, t.dcol.back, r.contract].map((label) => <th key={label} className="border p-2">{label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {Array.from(grouped).map(([bookingId, entries]) => (
                    <Fragment key={bookingId}>
                      {entries.map((entry, i) => (
                        <tr key={entry.settlementId} className="align-top">
                          {i === 0 && (
                            <>
                              <td rowSpan={entries.length} className="border p-2">
                                <div>#{entry.bookingNo}</div>
                                <div>{entry.businessDate} · {entry.workingShopName}</div>
                              </td>
                              <td rowSpan={entries.length} className="border p-2 text-xs">
                                {entry.payments.length === 0 ? r.noPayments : (
                                  <>
                                    <ul className="space-y-1">
                                      {entry.payments.map((p) => (
                                        <li key={p.id}>
                                          #{p.id} {p.kind === "receive" ? payments.col.received : payments.col.refunded}
                                          {" · "}{payments.method[p.method]} {money(p.amountYen)}
                                        </li>
                                      ))}
                                    </ul>
                                    <p className="mt-1 font-semibold">
                                      {payments.col.net} {money(entry.payments.reduce((total, p) => total + (p.kind === "receive" ? p.amountYen : -p.amountYen), 0))}
                                    </p>
                                  </>
                                )}
                              </td>
                            </>
                          )}
                          <td className="border p-2">
                            <div>#{entry.settlementId} {entry.reversesId ? `${t.reversal} #${entry.reversesId}` : t.accrual}</div>
                            <div className="font-semibold">{entry.backYen === null ? t.notComputed : money(entry.backYen)}</div>
                            <div className="text-xs text-gray-600">{t.dcol.revenue} {money(entry.revenueYen)}</div>
                            {entry.note && <p className="max-w-xs break-words text-xs">{entry.note}</p>}
                            {canReview && entry.active && entry.backYen !== null && (
                              <details className="mt-2 text-xs">
                                <summary className="cursor-pointer underline">{r.correct}</summary>
                                <form action={action} className="mt-1 grid gap-1">
                                  <input type="hidden" name="id" value={entry.settlementId} />
                                  <label>{r.amount}
                                    <input className="block w-full rounded border p-1" type="number" name="amount"
                                      required min={0} max={2147483647} defaultValue={entry.backYen} />
                                  </label>
                                  <label>{r.reason}
                                    <textarea className="block w-full rounded border p-1" name="reason" required maxLength={500} />
                                  </label>
                                  <button className="rounded border px-2 py-1" name="step" value="correct">{r.correct}</button>
                                </form>
                              </details>
                            )}
                          </td>
                          <td className="border p-2 text-xs">
                            {entry.contract ? (
                              <>
                                <div>{r.version(entry.contract.version)} · {r.effectiveFrom} {formatTokyo(new Date(entry.contract.effectiveFrom))}</div>
                                <div className="break-all text-gray-500">{entry.contract.id}</div>
                                <ul className="mt-1 space-y-1">
                                  {entry.lines.map((line, ix) => (
                                    <li key={ix}>
                                      {lineLabel(line, locale)}{" "}
                                      {line.rateBp !== undefined && line.fixedYen !== undefined && (
                                        <>{money(line.amountYen)} × {line.rateBp / 100}% + {money(line.fixedYen)} → </>
                                      )}
                                      {money(entry.entryKind === "reversal" ? -line.backYen : line.backYen)}
                                    </li>
                                  ))}
                                </ul>
                              </>
                            ) : t.notComputed}
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
