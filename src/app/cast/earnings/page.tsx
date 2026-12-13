import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireCast } from "@/lib/auth/session";
import { getCastBackStatement, type BackStatementLine } from "@/server/dispatch/settlement";
import { getMyContract } from "@/server/cast/portal";
import { addDays, businessDateOf, formatBusinessDateShort, formatTokyo } from "@/lib/time/tokyo";
import { Badge, CastFrame } from "../ui";
import type { Metadata } from "next";
import { getLocale } from "@/i18n/server";
import { castMessages, type CastMessages } from "@/i18n/messages/cast";
import { settlementMessages } from "@/i18n/messages/settlement";
import { commonMessages } from "@/i18n/messages/common";
import { lineLabel } from "@/i18n/content";
import type { Locale } from "@/i18n/config";

export async function generateMetadata(): Promise<Metadata> {
  return { title: castMessages[await getLocale()].titles.earnings };
}

export default function CastEarningsPage({ searchParams }: PageProps<"/cast/earnings">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm">…</p>}>
      <EarningsContent searchParams={searchParams} />
    </Suspense>
  );
}

/** "2026-12" → [月初, 月末]（営業日） */
function monthRange(month: string): [string, string] {
  const first = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return [first, addDays(next, -1)];
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

async function EarningsContent({ searchParams }: { searchParams: PageProps<"/cast/earnings">["searchParams"] }) {
  const user = await requireCast();
  const locale = await getLocale();
  const t = castMessages[locale].earnings;
  const tc = castMessages[locale];
  const yen = commonMessages[locale].yen;
  const sp = await searchParams;
  const thisMonth = businessDateOf(new Date()).slice(0, 7);
  const month = typeof sp.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : thisMonth;
  const [from, to] = monthRange(month);
  const [lines, contract] = await Promise.all([getCastBackStatement(user, user.castId, from, to, locale), getMyContract(user.castId)]);
  // 本人以外は null（ここでは本人なので起きないが、権限判定は関数側が正本）
  if (lines === null) notFound();

  const totalBack = lines.reduce((a, l) => a + (l.backYen ?? 0), 0);
  // 冲正行与其计提行相抵：件数＝计提数−冲正数
  const net = (pred: (l: BackStatementLine) => boolean) =>
    lines.filter(pred).reduce((a, l) => a + (l.entryKind === "accrual" ? 1 : -1), 0);
  const completed = net(() => true);
  const pending = net((l) => l.backYen === null);
  const ouen = net((l) => l.isOuen);
  const byDate = new Map<string, BackStatementLine[]>();
  for (const l of lines) byDate.set(l.businessDate, [...(byDate.get(l.businessDate) ?? []), l]);
  const [y, m] = month.split("-").map(Number);

  return (
    <CastFrame user={user} locale={locale} current="earnings">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h1 className="text-lg font-bold">{t.title(y, m)}</h1>
          <div className="flex gap-3 text-sm">
            <Link href={`/cast/earnings?month=${shiftMonth(month, -1)}`} className="underline">
              {t.prevMonth}
            </Link>
            {month < thisMonth && (
              <Link href={`/cast/earnings?month=${shiftMonth(month, 1)}`} className="underline">
                {t.nextMonth}
              </Link>
            )}
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded border p-3">
            <dt className="text-xs text-gray-600">{t.totalBack}</dt>
            <dd className="text-lg font-bold whitespace-nowrap">{yen(totalBack)}</dd>
          </div>
          <div className="rounded border p-3">
            <dt className="text-xs text-gray-600">{t.completed}</dt>
            <dd className="text-lg font-bold">{t.count(completed)}</dd>
          </div>
          <div className="rounded border p-3">
            <dt className="text-xs text-gray-600">{t.ouen}</dt>
            <dd className="text-lg font-bold">{t.count(ouen)}</dd>
          </div>
        </dl>
        {pending > 0 && (
          <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">
            {t.pending(pending)}
          </p>
        )}
        <p className="mt-2 text-xs text-gray-500">{t.help}</p>
      </section>

      <section>
        <h2 className="mb-2 font-bold">{t.detailTitle}</h2>
        {lines.length === 0 ? (
          <p className="rounded border p-3 text-sm text-gray-600">{t.empty}</p>
        ) : (
          <ol className="space-y-2">
            {[...byDate.entries()].map(([date, items]) => (
              <li key={date} className="rounded border">
                <h3 className="flex justify-between border-b bg-gray-50 px-3 py-1.5 text-sm font-bold">
                  <span>{formatBusinessDateShort(date, locale)}</span>
                  <span>{yen(items.reduce((a, l) => a + (l.backYen ?? 0), 0))}</span>
                </h3>
                <ul className="divide-y">
                  {items.map((l) => (
                    <StatementItem key={l.settlementId} t={tc} locale={locale} yen={yen} line={l} />
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-bold">{t.contractTitle}</h2>
        {contract === null ? (
          <p className="rounded border p-3 text-sm text-gray-600">{t.noContract}</p>
        ) : (
          <div className="rounded border p-3 text-sm">
            <p className="mb-2 text-xs text-gray-600">
              {t.contractVersion(contract.version, formatTokyo(contract.effectiveFrom).slice(0, 10))}
            </p>
            <table className="w-full">
              <tbody>
                {contract.rules.map((r) => (
                  <tr key={r.lineKind} className="border-t">
                    <th className="py-1 text-left font-normal">{t.kinds[r.lineKind] ?? r.lineKind}</th>
                    <td className="py-1 text-right">
                      {r.rateBp > 0 && `${r.rateBp / 100}%`}
                      {r.rateBp > 0 && r.fixedYen > 0 && " ＋ "}
                      {r.fixedYen > 0 && yen(r.fixedYen)}
                      {r.rateBp === 0 && r.fixedYen === 0 && t.none}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-gray-500">{t.notCovered}</p>
          </div>
        )}
      </section>
    </CastFrame>
  );
}

function StatementItem({ t, locale, yen, line: l }: { t: CastMessages; locale: Locale; yen: (n: number) => string; line: BackStatementLine }) {
  const status = settlementMessages[locale].review.status[l.reviewStatus];
  if (l.entryKind === "reversal") {
    return (
      <li className="flex justify-between px-3 py-2 text-sm text-gray-600">
        <span>
          {t.earnings.reversal} {l.workingShopName} <Badge tone={l.reviewStatus === "pending" ? "muted" : "ok"}>{status}</Badge>
          {l.isOuen && <Badge tone="ouen">{t.badge.ouen}</Badge>}
        </span>
        <span>{l.backYen === null ? "—" : yen(l.backYen)}</span>
      </li>
    );
  }
  const backLines = l.lines.filter((x) => x.backYen !== 0);
  return (
    <li className="px-3 py-2 text-sm">
      <div className="flex justify-between">
        <span>
          {l.workingShopName} <Badge tone={l.reviewStatus === "pending" ? "muted" : "ok"}>{status}</Badge>
          {l.isOuen && <Badge tone="ouen">{t.badge.ouen}</Badge>}
          <span className="ml-2 text-xs text-gray-500">{t.earnings.price(yen(l.revenueYen))}</span>
        </span>
        <span className="font-bold">{l.backYen === null ? <Badge tone="warn">{t.earnings.uncalculated}</Badge> : yen(l.backYen)}</span>
      </div>
      {backLines.length > 0 && (
        <ul className="mt-1 text-xs text-gray-600">
          {backLines.map((x, i) => (
            <li key={i} className="flex justify-between">
              <span>
                {x.kind === "adjustment" ? lineLabel(x, locale) : `${t.earnings.kinds[x.kind] ?? x.kind}：${lineLabel(x, locale)}（${yen(x.amountYen)}）`}
              </span>
              <span>{yen(x.backYen)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
