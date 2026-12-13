import { useState } from "react";
import { BOOKINGS, NOW, girlById, hm, yen, type Booking } from "../data";
import { AdminShell } from "./ui";

const LANES: [string, string, (b: Booking) => boolean][] = [
  ["wait", "出発前", (b) => b.status === "confirmed" && !b.date],
  ["go", "移動中", (b) => b.status === "dispatched"],
  ["on", "対応中", (b) => b.status === "in_service"],
];

/** 派遣ボード: a departure board. Only what happens after confirmation lives here. */
export function Dispatch({ q }: { q: URLSearchParams }) {
  const [open, setOpen] = useState(Number(q.get("open") ?? 0));
  const all = BOOKINGS.filter((b) => LANES.some(([, , f]) => f(b))).sort((a, b) => a.start - b.start);
  return (
    <AdminShell title="派遣ボード" active="派遣ボード" dock={null} sub={<> ・出発前 {all.filter(LANES[0][2]).length}・移動中 {all.filter(LANES[1][2]).length}・対応中 {all.filter(LANES[2][2]).length}</>}>
      <section className="dboard" aria-label="本日の派遣">
        <div className="dboard-head">
          <span>開始</span><span>女の子</span><span>行き先</span><span>状態</span><span className="r">残り</span><span />
        </div>
        {LANES.map(([k, label, f]) => {
          const rows = all.filter(f);
          return (
            <div key={k} className="dlane">
              <p className="dlane-h">{label}<span className="num">{rows.length}</span></p>
              {rows.map((b) => {
                const end = b.end;
                const over = b.status === "in_service" && NOW > end;
                const leaveBy = b.start - 20;
                return (
                  <div key={b.no} className={`drow${over ? " is-over" : ""}${open === b.no ? " is-open" : ""}`}>
                    <span className="dtime num">{hm(b.start)}</span>
                    <span className="dwho"><b>{girlById(b.girl).name}</b><small className="num">#{b.no}・{b.course}</small></span>
                    <span className="dwhere">{b.area}<small>{b.place}</small></span>
                    <span className="dstate">
                      {b.status === "confirmed" && <>出発 <span className="num">{hm(leaveBy)}</span> まで</>}
                      {b.status === "dispatched" && <>出発 <span className="num">{hm(b.left!)}</span></>}
                      {b.status === "in_service" && (over ? <b className="over">超過 <span className="num">{NOW - end}</span>分</b> : <>〜<span className="num">{hm(end)}</span></>)}
                    </span>
                    <span className="dleft r num">{b.status === "in_service" ? (over ? `+${NOW - end}` : end - NOW) : b.start - NOW}<small>分</small></span>
                    <span className="dact">
                      {b.status === "confirmed" && <button className="dbtn">派遣した</button>}
                      {b.status === "dispatched" && <button className="dbtn">到着・開始</button>}
                      {b.status === "in_service" && <button className="dbtn dbtn-lamp" aria-expanded={open === b.no} onClick={() => setOpen(open === b.no ? 0 : b.no)}>終了・精算</button>}
                    </span>
                    {over && <p className="dimpact">次の予約に影響：#1101 22:00 みお（電話待ち）。お客様への遅れ連絡が必要なら連絡待ちに入れてください。<button className="dlink">連絡待ちに入れる</button></p>}
                    {open === b.no && (
                      <form className="dfinish" onSubmit={(e) => e.preventDefault()}>
                        <label><span>実際の終了</span><input className="num" defaultValue={hm(NOW)} /></label>
                        <label><span>受け取った金額</span><input className="num" defaultValue={yen(b.total)} /></label>
                        <fieldset><legend>受け取り方法</legend>
                          <div className="dsegs"><button type="button" aria-pressed="true">現金</button><button type="button" aria-pressed="false">カード</button><button type="button" aria-pressed="false">あとで</button></div>
                        </fieldset>
                        <p>予定の合計 <b className="num">{yen(b.total)}</b>円と同じなら、理由の入力はいりません。</p>
                        <button className="dbtn dbtn-lamp" type="submit">終了と入金をまとめて記録</button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </section>
      <p className="muted small" style={{ marginTop: 12 }}>確定前の予約は予約台帳、終わった予約の精算漏れは台帳の「精算待ち」にあります。同じ操作ボタンを二か所には置きません。</p>
    </AdminShell>
  );
}
