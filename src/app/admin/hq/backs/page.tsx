import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { SignedInBar } from "@/components/SignedInBar";
import { Loading, StatusBadge } from "@/components/admin/AdminShell";
import { yen } from "@/lib/format";
import { addDays, businessDateOf } from "@/lib/time/tokyo";
import { HTML_LANG } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { lineLabel } from "@/i18n/content";
import { adminMessages } from "@/i18n/messages/admin";
import { settlementMessages } from "@/i18n/messages/settlement";
import { getCastBackStatement } from "@/server/dispatch/settlement";
import { canExportBacks, canViewBacks, listCastBackSummary, validRange } from "@/server/settlement/backs";
import { hasRole } from "@/server/authz";
import { canReviewBacks, listBackReviews } from "@/server/settlement/back-reviews";
import { BackReviewDetails } from "./review-details";
import { readFlash } from "@/app/admin/shops/[shopId]/flash";
import { recomputeBacksAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: settlementMessages[await getLocale()].backs.title };
}

export default function BacksPage(props: PageProps<"/admin/hq/backs">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ searchParams }: PageProps<"/admin/hq/backs">) {
  const user = await requireAdmin("/admin/hq/backs");
  if (!canViewBacks(user)) notFound();
  const locale = await getLocale();
  const t = settlementMessages[locale].backs;
  const a = adminMessages[locale];
  const money = (n: number) => yen(n, locale);
  const { ok, err, sp } = await readFlash(searchParams);

  const today = businessDateOf(new Date());
  const monthStart = `${today.slice(0, 8)}01`;
  let from = typeof sp.from === "string" ? sp.from : monthStart;
  let to = typeof sp.to === "string" ? sp.to : today;
  const invalid = !validRange(from, to);
  if (invalid) {
    from = monthStart;
    to = today;
  }
  const castId = typeof sp.cast === "string" && UUID_RE.test(sp.cast) ? sp.cast : null;
  const rows = (await listCastBackSummary(user, from, to, locale))!;
  const canReconcile = hasRole(user, ["hq", "finance"]);
  const [detail, reviews] = await Promise.all([
    castId && !canReconcile ? getCastBackStatement(user, castId, from, to, locale) : null,
    castId && canReconcile ? listBackReviews(user, castId, from, to, locale) : [],
  ]);
  const canReview = canReviewBacks(user);
  const detailCast = castId ? rows.find((r) => r.castId === castId) : undefined;
  const range = `from=${from}&to=${to}`;
  const total = rows.reduce(
    (acc, r) => ({
      bookings: acc.bookings + r.bookings,
      ouen: acc.ouen + r.ouenBookings,
      revenue: acc.revenue + r.revenueYen,
      back: acc.back + r.backYen,
      pending: acc.pending + r.pending,
    }),
    { bookings: 0, ouen: 0, revenue: 0, back: 0, pending: 0 },
  );
  const okRecomputed = ok?.startsWith("recomputed|") ? Number(ok.split("|")[1]) : null;

  return (
    <>
      <SignedInBar user={user} area={a.area} locale={locale} />
      <main lang={HTML_LANG[locale]} className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6">
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/admin" className="text-xs text-gray-500 underline">
            {a.myShops}
          </Link>
          <h1 className="text-xl font-bold">{t.title}</h1>
        </div>
        <p className="text-xs text-gray-500">{t.help}</p>

        {okRecomputed !== null && Number.isInteger(okRecomputed) && (
          <p role="status" className="rounded border border-green-300 bg-green-50 p-2 text-sm">
            {t.recomputed(okRecomputed)}
          </p>
        )}
        {ok === "review" && <p role="status" className="rounded border border-green-300 bg-green-50 p-2 text-sm">{settlementMessages[locale].review.done}</p>}
        {err && (
          <p role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-sm">
            {err === "review" ? settlementMessages[locale].review.error : t.recomputeErr}
          </p>
        )}

        <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
          <label>
            {t.from}
            <input type="date" name="from" defaultValue={from} className="ml-1 rounded border p-1" />
          </label>
          <label>
            {t.to}
            <input type="date" name="to" defaultValue={to} className="ml-1 rounded border p-1" />
          </label>
          <button className="rounded border px-3 py-1">{t.show}</button>
          <Link href={`/admin/hq/backs?from=${addDays(today, -6)}&to=${today}`} className="underline">
            {t.last7}
          </Link>
          <Link href={`/admin/hq/backs?from=${monthStart}&to=${today}`} className="underline">
            {t.thisMonth}
          </Link>
        </form>
        {invalid && (
          <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm">
            {t.invalidRange}
          </p>
        )}

        {castId && (
          <section>
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <h2 className="font-bold">{t.detailTitle(detailCast?.stageName ?? "")}</h2>
              <Link href={`/admin/hq/backs?${range}`} className="text-sm underline">
                {t.back}
              </Link>
            </div>
            {canReconcile ? (
              <BackReviewDetails {...{ reviews, locale, castId, from, to, canReview }} />
            ) : !detail || detail.length === 0 ? (
              <p className="text-sm text-gray-500">{t.empty}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full border text-sm">
                  <thead className="bg-gray-50 text-xs text-gray-600">
                    <tr>
                      <th className="border p-2 text-left">{t.dcol.date}</th>
                      <th className="border p-2 text-left">{t.dcol.shop}</th>
                      <th className="border p-2 text-left">{t.dcol.kind}</th>
                      <th className="border p-2 text-right">{t.dcol.revenue}</th>
                      <th className="border p-2 text-right">{t.dcol.back}</th>
                      <th className="border p-2 text-left">{t.dcol.lines}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.map((d) => (
                      <tr key={d.settlementId} className={d.entryKind === "reversal" ? "text-gray-500" : ""}>
                        <td className="border p-2">{d.businessDate}</td>
                        <td className="border p-2">
                          {d.workingShopName} {d.isOuen && <StatusBadge label={t.ouen} tone="blue" />}
                        </td>
                        <td className="border p-2">{d.entryKind === "accrual" ? t.accrual : t.reversal}{" "}
                          <StatusBadge label={settlementMessages[locale].review.status[d.reviewStatus]} tone="gray" />
                        </td>
                        <td className="border p-2 text-right">{money(d.revenueYen)}</td>
                        <td className="border p-2 text-right">
                          {d.backYen === null ? <span className="text-red-700">{t.notComputed}</span> : money(d.backYen)}
                        </td>
                        <td className="border p-2 text-xs">
                          {d.lines
                            .filter((l) => l.backYen !== 0)
                            .map((l) => `${lineLabel(l, locale)} ${money(l.backYen)}`)
                            .join(" / ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        <section>
          {rows.length === 0 ? (
            <p className="text-sm text-gray-500">{t.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full border text-sm">
                <thead className="bg-gray-50 text-xs text-gray-600">
                  <tr>
                    <th className="border p-2 text-left">{t.col.cast}</th>
                    <th className="border p-2 text-left">{t.col.home}</th>
                    <th className="border p-2 text-right">{t.col.bookings}</th>
                    <th className="border p-2 text-right">{t.col.ouen}</th>
                    <th className="border p-2 text-right">{t.col.revenue}</th>
                    <th className="border p-2 text-right">{t.col.back}</th>
                    <th className="border p-2 text-right">{t.col.pending}</th>
                    <th className="border p-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.castId} className={r.castId === castId ? "bg-blue-50" : ""}>
                      <td className="border p-2">{r.stageName}</td>
                      <td className="border p-2">{r.homeShopName}</td>
                      <td className="border p-2 text-right">{r.bookings}</td>
                      <td className="border p-2 text-right">{r.ouenBookings}</td>
                      <td className="border p-2 text-right">{money(r.revenueYen)}</td>
                      <td className="border p-2 text-right">{money(r.backYen)}</td>
                      <td className={`border p-2 text-right ${r.pending ? "text-red-700" : ""}`}>{r.pending}</td>
                      <td className="border p-2 text-center">
                        <Link href={`/admin/hq/backs?${range}&cast=${r.castId}`} className="underline">
                          {t.detail}
                        </Link>
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-gray-50 font-bold">
                    <td className="border p-2" colSpan={2}>
                      {t.total}
                    </td>
                    <td className="border p-2 text-right">{total.bookings}</td>
                    <td className="border p-2 text-right">{total.ouen}</td>
                    <td className="border p-2 text-right">{money(total.revenue)}</td>
                    <td className="border p-2 text-right">{money(total.back)}</td>
                    <td className="border p-2 text-right">{total.pending}</td>
                    <td className="border p-2" />
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </section>

        {canReview && total.pending > 0 && (
          <form action={recomputeBacksAction} className="space-y-1 text-sm">
            <input type="hidden" name="from" value={from} />
            <input type="hidden" name="to" value={to} />
            <button className="rounded border px-3 py-1">{t.recompute}</button>
            <p className="text-xs text-gray-500">{t.recomputeHelp}</p>
          </form>
        )}

        {canExportBacks(user) ? (
          <form method="post" action="/admin/hq/backs/export" className="text-sm">
            <input type="hidden" name="from" value={from} />
            <input type="hidden" name="to" value={to} />
            <button className="rounded border px-3 py-1">{t.exportCsv}</button>
          </form>
        ) : (
          <p className="text-xs text-gray-500">{t.exportFinanceOnly}</p>
        )}
      </main>
    </>
  );
}
