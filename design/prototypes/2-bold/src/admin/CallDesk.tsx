import { useState } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { CUSTOMERS, GIRLS, NOW, freeSlots, hm, shopById, yen } from "../data";
import { AdminShell } from "./ui";

/** 電話受付: number first → customer strip → pick a free cell → course → recite → register (one submit). */
export function CallDesk({ q }: { q: URLSearchParams }) {
  const shop = shopById("komaki");
  const cust = CUSTOMERS.find((c) => c.id === (q.get("c") ?? "c01"))!;
  const blocked = cust.flag === "受付不可";
  const girls = GIRLS.filter((g) => g.shifts.some((s) => s.shop === "komaki" && s.end > NOW));
  const [pick, setPick] = useState<{ g: string; t: number }>({ g: "aoi", t: 21 * 60 + 30 });
  const [course, setCourse] = useState(1);
  const [nom, setNom] = useState("regular");
  const [area, setArea] = useState(1);
  const g = GIRLS.find((x) => x.id === pick.g)!;
  const n = shop.nominations.find((x) => x.key === nom)!;
  const total = shop.courses[course].price + n.fee + (nom === "free" ? 0 : g.special) + shop.areas[area].fee;
  const from = 21 * 60, to = 29 * 60;
  const cols: number[] = []; for (let t = from; t < to; t += 30) cols.push(t);

  return (
    <AdminShell title="電話受付" active="電話受付" dock={null}>
      <div className="desk">
        <section className="desk-call">
          <label className="desk-tel">
            <span>着信番号</span>
            <input defaultValue={cust.phone} inputMode="tel" aria-describedby="tel-hint" />
          </label>
          <p id="tel-hint" className="muted small">番号を入れるとお客様の情報がすぐ出ます。最後にもう一度聞き直す必要はありません。</p>
          {blocked ? (
            <div className="banner banner-danger" role="alert">
              <AlertTriangle size={18} aria-hidden />
              <div><b>受付不可のお客様です（{cust.nick}）</b>理由：{cust.note}。受付する場合は店長の判断が必要です。</div>
            </div>
          ) : (
            <div className="cust-strip">
              <div><b>{cust.nick} 様</b>{cust.flag && <span className="bd bd-ok">{cust.flag}</span>}<span className="muted"> 来店 {cust.visits}回・最終 {cust.last}・よく指名：{cust.fav}</span></div>
              {cust.note && <p className="cust-note">メモ：{cust.note}</p>}
              <div className="cust-actions">
                <button className="abtn abtn-ghost"><RotateCcw size={14} aria-hidden />前回と同じ内容で（みお・90分・春日井市）</button>
              </div>
              <p className="muted small">直近24時間の終了した予約：なし</p>
            </div>
          )}
        </section>

        <section className={`panel${blocked ? " is-muted" : ""}`} aria-labelledby="pick-h">
          <div className="panel-h"><h2 id="pick-h">女の子と時刻</h2><p>空き枠を選ぶと女の子と開始時刻が入ります</p></div>
          <div className="aband" role="grid" aria-label="空き枠">
            <div className="aband-row aband-head"><span />{cols.map((t) => <span key={t} className="num">{t % 60 === 0 ? hm(t) : ""}</span>)}</div>
            {girls.map((x) => {
              const sl = freeSlots(x, "komaki", from);
              const sh = x.shifts.find((s) => s.shop === "komaki")!;
              return (
                <div className="aband-row" key={x.id} role="row">
                  <span className="aband-name">{x.name}</span>
                  {cols.map((t) => {
                    const f = sl.find((s) => s.t >= t && s.t < t + 30);
                    const inShift = t >= sh.start && t < sh.end;
                    const on = pick.g === x.id && f && pick.t === f.t;
                    if (!inShift) return <span key={t} className="ac ac-off" />;
                    if (!f) return <span key={t} className="ac ac-busy" />;
                    return <button key={t} className={`ac ac-free${on ? " is-on" : ""}`} aria-pressed={!!on} aria-label={`${x.name} ${hm(f.t)}`} onClick={() => setPick({ g: x.id, t: f.t })} />;
                  })}
                </div>
              );
            })}
          </div>
          <p className="picked">選択中：<b>{g.name}</b> <span className="num">{hm(pick.t)}〜{hm(pick.t + shop.courses[course].min)}</span></p>
        </section>

        <section className="panel" aria-labelledby="cs-h">
          <div className="panel-h"><h2 id="cs-h">内容</h2></div>
          <div className="formgrid">
            <fieldset><legend>コース</legend><div className="segs">{shop.courses.map((c, i) => <button key={c.min} aria-pressed={course === i} onClick={() => setCourse(i)}>{c.min}分<small className="num">{yen(c.price)}</small></button>)}</div></fieldset>
            <fieldset><legend>指名</legend><div className="segs">{shop.nominations.map((x) => <button key={x.key} aria-pressed={nom === x.key} onClick={() => setNom(x.key)}>{x.key === "free" ? "フリー" : x.label}<small className="num">+{yen(x.fee + (x.key === "free" ? 0 : g.special))}</small></button>)}</div></fieldset>
            <fieldset><legend>エリア</legend><div className="segs">{shop.areas.map((a, i) => <button key={a.name} aria-pressed={area === i} onClick={() => setArea(i)}>{a.name}<small className="num">+{yen(a.fee)}</small></button>)}</div></fieldset>
            <label className="afield"><span>ホテル名・部屋番号</span><input placeholder="例：ホテル サンプル 402" /></label>
          </div>
        </section>

        <section className="panel recite-bar" aria-labelledby="rc-h">
          <div>
            <h2 id="rc-h" className="sr">復唱と登録</h2>
            <p className="recite-line">「<b>{g.name}</b>、本日 <b className="num">{hm(pick.t)}</b> から <b>{shop.courses[course].min}分</b>、{n.key === "free" ? "フリー" : n.label}、<b>{shop.areas[area].name}</b>、合計 <b className="num">{yen(total)}</b>円でよろしいですか」</p>
            <p className="muted small">金額は今の料金表で計算しています。登録の直前に料金表が変わった場合は、新旧の金額を並べて再確認します。</p>
          </div>
          <button className="abtn abtn-act abtn-l" disabled={blocked}>復唱した・予約を確定する</button>
        </section>
      </div>
    </AdminShell>
  );
}
