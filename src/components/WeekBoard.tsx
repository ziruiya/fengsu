import { displayHourLabel, formatBusinessDateShort } from "@/lib/time/tokyo";
import type { CastWeekRow } from "@/server/shops";

/** 7 日出勤表：女孩一行、营业日一列，时间按 30 小时制显示（客人端与管理端同构）。 */
export function WeekBoard({
  dates,
  casts,
  showRequested = false,
  castHref,
}: {
  dates: string[];
  casts: CastWeekRow[];
  showRequested?: boolean;
  castHref?: (c: CastWeekRow) => string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className="sticky left-0 border bg-white p-2 text-left">名前</th>
            {dates.map((d) => (
              <th key={d} className="border p-2 whitespace-nowrap">
                {formatBusinessDateShort(d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {casts.map((c) => (
            <tr key={c.shopCastId}>
              <th className="sticky left-0 border bg-white p-2 text-left whitespace-nowrap">
                {castHref ? (
                  <a href={castHref(c)} className="text-accent underline">
                    {c.stageName}
                  </a>
                ) : (
                  c.stageName
                )}
                <span className="ml-1 font-normal text-gray-500">({c.age})</span>
              </th>
              {dates.map((d) => {
                const cells = c.shifts[d] ?? [];
                return (
                  <td key={d} className="border p-2 text-center whitespace-nowrap">
                    {cells.length === 0
                      ? "-"
                      : cells.map((s, i) => (
                          <div key={i} className={s.status === "requested" ? "text-orange-600" : undefined}>
                            {displayHourLabel(s.from, d)}〜{displayHourLabel(s.to, d)}
                            {showRequested && s.status === "requested" ? "（申請中）" : ""}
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
