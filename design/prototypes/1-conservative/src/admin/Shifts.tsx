import { useState } from "react";
import type { Route } from "../router";
import { SHIFT_ROWS, WEEK, NOW, type ShiftRow } from "../data";
import { Shell, Pill, Dl, cx } from "./ui";

const START = 10;
const END = 24;
const HOURS = Array.from({ length: END - START }, (_, i) => START + i);
/** Hour (decimal) → % from the left edge of the time axis. */
const pct = (h: number) => `${((h - START) / (END - START)) * 100}%`;
const span = (a: number, b: number) => `${((b - a) / (END - START)) * 100}%`;
const nowH = (() => { const [h, m] = NOW.split(":").map(Number); return h + m / 60; })();

/** 18.5 → "18:30" */
const hm = (h: number) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
// 営業日 time choices: 10:00 … 25:00 every 30 minutes (翌1時 = 25:00).
const TIMES = Array.from({ length: 31 }, (_, i) => 10 + i * 0.5);

export function Shifts({ r }: { r: Route }) {
  const [day, setDay] = useState(0);
  const [sel, setSel] = useState("きらら");
  const row = SHIFT_ROWS.find((x) => x.cast === sel) ?? SHIFT_ROWS[0];

  return (
    <Shell r={r} active="shifts" title="出勤・班表">
      <div className="ad-toolbar">
        <span className="ad-seg ad-seg--days" role="group" aria-label="日付">
          {WEEK.map((d, i) => (
            <button key={d} type="button" className={cx(day === i && "ad-seg--on")} onClick={() => setDay(i)}>{d}</button>
          ))}
        </span>
        <span className="ad-grow" />
        <button type="button" className="ad-btn ad-btn--act">出勤を追加</button>
      </div>

      <div className="ad-legend">
        <span><i className="ad-lg ad-lg--shift" />出勤</span>
        <span><i className="ad-lg ad-lg--book" />予約</span>
        <span><i className="ad-lg ad-lg--support" />応援（他店から）</span>
        <span><i className="ad-lg ad-lg--move" />店舗間の移動（60分）</span>
        <span><i className="ad-lg ad-lg--now" />現在 {NOW}</span>
      </div>

      <div className="ad-shifts">
        <section className="ad-card ad-card--pad ad-gantt-card">
          <div className="ad-cardhead">
            <h2 className="ad-h3">{WEEK[day]} の出勤 {SHIFT_ROWS.length}名</h2>
            <span className="ad-faint">名前を押すと右で編集</span>
          </div>
          <div className="ad-gantt" role="table" aria-label={`${WEEK[day]} の出勤`}>
            <div className="ad-gantt__row ad-gantt__row--head" role="row">
              <div className="ad-gantt__name" role="columnheader" />
              <div className="ad-gantt__track" role="columnheader">
                {HOURS.map((h) => <span key={h} className="ad-gantt__hour" style={{ left: pct(h) }}>{h}</span>)}
              </div>
            </div>
            {SHIFT_ROWS.map((s) => (
              <div key={s.cast} className={cx("ad-gantt__row", s.cast === sel && "ad-gantt__row--sel")} role="row">
                <button type="button" className="ad-gantt__name" onClick={() => setSel(s.cast)} aria-pressed={s.cast === sel}>
                  {s.cast}{s.support && <Pill tone="prog">応援</Pill>}
                </button>
                <div className="ad-gantt__track" role="cell">
                  {HOURS.map((h) => <span key={h} className="ad-gantt__grid" style={{ left: pct(h) }} />)}
                  <span className={cx("ad-bar", s.support ? "ad-bar--support" : "ad-bar--shift")} style={{ left: pct(s.start), width: span(s.start, s.end) }} title={`${hm(s.start)}〜${hm(s.end)}`} />
                  {s.bookings.map((b) => (
                    <span key={b.label} className="ad-bar ad-bar--book" style={{ left: pct(b.at), width: span(b.at, b.at + b.len) }}>{b.label}</span>
                  ))}
                  {s.move && <span className="ad-bar ad-bar--move" style={{ left: pct(s.move.at), width: span(s.move.at, s.move.at + s.move.len) }}>{s.move.label}</span>}
                  <span className="ad-gantt__now" style={{ left: pct(nowH) }} aria-hidden />
                </div>
              </div>
            ))}
          </div>
        </section>

        <ShiftPanel key={row.cast} row={row} />
      </div>
    </Shell>
  );
}

function ShiftPanel({ row }: { row: ShiftRow }) {
  const [start, setStart] = useState(row.start);
  const [end, setEnd] = useState(row.end);
  const [confirmed, setConfirmed] = useState(false);
  const booked = row.bookings.map((b) => b.label).join("・");
  return (
    <aside className="ad-card ad-card--pad ad-shiftpanel">
      <div className="ad-cardhead">
        <h2 className="ad-h3">{row.cast} の出勤</h2>
        {row.support && <Pill tone="prog">名古屋店から応援</Pill>}
      </div>
      <div className="ad-2col">
        <label className="ad-field">
          <span className="ad-field__label">開始</span>
          <select className="ad-select ad-select--full" value={start} onChange={(e) => setStart(Number(e.target.value))}>
            {TIMES.map((t) => <option key={t} value={t}>{hm(t)}</option>)}
          </select>
        </label>
        <label className="ad-field">
          <span className="ad-field__label">終了</span>
          <select className="ad-select ad-select--full" value={end} onChange={(e) => setEnd(Number(e.target.value))}>
            {TIMES.map((t) => <option key={t} value={t}>{hm(t)}</option>)}
          </select>
        </label>
      </div>
      <p className="ad-small">営業日の時刻で選びます（翌1時は 25:00）。予約が入っている時間帯は短くできません。</p>
      {row.support && (
        <div className="ad-alert ad-alert--warn ad-alert--tight">
          <div>
            <strong>応援の確定には両店の店長の確認が必要です</strong>
            <div>名古屋店：確認済み／小牧店：{confirmed ? "確認済み" : "未確認"}</div>
          </div>
        </div>
      )}
      <Dl labelWidth={104} rows={[
        ["予約", booked || "なし"],
        ...(row.support ? [["同日の他店", "名古屋店 12:00〜17:30（移動 60分を確保済み）"] as [string, string]] : []),
      ]} />
      <div className="ad-shiftpanel__btns">
        <button type="button" className="ad-btn ad-btn--act">保存</button>
        {row.support && (
          <button type="button" className="ad-btn ad-btn--ghost" disabled={confirmed} onClick={() => setConfirmed(true)}>
            {confirmed ? "小牧店として確認済み" : "小牧店として確認"}
          </button>
        )}
        <button type="button" className="ad-btn ad-btn--danger-text">この日の出勤を取り消す</button>
      </div>
    </aside>
  );
}
