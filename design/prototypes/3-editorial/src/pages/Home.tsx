import type { CSSProperties } from "react";
import { availability, casts, castsAt, hhmm, NOW, shops, sortByAvailability } from "../data";
import { Footer, GirlCard, Masthead, minPrice, ProtoBar } from "../ui";

export function Home({ q }: { q: URLSearchParams }) {
  const zero = q.get("state") === "zero";
  return (
    <div className="g">
      <ProtoBar current={zero ? "岐阜店 出勤0名" : "通常"} items={[{ label: "通常", href: "#/" }, { label: "岐阜店 出勤0名", href: "#/?state=zero" }]} />
      <Masthead />

      <div className="cover">
        <div className="cover-in">
          <picture>
            <source media="(min-width: 900px)" srcSet="img/komaki-hero-1440.webp" />
            <img className="cover-photo cover-photo--home" src="img/komaki-hero-720.webp" alt="" width={720} height={405} fetchPriority="high" />
          </picture>
          <div className="cover-text">
            <h1 className="cover-h1" style={{ fontSize: "clamp(26px, 7vw, 44px)", lineHeight: 1.3 }}>今日の出勤を、<br />エリアから。</h1>
            <p className="cover-info">小牧・岐阜・名古屋　電話番号だけでネット予約できます。</p>
          </div>
        </div>
      </div>
      <nav className="shopnav" aria-label="店舗">
        {shops.map((s, i) => (
          <a key={s.id} href={`#shop-${s.id}`} aria-current={i === 0 ? "true" : undefined}>{s.name.replace("店", "")}</a>
        ))}
      </nav>

      <main className="g-wrap">
        {shops.map((s, i) => {
          const list = sortByAvailability(castsAt(s.id), s.id);
          const isZero = zero && s.id === "gifu";
          const now = list.filter((c) => availability(c, s.id).kind === "now").length;
          const roster = isZero ? casts.filter((c) => c.home === s.id) : list;
          return (
            <section key={s.id} className="sec" id={`shop-${s.id}`} style={{ "--shop": s.color } as CSSProperties} aria-labelledby={`h-${s.id}`}>
              <div className="chapter-h">
                <h2 className="chapter-name" id={`h-${s.id}`}>
                  <span className="chapter-no num">0{i + 1}</span>
                  {s.name}
                </h2>
                <a className="link" href={`#/shop/${s.id}`}>店舗ページへ</a>
              </div>
              <p className="chapter-meta num">
                {s.pref}{s.city}ほか・出張専門｜受付 {hhmm(s.open)}–{hhmm(s.close)}
                <br />
                {isZero ? "本日の出勤予定はありません" : <>本日出勤 {list.length} 名・今すぐ {now} 名・{minPrice}</>}
              </p>
              {isZero && (
                <p className="kicker" style={{ margin: "0 0 14px" }}>
                  本店に在籍している女の子の次回出勤日です。<a className="link" href="#/shop/gifu" style={{ fontSize: 13 }}>出勤予定を見る</a>
                </p>
              )}
              <ul className="cards">
                {roster.slice(0, 4).map((c, k) => (
                  <GirlCard key={c.id} cast={c} shop={s.id} next={isZero ? `12/${14 + (k % 3)}（${"日月火"[k % 3]}）` : undefined} />
                ))}
              </ul>
              {roster.length > 4 && (
                <p className="more"><a className="link" href={`#/shop/${s.id}?view=list`}>出勤一覧を見る（ほか {roster.length - 4} 名）</a></p>
              )}
            </section>
          );
        })}

        <section className="sec" aria-labelledby="camp-h">
          <div className="sec-h"><h2 className="h2" id="camp-h">キャンペーン</h2></div>
          <div className="campaign">
            <div>
              <h3>はじめての方、90 分以上で 2,000 円引き</h3>
              <p>対象：3 店舗共通・ネット予約　期限：12/31 まで</p>
              <p><a className="link" href="#/shop/komaki" style={{ fontSize: 13 }}>条件を見る</a></p>
            </div>
            <img src="img/campaign-sakura-480.webp" alt="" loading="lazy" width={480} height={457} />
          </div>
        </section>

        <section className="sec" aria-labelledby="area-h">
          <div className="sec-h"><h2 className="h2" id="area-h">地域から探す</h2></div>
          <p className="kicker" style={{ marginTop: 0 }}>お呼びいただける市区と、担当する店舗です（{hhmm(NOW)} 時点）。</p>
          <div className="shop-cols">
            <div>
              <p className="index-pref">愛知県</p>
              <ul className="index">
                {[["小牧市", "小牧"], ["春日井市", "小牧"], ["犬山市", "小牧"], ["北名古屋市", "小牧"], ["名古屋市中区", "名古屋"], ["名古屋市中村区", "名古屋"], ["名古屋市東区", "名古屋"], ["名古屋市千種区", "名古屋"]].map(([a, s]) => (
                  <li key={a}><a href="#/">{a}</a><span style={{ color: "var(--muted)", fontSize: 12 }}>{s}</span></li>
                ))}
              </ul>
            </div>
            <div>
              <p className="index-pref">岐阜県</p>
              <ul className="index">
                {[["岐阜市", "岐阜"], ["各務原市", "岐阜"], ["大垣市", "岐阜"]].map(([a, s]) => (
                  <li key={a}><a href="#/">{a}</a><span style={{ color: "var(--muted)", fontSize: 12 }}>{s}</span></li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
