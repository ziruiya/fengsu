import type { CastPriceTableView, PriceListView } from "@/server/pricing/display";
import { formatHourLabel } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";

/** 店铺料金表：数据来自当前生效的价格簿，与下单计价同源同版本。 */
export function PriceTable({ prices, locale = "ja" }: { prices: PriceListView; locale?: Locale }) {
  const t = guestMessages[locale].price;
  const yen = commonMessages[locale].yen;
  const freeOr = (n: number) => (n === 0 ? t.free : yen(n));
  return (
    <div className="space-y-3 text-sm">
      <table className="w-full border-collapse">
        <caption className="text-left text-gray-600">{t.courseCaption}</caption>
        <tbody>
          {prices.courses.map((c) => (
            <tr key={c.courseId}>
              <th scope="row" className="border p-2 text-left font-normal">
                {c.name}
              </th>
              <td className="border p-2 text-right">{yen(c.amountYen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {prices.nominations.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-600">{t.nominationCaption}</caption>
          <tbody>
            {prices.nominations.map((n) => (
              <tr key={n.code}>
                <th scope="row" className="border p-2 text-left font-normal">
                  {n.label}
                </th>
                <td className="border p-2 text-right">{yen(n.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.surcharges.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-600">{t.surchargeCaption}</caption>
          <tbody>
            {prices.surcharges.map((s, i) => (
              <tr key={i}>
                <th scope="row" className="border p-2 text-left font-normal">
                  {s.label}（{t.dayKind[s.dayKind]} {formatHourLabel(s.fromMinute)}〜{formatHourLabel(s.toMinute)}）
                </th>
                <td className="border p-2 text-right">+{yen(s.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.extensions.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-600">{t.extensionCaption}</caption>
          <tbody>
            {prices.extensions.map((e) => (
              <tr key={e.minutes}>
                <th scope="row" className="border p-2 text-left font-normal">
                  {t.extension(e.minutes)}
                </th>
                <td className="border p-2 text-right">{yen(e.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.options.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-600">{t.optionCaption}</caption>
          <tbody>
            {prices.options.map((o) => (
              <tr key={o.name}>
                <th scope="row" className="border p-2 text-left font-normal">
                  {o.name}
                  {o.includedFromCourseMinutes !== null && (
                    <span className="ml-1 text-xs text-gray-600">{t.includedFrom(o.includedFromCourseMinutes)}</span>
                  )}
                </th>
                <td className="border p-2 text-right">{freeOr(o.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.areaFees.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-600">{t.areaCaption}</caption>
          <tbody>
            {prices.areaFees.map((a) => (
              <tr key={a.name}>
                <th scope="row" className="border p-2 text-left font-normal">
                  {a.name}
                </th>
                <td className="border p-2 text-right">{freeOr(a.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.admissionFeeYen > 0 && <p>{t.admission(yen(prices.admissionFeeYen))}</p>}
      {prices.extraCostNote && <p>{prices.extraCostNote}</p>}
      <p className="text-xs text-gray-600">{t.version(prices.version)}</p>
    </div>
  );
}

/** 女孩页料金表：コース×指名种类的合计（コース＋指名料＋特別指名料）。 */
export function CastPriceTable({ table, caption, locale = "ja" }: { table: CastPriceTableView; caption?: string; locale?: Locale }) {
  const t = guestMessages[locale].price;
  const yen = commonMessages[locale].yen;
  return (
    <div className="space-y-2 text-sm">
      <table className="w-full border-collapse">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            <th scope="col" className="border p-2 text-left font-normal text-gray-600">
              {t.course}
            </th>
            {table.nominations.map((n) => (
              <th key={n.code} scope="col" className="border p-2 text-right font-normal text-gray-600">
                {n.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.courseId} data-course-id={r.courseId}>
              <th scope="row" className="border p-2 text-left font-normal">
                {r.name}
              </th>
              {table.nominations.map((n) => (
                <td key={n.code} className="border p-2 text-right" data-nomination={n.code}>
                  {yen(r.byNomination[n.code]!)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-gray-600">{t.castNote(table.version)}</p>
    </div>
  );
}
