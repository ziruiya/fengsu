import { useState } from "react";
import { Phone } from "lucide-react";
import { NOW, freeSlots, ghm, girlById, shopById, statusOf, yen, workingShop } from "../data";
import { Fav, GuestFrame, Portrait, StatusPill } from "./ui";

const DAYS = [
  ["今日", "13", "日"], ["明日", "14", "月"], ["", "15", "火"], ["", "16", "水"], ["", "17", "木"], ["", "18", "金"], ["", "19", "土"],
];

export function GirlPage({ id }: { id?: string }) {
  const g = girlById(id ?? "mio");
  const ws = workingShop(g);
  const shop = shopById(ws);
  const s = statusOf(g);
  const slots = freeSlots(g);
  const [pick, setPick] = useState<{ shop: string; t: number } | null>(slots[0] ?? null);
  const pickShop = shopById(pick?.shop ?? ws);
  const base = pickShop.courses[0].price;
  const href = pick ? `#/g/reserve?girl=${g.id}&shop=${pick.shop}&t=${pick.t}` : "#/g";

  const card = (
    <section className="rcard" aria-labelledby="rc-h" id="reserve">
      <div className="rcard-h"><h2 id="rc-h">空き時間から予約</h2><p>会員登録なしで予約できます</p></div>
      <div className="days" role="group" aria-label="日付">
        {DAYS.map(([l, d, w], i) => (
          <button key={d} className="day" aria-pressed={i === 0} disabled={i === 2 || i === 5}>
            {l || w}<b>{d}</b>{i === 2 || i === 5 ? "休み" : ""}
          </button>
        ))}
      </div>
      {g.shifts.map((sh) => {
        const sl = freeSlots(g, sh.shop);
        const cells: number[] = [];
        for (let t = sh.start; t + 60 <= sh.end; t += 30) cells.push(t);
        const ss = shopById(sh.shop);
        return (
          <div key={sh.shop}>
            <p className="rshop"><i style={{ background: ss.accent }} aria-hidden />{ss.short}店{sh.support ? "（応援出勤）" : ""}・{ghm(sh.start)}〜{ghm(sh.end)}</p>
            <div className="times" role="group" aria-label={`${ss.short}店の時刻`}>
              {cells.map((t) => {
                const f = sl.find((x) => x.t >= t && x.t < t + 30);
                const on = pick && pick.shop === sh.shop && f && pick.t === f.t;
                return (
                  <button key={t} className={`time${f && f.t - NOW <= 30 ? " is-now" : ""}`} disabled={!f} aria-pressed={!!on}
                    onClick={() => f && setPick({ shop: sh.shop, t: f.t })}>
                    {ghm(f ? f.t : t)}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {!g.shifts.length && <p className="empty" style={{ margin: "0 16px 16px" }}><b>今日は出勤していません</b>次回の出勤は {g.next} です。</p>}
      <div className="rcard-foot">
        <div className="rcard-sum">
          <span>{pick ? `${pickShop.short}店・${ghm(pick.t)}〜` : "時刻を選んでください"}<small>{pickShop.courses[0].min}分コース・フリー料金の場合</small></span>
          <span><b>{yen(base)}</b>円〜</span>
        </div>
        <a className="btn btn-act btn-block" href={href} aria-disabled={!pick}>この時刻で予約に進む</a>
        <p className="hint">指名する場合は写真指名 +1,000円・本指名 +2,000円{g.special ? `、特別指名料 +${yen(g.special)}円` : ""}。次の画面で選べます。</p>
      </div>
    </section>
  );

  return (
    <GuestFrame
      shop={ws}
      actionBar={
        <div className="actionbar">
          <a className="btn btn-ghost" href={`tel:${shop.tel}`}><Phone size={18} aria-hidden />電話</a>
          <a className="btn btn-act" href="#reserve">空き時間を選ぶ</a>
        </div>
      }
    >
      <div className="girl-wrap">
        <div>
          <header className="girl-head">
            <Portrait g={g} size="l" />
            <div>
              <h1>{g.name}<small>{g.age}歳</small></h1>
              <p className="catch">{g.catch}</p>
              <StatusPill s={s} />
              <p className="girl-where">今日は <b>{shop.short}店</b>{g.shifts.find((x) => x.shop === ws)?.support ? "に応援出勤" : "に出勤"}</p>
              <p className="girl-where">{shop.courses[0].min}分 <b className="num" style={{ fontSize: 20 }}>{yen(shop.courses[0].price)}</b>円〜<span style={{ color: "var(--sub)", fontSize: 12 }}>（指名料別）</span></p>
            </div>
            <Fav />
          </header>
          <div className="mobile-only">{card}</div>

          <section className="sec" aria-labelledby="prof-h">
            <div className="sec-h"><h2 id="prof-h">プロフィール</h2></div>
            <dl className="prof">
              <dt>年齢</dt><dd>{g.age}歳</dd>
              <dt>身長</dt><dd>{g.height}cm</dd>
              <dt>タイプ</dt><dd>{g.tags.join("・")}</dd>
              <dt>所属</dt><dd>{shopById(g.home).short}店</dd>
            </dl>
          </section>
          <section className="sec" aria-labelledby="mgr-h">
            <div className="sec-h"><h2 id="mgr-h">お店から</h2></div>
            <blockquote className="quote">{g.catch}初めての方にも安心してお任せいただけます。<cite>{shopById(g.home).short}店 店長</cite></blockquote>
          </section>
          <section className="sec" aria-labelledby="rv-h">
            <div className="sec-h"><h2 id="rv-h">口コミ</h2><p>{g.reviews}件</p></div>
            {g.reviews === 0
              ? <div className="empty"><b>まだ口コミはありません</b>ご利用後、予約確認ページから投稿できます。</div>
              : <div className="empty"><b>「時間どおりに来てくれて、話しやすかった」</b>12/02 投稿・60分コース</div>}
          </section>
        </div>
        <div className="desk-only">{card}</div>
      </div>
    </GuestFrame>
  );
}
