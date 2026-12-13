import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import type { PriceListView } from "@/server/pricing/display";

/** 账单式料金：纸白面上コース行（左名右价、hairline 分隔），其下单列小字清单（指名料・交通費・入会金・注记）。 */
export function PriceBill({ prices, locale }: { prices: PriceListView; locale: Locale }) {
  const t = guestMessages[locale].shop;
  const yen = commonMessages[locale].yen;
  const subRows: { label: string; amountYen: number }[] = [
    ...prices.nominations.map((n) => ({ label: n.label, amountYen: n.amountYen })),
    ...prices.areaFees.map((a) => ({ label: a.name, amountYen: a.amountYen })),
    ...(prices.admissionFeeYen > 0 ? [{ label: t.admissionFee, amountYen: prices.admissionFeeYen }] : []),
  ];
  return (
    <div className="rounded-[2px] border border-line bg-surface">
      <ul>
        {prices.courses.map((c) => (
          <li
            key={c.courseId}
            className="flex min-h-12 items-center justify-between gap-3 border-b border-line px-4 last:border-b-0"
          >
            <span className="text-[15px] leading-[25px]">
              {c.name}（{t.courseMinutes(c.minutes)}）
            </span>
            <span className="text-[15px] leading-[25px] font-semibold tabular-nums">{yen(c.amountYen)}</span>
          </li>
        ))}
      </ul>
      {subRows.length > 0 && (
        <ul className="border-t border-line px-4 py-2">
          {subRows.map((r) => (
            <li
              key={r.label}
              className="flex items-center justify-between gap-3 py-1 text-[13px] leading-[19px] text-muted"
            >
              <span>{r.label}</span>
              <span className="tabular-nums">{yen(r.amountYen)}</span>
            </li>
          ))}
        </ul>
      )}
      {prices.extraCostNote && (
        <p className="border-t border-line px-4 py-2.5 text-[13px] leading-[19px] text-muted">
          {prices.extraCostNote}
        </p>
      )}
    </div>
  );
}
