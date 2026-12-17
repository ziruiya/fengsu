import type { CastPriceTableView, PriceListView } from "@/server/pricing/display";
import { formatGuestHourRange } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";

/**
 * 店铺料金表：数据来自当前生效的价格簿，与下单计价同源同版本。
 * 段落顺序（重新排版批 2026-12-17、docs/relayout-mapping-20261217.md /price）：
 * 基本料金（冒頭説明・入会金・延長・注记）→コース表→指名料→時間帯料金→有料オプション→交通費（暫定案内文）。
 * チェンジ・キャンセル条件と基本プレイの店舗一括データは価格簿に無いため、無い段落は作らない
 * （基本プレイ相当は各女の子ページのプレイ項目とオプションに掲載）。
 */
/**
 * 別途費用の注记を箇条書きで出す（R13）。価格簿の注记は「／」区切りの 1 文で
 * 保たれているため表示側で分割する。交通費に触れる断片は、金額未定の間は
 * 暫定案内文（areaProvisional）に置き換える（「無料エリアあり」等の断定を出さない）。
 */
export function NoteLines({ note, locale = "ja" }: { note: string; locale?: Locale }) {
  const t = guestMessages[locale].price;
  const lines = note
    .split(/[／\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s.includes("出張料金") || s.includes("交通費") ? t.areaProvisional : s));
  if (lines.length === 0) return null;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {[...new Set(lines)].map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}

export function PriceTable({ prices, locale = "ja" }: { prices: PriceListView; locale?: Locale }) {
  const t = guestMessages[locale].price;
  const yen = commonMessages[locale].yen;
  const freeOr = (n: number) => (n === 0 ? t.free : yen(n));
  return (
    <div className="space-y-6 text-sm">
      <div className="space-y-2">
        <p className="g-note">{t.basicIntro}</p>
      </div>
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
          {prices.extraCostNote && <NoteLines note={prices.extraCostNote} locale={locale} />}
        </div>
      )}
      <table className="g-table">
        <caption>{t.courseCaption}</caption>
        <tbody>
          {prices.courses.map((c) => (
            <tr key={c.courseId}>
              <th scope="row">
                {c.name}
                {c.name.includes("キャンペーン") && <p className="text-xs font-normal text-muted">{t.campaignNote}</p>}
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
        <div className="space-y-2">
          <h2 className="text-base font-bold">{t.areaCaption}</h2>
          <p className="g-note">{t.areaProvisional}</p>
        </div>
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
                {r.name.includes("キャンペーン") && <p className="text-xs font-normal text-muted">{t.campaignNote}</p>}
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
