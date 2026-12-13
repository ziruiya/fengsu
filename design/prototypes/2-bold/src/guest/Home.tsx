import { useState } from "react";
import { GIRLS, NOW, SHOPS, ghm, hm, shopById, statusOf, workingShop, type ShopId } from "../data";
import { BandChart, GirlCard, GuestFrame, byEarliest, workingToday } from "./ui";

const STATIONS = ["小牧駅", "春日井駅", "犬山駅", "岐阜駅", "名鉄岐阜駅", "各務原市役所前駅", "名古屋駅", "栄駅", "千種駅"];

export function GuestHome({ q }: { q: URLSearchParams }) {
  const [shop, setShop] = useState<ShopId | "all">((q.get("shop") as ShopId) ?? "all");
  const sel = shop === "all" ? undefined : shop;
  const pool = GIRLS.filter((g) => g.shifts.length && (!sel || g.shifts.some((s) => s.shop === sel)));
  const now = pool.filter((g) => statusOf(g, sel).kind === "now").sort((a, b) => byEarliest(a, b, sel));
  const later = pool.filter((g) => statusOf(g, sel).kind === "later").sort((a, b) => byEarliest(a, b, sel));
  const tonight = workingToday(sel).filter((g) => ["now", "later", "working"].includes(statusOf(g, sel).kind)).sort((a, b) => byEarliest(a, b, sel));

  return (
    <GuestFrame tab="now">
      <div className="home-grid">
        <section className="board" aria-labelledby="board-h">
          <div className="board-top">
            <h1 id="board-h">今すぐ<br />会える女の子</h1>
            <p className="board-clock"><b className="num">{hm(NOW)}</b>12/13（日）現在</p>
          </div>
          <p className="board-sub">30分以内にご案内できるのは <b className="num">{now.length}</b> 名。そのあと空く女の子も時刻順に並べています。</p>
          <div className="chips" role="group" aria-label="お店でしぼる">
            <button className="chip" aria-pressed={shop === "all"} onClick={() => setShop("all")}>全店</button>
            {SHOPS.map((s) => (
              <button key={s.id} className="chip" aria-pressed={shop === s.id} onClick={() => setShop(s.id)}>
                {s.short}<small>{s.city.replace(/^(愛知県|岐阜県)/, "")}</small>
              </button>
            ))}
          </div>
          <ul className="board-list">
            {now.map((g) => <BoardRow key={g.id} id={g.id} sel={sel} />)}
            {later.length > 0 && <li className="board-divider">このあと空く</li>}
            {later.slice(0, 3).map((g) => <BoardRow key={g.id} id={g.id} sel={sel} later />)}
          </ul>
          <p className="board-note">「今すぐ」は30分以内に空きがある女の子です。表示時刻はお店の受付状況で前後します。</p>
          <a className="board-more" href="#bands">今夜の空き時間をすべて見る</a>
        </section>

        <div>
          {SHOPS.filter((s) => !sel || s.id === sel).map((s) => {
            const here = GIRLS.filter((g) => g.shifts.some((x) => x.shop === s.id)).sort((a, b) => byEarliest(a, b, s.id));
            const fill = here.length ? [] : GIRLS.filter((g) => g.home === s.id);
            const nowN = here.filter((g) => statusOf(g, s.id).kind === "now").length;
            return (
              <section className="sec shop-sec" key={s.id} aria-labelledby={`h-${s.id}`}>
                <div className="shop-sec-h">
                  <span className="shop-swatch" style={{ background: s.accent }} aria-hidden />
                  <div>
                    <h2 id={`h-${s.id}`}>{s.short}店</h2>
                    <p>{s.city}・デリバリー・{hm(s.open)}〜{ghm(s.close)}</p>
                  </div>
                  <a href={`#/g/shop/${s.id}`}>お店のページ</a>
                </div>
                <p className="shop-counts">
                  <span><b>{here.length}</b>名 出勤</span>
                  <span><b>{nowN}</b>名 今すぐ</span>
                </p>
                <div className="g-cards">
                  {(here.length ? here.slice(0, 6) : fill).map((g) => <GirlCard key={g.id} g={g} shop={here.length ? s.id : undefined} />)}
                </div>
                {!here.length && <p className="fill-note">本日の出勤はありません。在籍の女の子の次回出勤日を表示しています。</p>}
              </section>
            );
          })}

          <section className="sec" id="bands" aria-labelledby="bands-h">
            <div className="sec-h"><h2 id="bands-h">今夜の空き時間</h2><p>横にスクロール</p></div>
            <p className="lead">枠をタップすると、その女の子・その時刻で予約に進みます。</p>
            <BandChart label="今夜の空き時間（全店）" girls={tonight} shop={sel} from={20 * 60} to={29 * 60 + 30} />
          </section>

          <section className="sec">
            <details className="areas">
              <summary>エリア・駅からさがす</summary>
              <div className="area-list">
                {SHOPS.flatMap((s) => s.areas.map((a) => <a key={s.id + a.name} href={`#/g/shop/${s.id}`}>{a.name}</a>))}
                {STATIONS.map((st) => <a key={st} href="#/g">{st}周辺</a>)}
              </div>
            </details>
          </section>
        </div>
      </div>
    </GuestFrame>
  );
}

function BoardRow({ id, sel, later }: { id: string; sel?: ShopId; later?: boolean }) {
  const g = GIRLS.find((x) => x.id === id)!;
  const s = statusOf(g, sel);
  if (s.kind !== "now" && s.kind !== "later") return null;
  const shop = shopById(s.shop);
  const support = g.shifts.find((x) => x.shop === s.shop)?.support;
  return (
    <li className={`board-row${later ? " is-later" : ""}`}>
      <span className="board-time">{ghm(s.t)}<small>{s.t - NOW <= 0 ? "いますぐ" : `あと${s.t - NOW}分`}</small></span>
      <div className="board-who">
        <a href={`#/g/girl/${g.id}`}>{g.name} <span style={{ fontWeight: 500, fontSize: 12 }}>{g.age}歳</span></a>
        <p><span className="board-shop" style={{ background: shop.accent }} aria-hidden />{shop.short}店{support ? "（応援）" : ""}・T{g.height}・{g.tags[0]}</p>
      </div>
      <a className="board-go" href={`#/g/reserve?girl=${g.id}&shop=${s.shop}&t=${s.t}`}>予約へ<span className="sr">（{g.name} {ghm(s.t)}）</span></a>
    </li>
  );
}

export { workingShop };
