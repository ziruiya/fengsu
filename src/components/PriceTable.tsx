import type { CastPriceTableView, PriceListView } from "@/server/pricing/display";
import { formatHourLabel } from "@/lib/time/tokyo";

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;
const DAY_KIND_LABELS = { all: "毎日", weekday: "平日", weekend_holiday: "土日祝" } as const;

/** 店铺料金表：数据来自当前生效的价格簿，与下单计价同源同版本。 */
export function PriceTable({ prices }: { prices: PriceListView }) {
  return (
    <div className="space-y-3 text-sm">
      <table className="w-full border-collapse">
        <caption className="text-left text-gray-500">コース料金</caption>
        <tbody>
          {prices.courses.map((c) => (
            <tr key={c.courseId}>
              <th scope="row" className="border p-2 text-left font-normal">{c.name}</th>
              <td className="border p-2 text-right">{yen(c.amountYen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {prices.nominations.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-500">指名料（特別指名料は各キャストのページに記載）</caption>
          <tbody>
            {prices.nominations.map((n) => (
              <tr key={n.code}>
                <th scope="row" className="border p-2 text-left font-normal">{n.label}</th>
                <td className="border p-2 text-right">{yen(n.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.surcharges.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-500">時間帯料金（開始時刻で判定）</caption>
          <tbody>
            {prices.surcharges.map((s, i) => (
              <tr key={i}>
                <th scope="row" className="border p-2 text-left font-normal">
                  {s.label}（{DAY_KIND_LABELS[s.dayKind]} {formatHourLabel(s.fromMinute)}〜{formatHourLabel(s.toMinute)}）
                </th>
                <td className="border p-2 text-right">+{yen(s.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.extensions.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-500">延長</caption>
          <tbody>
            {prices.extensions.map((e) => (
              <tr key={e.minutes}>
                <th scope="row" className="border p-2 text-left font-normal">延長{e.minutes}分</th>
                <td className="border p-2 text-right">{yen(e.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.options.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-500">オプション</caption>
          <tbody>
            {prices.options.map((o) => (
              <tr key={o.name}>
                <th scope="row" className="border p-2 text-left font-normal">
                  {o.name}
                  {o.includedFromCourseMinutes !== null && (
                    <span className="ml-1 text-xs text-gray-500">（{o.includedFromCourseMinutes}分以上のコースは無料）</span>
                  )}
                </th>
                <td className="border p-2 text-right">{o.amountYen === 0 ? "無料" : yen(o.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.areaFees.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="text-left text-gray-500">交通費</caption>
          <tbody>
            {prices.areaFees.map((a) => (
              <tr key={a.name}>
                <th scope="row" className="border p-2 text-left font-normal">{a.name}</th>
                <td className="border p-2 text-right">{a.amountYen === 0 ? "無料" : yen(a.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {prices.admissionFeeYen > 0 && <p>入会金（初回のみ）：{yen(prices.admissionFeeYen)}</p>}
      {prices.extraCostNote && <p>{prices.extraCostNote}</p>}
      <p className="text-xs text-gray-500">料金版 v{prices.version}（税込・テスト価格）</p>
    </div>
  );
}

/** 女孩页料金表：コース×指名种类的合计（コース＋指名料＋特別指名料）。 */
export function CastPriceTable({ table, caption }: { table: CastPriceTableView; caption?: string }) {
  return (
    <div className="space-y-2 text-sm">
      <table className="w-full border-collapse">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            <th scope="col" className="border p-2 text-left font-normal text-gray-600">コース</th>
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
              <th scope="row" className="border p-2 text-left font-normal">{r.name}</th>
              {table.nominations.map((n) => (
                <td key={n.code} className="border p-2 text-right" data-nomination={n.code}>
                  {yen(r.byNomination[n.code]!)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-gray-500">
        指名料・特別指名料込みの合計（時間帯料金・オプション・交通費は別途）。料金版 v{table.version}（税込・テスト価格）
      </p>
    </div>
  );
}
