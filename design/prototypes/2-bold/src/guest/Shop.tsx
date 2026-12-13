import { useState } from "react";
import { GIRLS, ghm, hm, shopById, statusOf, yen, type ShopId } from "../data";
import { BandChart, GirlCard, GuestFrame, byEarliest } from "./ui";

type State = "normal" | "after" | "full" | "zero";

export function ShopPage({ id, q }: { id?: string; q: URLSearchParams }) {
  const shop = shopById(id ?? "komaki");
  const state = (q.get("state") as State) ?? "normal";
  const [mode, setMode] = useState<"time" | "girl">("time");
  let girls = GIRLS.filter((g) => g.shifts.some((s) => s.shop === shop.id)).sort((a, b) => byEarliest(a, b, shop.id));
  const roster = GIRLS.filter((g) => g.home === shop.id);
  if (state === "zero") girls = [];
  const nowN = girls.filter((g) => statusOf(g, shop.id).kind === "now").length;
  const open = state !== "after";

  return (
    <GuestFrame tab="find" shop={shop.id}>
      <header className="shop-head">
        <span className="shop-head-accent" style={{ background: shop.accent }} aria-hidden />
        {shop.hero && (
          <picture>
            <source media="(min-width: 960px)" srcSet={`${shop.hero}.webp`} />
            <img src={`${shop.hero}-480.webp`} alt="" width={480} height={270} fetchPriority="high" />
          </picture>
        )}
        <div className={`shop-head-in${shop.hero ? "" : " no-img"}`}>
          <h1><small>テストグループ</small>{shop.short}店</h1>
          <p>{shop.city}を中心にお伺いするデリバリー専門店・{hm(shop.open)}〜{ghm(shop.close)}</p>
        </div>
      </header>

      <div className={`state-bar ${open ? "is-open" : "is-closed"}`} role="status">
        <span className="state-led" aria-hidden />
        {open
          ? <span><b>ネット予約 受付中</b>・本日 {girls.length}名出勤・今すぐ {nowN}名</span>
          : <span><b>ネット予約は 12:00 から再開します</b>・お電話は営業時間内に承ります</span>}
      </div>

      {state === "full" && (
        <div className="notice">
          <h3>本日のネット予約は満了しました</h3>
          <p>キャンセルが出た時点でお知らせできます。明日の空きもご覧いただけます。</p>
          <div className="row"><a className="btn btn-act btn-s" href="#/g">キャンセル待ちを登録</a><a className="btn btn-ghost btn-s" href="#/g">明日の空きを見る</a></div>
        </div>
      )}
      {state === "after" && (
        <div className="notice">
          <h3>ただいま受付時間外です</h3>
          <p>出勤予定は見られます。予約の受付は 12:00 からです。</p>
          <div className="row"><a className="btn btn-ghost btn-s" href="#/g">明日の出勤を見る</a></div>
        </div>
      )}

      <div className="shop-cols">
        <div>
          {girls.length > 0 ? (
            <section className="sec" aria-labelledby="pick-h">
              <div className="sec-h"><h2 id="pick-h">今日の女の子と空き時間</h2></div>
              <div className="seg" role="group" aria-label="表示の切り替え">
                <button aria-pressed={mode === "time"} onClick={() => setMode("time")}>時間で見る</button>
                <button aria-pressed={mode === "girl"} onClick={() => setMode("girl")}>女の子で見る</button>
              </div>
              {mode === "time" ? (
                <>
                  <p className="lead">{open ? "枠をタップすると、その時刻で予約に進みます。" : "受付時間外のため、いまは閲覧のみです。"}</p>
                  <BandChart label={`${shop.short}店の空き時間`} girls={state === "full" ? [] : girls.filter((g) => g.shifts.some((x) => x.shop === shop.id && x.end > 20 * 60 + 60))} shop={shop.id} from={20 * 60} to={shop.close} />
                  {state === "full" && <p className="lead" style={{ marginTop: 10 }}>空き枠はありません。</p>}
                </>
              ) : null}
              <div style={{ marginTop: 16 }} className="g-cards">
                {girls.map((g) => <GirlCard key={g.id} g={g} shop={shop.id} />)}
              </div>
            </section>
          ) : (
            <section className="sec" aria-labelledby="zero-h">
              <div className="sec-h"><h2 id="zero-h">本日の出勤はありません</h2></div>
              <p className="lead">在籍の女の子と次回の出勤日です。出勤日の空き時間から予約できます。</p>
              <div className="g-cards">{roster.map((g) => <GirlCard key={g.id} g={{ ...g, shifts: [], next: g.next ?? "12/14（月）" }} />)}</div>
            </section>
          )}
        </div>

        <aside>
          <section className="sec" aria-labelledby="price-h">
            <div className="sec-h"><h2 id="price-h">料金</h2></div>
            <div className="bill">
              <div className="bill-group"><h3>コース</h3><dl>{shop.courses.map((c) => <Row key={c.min} k={`${c.min}分`} v={c.price} />)}</dl></div>
              <div className="bill-group"><h3>指名料（指名する場合のみ）</h3><dl>{shop.nominations.filter((n) => n.fee).map((n) => <Row key={n.key} k={n.label} v={n.fee} />)}</dl></div>
              <div className="bill-group"><h3>交通費（お伺い先のエリア）</h3><dl>{shop.areas.map((a) => <Row key={a.name} k={a.name} v={a.fee} free />)}</dl></div>
              <div className="bill-group"><h3>オプション</h3><dl>{shop.options.map((o) => <Row key={o.key} k={o.label} v={o.price} />)}</dl></div>
              <div className="bill-group"><h3>はじめての方</h3><dl><Row k="入会金" v={shop.admission} /></dl></div>
              <p className="bill-note">表示はすべて税込。女の子によっては特別指名料が加わります（各女の子のページに表示）。</p>
            </div>
          </section>
          <section className="sec" aria-labelledby="info-h">
            <div className="sec-h"><h2 id="info-h">お店について</h2></div>
            <dl className="info">
              <dt>営業時間</dt><dd>{hm(shop.open)}〜{ghm(shop.close)}</dd>
              <dt>電話</dt><dd><a href={`tel:${shop.tel}`} className="num" style={{ fontSize: 18 }}>{shop.tel}</a></dd>
              <dt>お伺い先</dt><dd>{shop.areas.map((a) => a.name).join("、")}</dd>
              <dt>業態</dt><dd>無店舗型（ご指定のホテル・ご自宅へお伺いします）</dd>
            </dl>
          </section>
        </aside>
      </div>

      <div className="proto-switch">試作の状態切替：
        <a href={`#/g/shop/${shop.id}`}>通常</a><a href={`#/g/shop/${shop.id}?state=after`}>受付時間外</a><a href={`#/g/shop/${shop.id}?state=full`}>満了</a><a href={`#/g/shop/${shop.id}?state=zero`}>出勤0名</a>
      </div>
    </GuestFrame>
  );
}

function Row({ k, v, free }: { k: string; v: number; free?: boolean }) {
  return (<><dt>{k}</dt><dd>{free && v === 0 ? <small>無料</small> : <>{yen(v)}<small>円</small></>}</dd></>);
}
