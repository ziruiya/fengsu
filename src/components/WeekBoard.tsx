import { displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import type { CastWeekRow } from "@/server/shops";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";

const LABELS: Record<Locale, { caption: string; name: string; ouen: string; requested: string; frozen: string }> = {
  ja: { caption: "7日間の出勤表", name: "名前", ouen: "応援", requested: "（申請中）", frozen: "（休業で凍結）" },
  zh: { caption: "7 天出勤表", name: "姓名", ouen: "应援", requested: "（申请中）", frozen: "（休假冻结）" },
};

/**
 * 7 日出勤表：女孩一行、营业日一列，时间按 30 小时制显示（客人端与管理端同构）。
 * 只含本店（勤務店）的班次；応援女孩按店铺开关显示「応援」标记。
 */
export function WeekBoard({
  dates,
  casts,
  showRequested = false,
  showOuenBadge = true,
  castHref,
  locale = DEFAULT_LOCALE,
}: {
  dates: string[];
  casts: CastWeekRow[];
  showRequested?: boolean;
  showOuenBadge?: boolean;
  castHref?: (c: CastWeekRow) => string;
  locale?: Locale;
}) {
  const l = LABELS[locale];
  return (
    <div className="overflow-x-auto rounded-lg border bg-surface">
      <table className="min-w-full border-collapse text-xs tabular-nums">
        <caption className="sr-only">{l.caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 border bg-surface p-2 text-left">{l.name}</th>
            {dates.map((d) => (
              <th key={d} scope="col" className="border bg-surface p-2 whitespace-nowrap">
                {formatBusinessDateShort(d, locale)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {casts.map((c) => (
            <tr key={c.castId}>
              <th scope="row" className="sticky left-0 border bg-surface p-2 text-left whitespace-nowrap">
                {castHref ? (
                  <a href={castHref(c)} className="text-accent underline">
                    {c.stageName}
                  </a>
                ) : (
                  c.stageName
                )}
                <span className="ml-1 font-normal text-muted">({c.age})</span>
                {showOuenBadge && c.ouenHere && (
                  <span className="ml-1 rounded-full border border-fuji/40 px-1.5 font-bold text-fuji">{l.ouen}</span>
                )}
              </th>
              {dates.map((d) => {
                const cells = c.shifts[d] ?? [];
                return (
                  <td key={d} className="border p-2 text-center whitespace-nowrap">
                    {cells.length === 0
                      ? "-"
                      : cells.map((s, i) => (
                          <div key={i} className={s.status === "confirmed" ? undefined : "text-orange-600"}>
                            {displayHourLabel(s.from, d)}〜{displayHourLabel(s.to, d)}
                            {showRequested && s.status === "requested" ? l.requested : ""}
                            {showRequested && s.status === "frozen" ? l.frozen : ""}
                          </div>
                        ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
