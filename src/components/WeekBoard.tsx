import { displayHourLabel, formatBusinessDateShort, formatGuestDisplayRange } from "@/lib/time/tokyo";
import type { CastWeekRow } from "@/server/shops";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";

const LABELS: Record<Locale, { caption: string; name: string; requested: string; frozen: string }> = {
  ja: { caption: "7日間の出勤表", name: "名前", requested: "（申請中）", frozen: "（休業で凍結）" },
};

/**
 * 7 日出勤表：女孩一行、营业日一列。只含本店（勤務店）的班次。
 * 管理端（既定）は 30 小时制の内部表記、客人端（guest）は「翌4:00」表記。
 */
export function WeekBoard({
  dates,
  casts,
  showRequested = false,
  castHref,
  guest = false,
  locale = DEFAULT_LOCALE,
}: {
  dates: string[];
  casts: CastWeekRow[];
  showRequested?: boolean;
  /** 客人端表示：24時以降を「翌H:MM」にする（管理端は既定の30時間制のまま） */
  guest?: boolean;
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
              </th>
              {dates.map((d) => {
                const cells = c.shifts[d] ?? [];
                return (
                  <td key={d} className="border p-2 text-center whitespace-nowrap">
                    {cells.length === 0
                      ? "-"
                      : cells.map((s, i) => (
                          <div key={i} className={s.status === "confirmed" ? undefined : "text-orange-600"}>
                            {guest ? formatGuestDisplayRange(s.from, s.to, d) : `${displayHourLabel(s.from, d)}〜${displayHourLabel(s.to, d)}`}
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
