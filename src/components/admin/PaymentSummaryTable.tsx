import { yen } from "@/lib/format";
import type { Locale } from "@/i18n/config";
import { settlementMessages } from "@/i18n/messages/settlement";
import type { PaymentSummary } from "@/server/settlement/payments";

/** 日报用：按收款方式汇总 + 卡手续费估算（店铺承担） */
export function PaymentSummaryTable({ summary, locale }: { summary: PaymentSummary; locale: Locale }) {
  const t = settlementMessages[locale].payments;
  const money = (n: number) => yen(n, locale);
  const pct = (summary.cardFeeBp / 100).toFixed(2).replace(/\.?0+$/, "");
  return (
    <section>
      <h2 className="mb-1 font-bold">{t.title}</h2>
      <table className="w-full border-collapse text-sm">
        <thead className="bg-gray-50 text-xs text-gray-600">
          <tr>
            <th className="border p-2 text-left">{t.col.method}</th>
            <th className="border p-2 text-right">{t.col.count}</th>
            <th className="border p-2 text-right">{t.col.received}</th>
            <th className="border p-2 text-right">{t.col.refunded}</th>
            <th className="border p-2 text-right">{t.col.net}</th>
          </tr>
        </thead>
        <tbody>
          {summary.methods.map((m) => (
            <tr key={m.method}>
              <td className="border p-2">{t.method[m.method]}</td>
              <td className="border p-2 text-right">{m.count}</td>
              <td className="border p-2 text-right">{money(m.receivedYen)}</td>
              <td className="border p-2 text-right">{money(m.refundedYen)}</td>
              <td className="border p-2 text-right">{money(m.netYen)}</td>
            </tr>
          ))}
          <tr className="bg-gray-50 font-bold">
            <td className="border p-2" colSpan={4}>
              {t.total}
            </td>
            <td className="border p-2 text-right">{money(summary.totalNetYen)}</td>
          </tr>
          {summary.cardFeeBp > 0 && (
            <>
              <tr>
                <td className="border p-2" colSpan={4}>
                  {t.cardFee(pct)}
                </td>
                <td className="border p-2 text-right">−{money(summary.cardFeeYen)}</td>
              </tr>
              <tr className="font-bold">
                <td className="border p-2" colSpan={4}>
                  {t.netAfterFee}
                </td>
                <td className="border p-2 text-right">{money(summary.netAfterFeeYen)}</td>
              </tr>
            </>
          )}
        </tbody>
      </table>
      {summary.cardFeeBp === 0 && <p className="mt-1 text-xs text-gray-500">{t.cardFeeUnset}</p>}
    </section>
  );
}
