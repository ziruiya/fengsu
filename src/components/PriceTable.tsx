import { NOMINATION_LABELS, type PriceList } from "@/server/shops";

const yen = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("ja-JP")}円`);

/** 料金表：数据直接来自当前生效的价格版本（与将来的计价同源）。 */
export function PriceTable({ prices }: { prices: PriceList }) {
  return (
    <div className="space-y-3 text-sm">
      <table className="w-full border-collapse">
        <tbody>
          {prices.courses.map((c) => (
            <tr key={c.name}>
              <th className="border p-2 text-left font-normal">{c.name}</th>
              <td className="border p-2 text-right">{yen(c.amountYen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {prices.nominations.length > 0 && (
        <table className="w-full border-collapse">
          <tbody>
            {prices.nominations.map((n) => (
              <tr key={n.code}>
                <th className="border p-2 text-left font-normal">{NOMINATION_LABELS[n.code] ?? n.code}</th>
                <td className="border p-2 text-right">{yen(n.amountYen)}</td>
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
                <th className="border p-2 text-left font-normal">{o.name}</th>
                <td className="border p-2 text-right">{yen(o.amountYen)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-xs text-gray-500">料金版 v{prices.version ?? "-"}（税込・テスト価格）</p>
    </div>
  );
}
