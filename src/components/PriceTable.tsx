import type { CastPriceTableView, PriceListView } from "@/server/pricing/display";
import { formatGuestHourRange } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";

/**
 * 店铺料金表：数据来自当前生效的价格簿，与下单计价同源同版本。
 * 段落顺序（重新排版批 2026-12-17、docs/relayout-mapping-20261217.md /price）：
 * 基本料金（入会金・延長・注记）→コース表→指名料→時間帯料金→有料オプション→出張料金（交通費）。
 * チェンジ・キャンセル条件と基本プレイの店舗一括データは価格簿に無いため、無い段落は作らない
 * （基本プレイ相当は各女の子ページのプレイ項目とオプションに掲載）。
 */
export function PriceTable({ prices, locale = "ja" }: { prices: PriceListView; locale?: Locale }) {
  const t = guestMessages[locale].price;
  const yen = commonMessages[locale].yen;
  const freeOr = (n: number) => (n === 0 ? t.free : yen(n));
  return (
    <div className="space-y-6 text-sm">
      {(prices.admissionFeeYen > 0 || prices.extensions.length > 0 || prices.extraCostNote) && (
        <div className="space-y-2">
          <table className="g-table">
            <caption>{t.basicCaption}</caption>
            <tbody>
              {prices.admissionFeeYen > 0 && (
                <tr>
                  <th scope="row">{t.admissionLabel}</th>
                  <td>{yen(prices.admissionFeeYen)}</td>
                </tr>
              )}
              {prices.extensions.map((e) => (
                <tr key={e.minutes}>
                  <th scope="row">{t.extension(e.minutes)}</th>
                  <td>{yen(e.amountYen)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {prices.extraCostNote && <p className="g-note">{prices.extraCostNote}</p>}
        </div>
      )}
      <table className="g-table">
        <caption>{t.courseCaption}</caption>
        <tbody>
          {prices.courses.map((c) => (
            <tr key={c.courseId}>
              <th scope="row">
                {c.name}
              </th>
              <td>{yen(c.amountYen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {prices.nominations.length > 0 && (
        <table className="g-table">
          <caption>{t.nominationCaption}</caption>
          <tbody>
            {prices.nominations.map((n) => (
              <tr key={n.code}>
                <th scope="row">
                  {n.label}
                </th>
                <td>{yen(n.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.surcharges.length > 0 && (
        <table className="g-table">
          <caption>{t.surchargeCaption}</caption>
          <tbody>
            {prices.surcharges.map((s, i) => (
              <tr key={i}>
                <th scope="row">
                  {s.label}（{t.dayKind[s.dayKind]} {formatGuestHourRange(s.fromMinute, s.toMinute)}）
                </th>
                <td>+{yen(s.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.options.length > 0 && (
        <table className="g-table">
          <caption>{t.optionCaption}</caption>
          <tbody>
            {prices.options.map((o) => (
              <tr key={o.name}>
                <th scope="row">
                  {o.name}
                  {o.includedFromCourseMinutes !== null && (
                    <span className="ml-1 text-xs text-muted">{t.includedFrom(o.includedFromCourseMinutes)}</span>
                  )}
                </th>
                <td>{freeOr(o.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.areaFees.length > 0 && (
        <table className="g-table">
          <caption>{t.areaCaption}</caption>
          <tbody>
            {prices.areaFees.map((a) => (
              <tr key={a.name}>
                <th scope="row">
                  {a.name}
                </th>
                <td>{freeOr(a.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="g-note">{t.version(prices.version)}</p>
    </div>
  );
}

/** 女孩页料金表：コース×指名种类的合计（コース＋指名料＋特別指名料）。 */
export function CastPriceTable({ table, caption, locale = "ja" }: { table: CastPriceTableView; caption?: string; locale?: Locale }) {
  const t = guestMessages[locale].price;
  const yen = commonMessages[locale].yen;
  return (
    <div className="space-y-2 text-sm">
      <div className="g-scroller -mx-4 overflow-x-auto px-4">
      <table className="g-table min-w-[20rem]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            <th scope="col" className="text-xs text-muted">
              {t.course}
            </th>
            {table.nominations.map((n) => (
              <th key={n.code} scope="col" className="!text-right text-xs text-muted">
                {n.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.courseId} data-course-id={r.courseId}>
              <th scope="row">
                {r.name}
              </th>
              {table.nominations.map((n) => (
                <td key={n.code} data-nomination={n.code}>
                  {yen(r.byNomination[n.code]!)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <p className="g-note">{t.castNote(table.version)}</p>
    </div>
  );
}
