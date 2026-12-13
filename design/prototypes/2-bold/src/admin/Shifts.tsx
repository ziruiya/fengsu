import { GIRLS, NOW, hm, shopById } from "../data";
import { AdminShell } from "./ui";

const DAYS = ["12/13 日", "12/14 月", "12/15 火", "12/16 水", "12/17 木", "12/18 金", "12/19 土"];
const TIMES = [21 * 60, 21 * 60 + 30, 22 * 60, 24 * 60, 25 * 60 + 30, 29 * 60];

export function Shifts() {
  const from = 11 * 60, to = 29 * 60;
  const pct = (t: number) => `${((t - from) / (to - from)) * 100}%`;
  const people = GIRLS.filter((g) => g.home === "komaki" || g.shifts.some((s) => s.shop === "komaki"));
  return (
    <AdminShell title="出勤・班表" active="出勤・班表" dock={null}>
      <div className="days-a" role="tablist" aria-label="日付">
        {DAYS.map((d, i) => <button key={d} role="tab" aria-selected={i === 0}>{d}{i === 1 && <em>応援1</em>}</button>)}
      </div>

      <section className="panel" aria-labelledby="gantt-h">
        <div className="panel-h"><h2 id="gantt-h">12/13（日）の出勤</h2><p>灰色の斜線は移動の余裕（60分）。ほかの店での出勤も同じ行に出ます。</p></div>
        <div className="gantt">
          <div className="gantt-axis">{Array.from({ length: (to - from) / 120 + 1 }, (_, i) => from + i * 120).map((t) => <span key={t} style={{ left: pct(t) }} className="num">{hm(t)}</span>)}</div>
          {people.map((g) => (
            <div className="gantt-row" key={g.id}>
              <span className="gantt-name">{g.name}{g.home !== "komaki" && <small>{shopById(g.home).short}所属</small>}</span>
              <div className="gantt-track">
                {g.shifts.map((s, i) => {
                  const other = s.shop !== "komaki";
                  return (
                    <span key={i}>
                      {other && <span className="gantt-buffer" style={{ left: pct(s.start - 60), width: `calc(${pct(s.start)} - ${pct(s.start - 60)})` }} title="移動の余裕" />}
                      <span className={`gantt-bar${other ? " is-other" : ""}`} style={{ left: pct(s.start), width: `calc(${pct(s.end)} - ${pct(s.start)})`, ["--c" as string]: shopById(s.shop).accent }}>
                        <span className="num">{hm(s.start)}–{hm(s.end)}</span>{other && <b>{shopById(s.shop).short}店へ応援</b>}
                      </span>
                    </span>
                  );
                })}
                {!g.shifts.length && <span className="gantt-off">休み</span>}
              </div>
            </div>
          ))}
          <div className="gantt-row is-draft">
            <span className="gantt-name">しずく<small>申請中</small></span>
            <div className="gantt-track">
              <span className="gantt-bar" style={{ left: pct(20 * 60), width: `calc(${pct(25 * 60)} - ${pct(20 * 60)})`, ["--c" as string]: "#9B573B" }}><span className="num">20:00–25:00</span></span>
              <span className="gantt-bar is-draft" style={{ left: pct(24 * 60), width: `calc(${pct(27 * 60)} - ${pct(24 * 60)})` }}><span className="num">24:00–27:00</span><b>重なり</b></span>
            </div>
          </div>
          <span className="gantt-now" style={{ left: `calc(120px + (100% - 120px) * ${(NOW - from) / (to - from)})` }} aria-hidden />
        </div>
      </section>

      <div className="two">
        <section className="panel" aria-labelledby="edit-h">
          <div className="panel-h"><h2 id="edit-h">出勤を追加・変更</h2></div>
          <div className="formgrid">
            <label className="afield"><span>女の子</span><select defaultValue="rio"><option value="rio">りお</option><option>みお</option></select></label>
            <label className="afield"><span>勤務するお店</span><select><option>小牧店</option><option>岐阜店（応援）</option></select></label>
            <fieldset><legend>開始</legend><div className="segs">{TIMES.slice(0, 3).map((t, i) => <button key={t} aria-pressed={i === 1}><span className="num">{hm(t)}</span></button>)}</div></fieldset>
            <fieldset><legend>終了（翌日は 24:00 以降で表示）</legend><div className="segs">{TIMES.slice(3).map((t, i) => <button key={t} aria-pressed={i === 2}><span className="num">{hm(t)}</span><small>{t >= 1440 ? `翌${hm(t - 1440)}` : ""}</small></button>)}</div></fieldset>
          </div>
          <p className="muted small">時刻はブラウザの設定に関係なく 24 時制・30 時制で表示します（例：25:30＝翌1:30）。</p>
          <button className="abtn abtn-act">出勤を保存</button>
        </section>
        <section className="panel" aria-labelledby="warn-h">
          <div className="panel-h"><h2 id="warn-h">確認が必要</h2></div>
          <ul className="alerts">
            <li className="tone-danger"><b>しずくの申請 24:00–27:00 が既存の出勤と重なっています</b>承認すると 24:00–25:00 が二重になります。</li>
            <li className="tone-warn"><b>ひなた 12/14 岐阜店への応援</b>岐阜店の店長は承認済み。小牧店の確認待ち。</li>
          </ul>
        </section>
      </div>
    </AdminShell>
  );
}
