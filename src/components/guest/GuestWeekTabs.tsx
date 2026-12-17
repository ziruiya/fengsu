"use client";

import { useState } from "react";

export type GuestWeekShift = { label: string; fromIso: string; toIso: string };
export type GuestWeekCast = {
  castId: string;
  stageName: string;
  age: number;
  href?: string;
  photo: { src: string; srcSet: string; width: number; height: number } | null;
  /** key = 营业日 "YYYY-MM-DD" */
  days: Record<string, GuestWeekShift[]>;
};

/**
 * 客人端 WeekBoard のモバイル形態（390px 対応）：
 * 日付タブで 1 日分だけを出し、各行は写真・名前・年齢・出勤時間・待機/出勤徽章。
 * 横スクロールの 7 列テーブルは md 以上でのみ使う（WeekBoard 側で切替）。
 * 徽章は実データ（班次の開始/終了と現在時刻）からのみ付け、班次が無い日は付けない。
 */
export function GuestWeekTabs({
  dates,
  dateLabels,
  casts,
}: {
  dates: string[];
  dateLabels: Record<string, string>;
  casts: GuestWeekCast[];
}) {
  const [selected, setSelected] = useState(dates[0] ?? "");
  const [now] = useState(() => new Date());
  const badgeFor = (shifts: GuestWeekShift[]): string | null => {
    if (shifts.length === 0) return null;
    const t = now.getTime();
    if (shifts.some((s) => new Date(s.fromIso).getTime() <= t && t < new Date(s.toIso).getTime())) return "出勤中";
    if (shifts.some((s) => new Date(s.fromIso).getTime() > t)) return "待機中";
    return null;
  };
  return (
    <div>
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="日付">
        {dates.map((d) => (
          <button
            key={d}
            type="button"
            role="tab"
            aria-selected={d === selected}
            onClick={() => setSelected(d)}
            className={`min-h-10 shrink-0 rounded-full border px-3 text-sm whitespace-nowrap ${
              d === selected ? "border-accent bg-accent font-bold text-white" : "border-line bg-surface"
            }`}
          >
            {dateLabels[d] ?? d}
          </button>
        ))}
      </div>
      <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-surface">
        {casts.map((c) => {
          const shifts = c.days[selected] ?? [];
          const badge = badgeFor(shifts);
          const name = (
            <>
              <span className="font-bold">{c.stageName}</span>
              <span className="ml-1 text-sm font-normal text-muted">({c.age})</span>
            </>
          );
          return (
            <li key={c.castId} className="flex items-center gap-3 px-3 py-2.5">
              {c.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={c.photo.src}
                  srcSet={c.photo.srcSet}
                  sizes="40px"
                  width={c.photo.width}
                  height={c.photo.height}
                  alt=""
                  loading="lazy"
                  className="aspect-[3/4] w-10 shrink-0 rounded object-cover"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex aspect-[3/4] w-10 shrink-0 items-center justify-center rounded bg-[#3a2433] font-display text-white"
                >
                  {c.stageName.slice(0, 1)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                {c.href ? (
                  <a href={c.href} className="text-accent underline">
                    {name}
                  </a>
                ) : (
                  name
                )}
                <div className="mt-0.5 text-sm tabular-nums">
                  {shifts.length === 0 ? "-" : shifts.map((s) => s.label).join(" / ")}
                </div>
              </div>
              {badge && (
                <span className="shrink-0 rounded-full border border-accent px-2 py-0.5 text-xs font-bold text-accent">
                  {badge}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
