import { useState, type CSSProperties } from "react";
import { castsAt, courses, ENTRY_FEE, hhmm, nominations, NOW, shopById, sortByAvailability, yen, freeSlots, casts, type ShopId } from "../data";
import { CTA, Entry, Footer, GirlCard, Masthead, Portrait, ProtoBar, Section, StripLegend } from "../ui";

type State = "open" | "offhours" | "full" | "zero";

function TimeView({ shop, state }: { shop: ShopId; state: State }) {
  const s = shopById(shop);
  const list = castsAt(shop);
  const [sel, setSel] = useState<number | null>(1170);
  const days = ["13 土", "14 日", "15 月", "16 火", "17 水", "18 木", "19 金"];
  const cells: { t: number; kind: "open" | "tel" | "wait" | "off"; n: number }[] = [];
  for (let t = 1110; t < s.close; t += 30) {
    const n = state === "full" ? 0 : list.filter((c) => freeSlots(c, shop).some((x) => x.at === t)).length;
    const kind = state === "offhours" ? (t < 1260 ? "tel" : "open") : n > 0 ? "open" : t < NOW + 20 ? "off" : state === "full" ? "wait" : "off";
    cells.push({ t, kind, n });
  }
  const idx = cells.findIndex((c) => c.t === sel);
  const rowEnd = (k: number, cols: number) => Math.min(cells.length, (Math.floor(k / cols) + 1) * cols);
  return (
    <>
      <div className="tt-days" role="group" aria-label="日付">
        {days.map((d, i) => (
          <button key={d} aria-pressed={i === 0}>{d.split(" ")[0]}<br /><small>{i === 0 ? "今日" : d.split(" ")[1]}</small></button>
        ))}
        <button>さらに先</button>
      </div>
      <p className="strip-legend" style={{ marginBottom: 10 }}>
        <span style={{ "--c": "var(--shu)" } as CSSProperties}>予約できる（人数）</span>
        <span style={{ "--c": "transparent", outline: "1px solid" } as CSSProperties}>TEL＝お電話で</span>
        <span>---- キャンセル待ち</span>
      </p>
      <div className="tt">
        {cells.map((c, k) => {
          const show = sel !== null && idx >= 0 && k === rowEnd(idx, 4) - 1;
          return (
            <FragmentCell key={c.t} c={c} sel={sel} setSel={setSel} after={show ? <Expanded t={sel!} shop={shop} /> : null} />
          );
        })}
      </div>
    </>
  );
}

function FragmentCell({ c, sel, setSel, after }: { c: { t: number; kind: string; n: number }; sel: number | null; setSel: (t: number | null) => void; after: React.ReactNode }) {
  const label = c.kind === "open" ? `${c.n}名` : c.kind === "tel" ? "TEL" : c.kind === "wait" ? "待" : "—";
  return (
    <>
      <button
        className={c.kind}
        aria-expanded={c.kind === "open" ? sel === c.t : undefined}
        disabled={c.kind === "off"}
        onClick={() => c.kind === "open" && setSel(sel === c.t ? null : c.t)}
      >
        <span className="num">{hhmm(c.t)}</span>
        <span>{label}</span>
        <span className="sr">{c.kind === "open" ? "予約できます" : c.kind === "tel" ? "お電話でご予約ください" : c.kind === "wait" ? "満員。キャンセル待ちを登録できます" : "受付できません"}</span>
      </button>
      {after}
    </>
  );
}

function Expanded({ t, shop }: { t: number; shop: ShopId }) {
  const list = castsAt(shop).filter((c) => freeSlots(c, shop).some((x) => x.at === t));
  return (
    <div className="tt-open" aria-live="polite">
      <p style={{ margin: "0 0 10px", fontSize: 14 }}><b className="num">{hhmm(t)}</b> からご案内できる女の子</p>
      <div style={{ display: "grid", gap: 10 }}>
        <a className="choice" href={`#/reserve?shop=${shop}&t=${t}`} style={{ textDecoration: "none", gridTemplateColumns: "1fr auto" }}>
          <span><b>フリー</b><br /><small style={{ color: "var(--muted)" }}>女の子はお店が選びます・指名料なし</small></span>
          <span className="p num">{yen(courses[0].price)}円から</span>
        </a>
        {list.map((c) => (
          <a key={c.id} className="choice" href={`#/reserve?shop=${shop}&cast=${c.id}&t=${t}`} style={{ textDecoration: "none", gridTemplateColumns: "40px 1fr auto" }}>
            <Portrait cast={c} ks={18} label={false} />
            <span><b style={{ fontFamily: "var(--mincho)" }}>{c.name}</b> <small className="num" style={{ color: "var(--muted)" }}>{c.age}歳</small></span>
            <span className="p">この子で予約</span>
          </a>
        ))}
      </div>
    </div>
  );
}

export function ShopPage({ id, q }: { id: ShopId; q: URLSearchParams }) {
  const s = shopById(id);
  const state = (q.get("state") as State) ?? "open";
  const viewQ = q.get("view");
  const listMode = viewQ === "list" || viewQ === "time";
  const [view, setView] = useState<"people" | "time">(viewQ === "time" ? "time" : "people");
  const list = sortByAvailability(castsAt(id), id);
  const zero = state === "zero";
  const roster = zero ? casts.filter((c) => c.home === id) : list;
  const first = list.map((c) => freeSlots(c, id)[0]?.at).filter(Boolean).sort((a, b) => a - b)[0];
  const items = [
    { label: "通常", href: `#/shop/${id}` },
    { label: "出勤一覧", href: `#/shop/${id}?view=list` },
    { label: "受付時間外", href: `#/shop/${id}?state=offhours` },
    { label: "本日満了", href: `#/shop/${id}?state=full&view=time` },
    { label: "出勤0名", href: `#/shop/${id}?state=zero` },
  ];
  const cur = state === "open" ? (listMode ? "出勤一覧" : "通常") : { offhours: "受付時間外", full: "本日満了", zero: "出勤0名" }[state];
  const ctaHref = state === "full" || zero ? `#/shop/${id}?view=list` : `#/shop/${id}?view=time`;
  const ctaLabel = state === "full" || zero ? "出勤予定を見る" : "空き枠を見る";
  const statusBar = (
    <>
      {state === "offhours" && (
        <div className="status status--warn">
          <span><b>ただいまネット予約の受付時間外です。</b><span className="num"> 21:00 から受付を再開します。</span>それまではお電話でご相談ください。</span>
        </div>
      )}
      {state === "full" && (
        <div className="status status--stop">
          <span>
            <b>本日のネット予約は満了しました。</b>キャンセルが出た時間は「待」から登録できます。
            <span className="status-acts"><a className="btn btn--sm" href="#/">キャンセル待ちを登録</a><a className="btn btn--sm" href="#/">明日の空きを見る</a></span>
          </span>
        </div>
      )}
      {zero && (
        <div className="status status--stop">
          <span>
            <b>本日の出勤予定はありません。</b>在籍の女の子と次回の出勤日をご覧ください。
            <span className="status-acts"><a className="btn btn--sm" href={`#/shop/${id}?view=list`}>明日の出勤 4 名を見る</a></span>
          </span>
        </div>
      )}
    </>
  );
  const side = (
    <aside className="shop-side" aria-label="店舗情報と予約">
      <p className="h3">{s.name}</p>
      <p className="hint num" style={{ marginTop: 4 }}>{s.pref}{s.city}ほか・出張専門<br />受付 {hhmm(s.open)}–{hhmm(s.close)}・{s.phone}</p>
      {first && state === "open" && <p className="avail avail--now num">本日 最短 {hhmm(first)}～</p>}
      <a className="btn btn--shu" href={ctaHref}>{ctaLabel}</a>
      <a className="btn" href={`tel:${s.phone}`}>電話で確認</a>
      <p className="hint">ネット予約は仮予約です。お店からの確認電話で確定します。</p>
    </aside>
  );

  return (
    <div className="g" style={{ "--shop": s.color } as CSSProperties}>
      <ProtoBar items={items} current={cur} />
      <Masthead back />
      <div className="cover">
        <div className="cover-in">
          {!listMode && (s.hero ? (
            <picture>
              <source media="(min-width: 900px)" srcSet={`img/${s.hero}-hero-1440.webp`} />
              <img className="cover-photo" src={`img/${s.hero}-hero-720.webp`} alt="" width={720} height={405} fetchPriority="high" />
            </picture>
          ) : (
            <div className="cover-type" aria-hidden>{s.city}</div>
          ))}
          <div className="cover-text">
            <p className="cover-kick">{s.name}｜出張派遣（無店舗型）</p>
            <h1 className="cover-h1">{listMode ? `${s.name}の出勤` : s.name}</h1>
            <p className="cover-info num">{s.pref}{s.city}ほか　受付 {hhmm(s.open)}–{hhmm(s.close)}（年中無休）</p>
          </div>
        </div>
      </div>
      {!listMode && (
        <a className="today-bar" href={`#/shop/${id}?view=list`}>
          <b>本日の出勤を見る</b>
          {zero ? <span>出勤予定なし</span> : first && state === "open" ? <span className="now num">{list.length} 名・最短 {hhmm(first)}～</span> : <span className="num">{list.length} 名</span>}
        </a>
      )}
      <nav className="tabs" aria-label="店舗内">
        <div className="g-wrap tabs-in">
          <a href={`#/shop/${id}?view=list`} aria-current={listMode ? "page" : undefined}>出勤</a>
          <a href={listMode ? `#/shop/${id}` : "#ryokin"}>料金</a>
          <a href={listMode ? `#/shop/${id}` : "#coupon"}>クーポン</a>
          <a href={listMode ? `#/shop/${id}` : "#info"}>派遣</a>
        </div>
      </nav>
      <div className="g-wrap shop-layout">
        <main style={{ minWidth: 0 }}>
          {statusBar}
          {listMode ? (
            <Section title="出勤一覧" sub={zero ? "在籍" : `本日 ${list.length}名`} id="tonight">
              {!zero && (
                <div className="seg" role="group" aria-label="探し方">
                  <button aria-pressed={view === "people"} onClick={() => setView("people")}>人で選ぶ</button>
                  <button aria-pressed={view === "time"} onClick={() => setView("time")}>時間で選ぶ</button>
                </div>
              )}
              {view === "time" && !zero ? (
                <TimeView shop={id} state={state} />
              ) : zero ? (
                <ul className="cards">
                  {roster.slice(0, 4).map((c, k) => <GirlCard key={c.id} cast={c} shop={id} next={`12/${14 + (k % 3)}（${"日月火"[k % 3]}）`} />)}
                </ul>
              ) : (
                <>
                  <StripLegend />
                  <ul className="roster roster--cols">
                    {list.map((c) => <Entry key={c.id} cast={c} shop={id} />)}
                  </ul>
                </>
              )}
            </Section>
          ) : (
            <>
              <section className="sec" aria-label="コンセプト">
                <div className="concept">
                  <h2 className="h2" style={{ marginBottom: 8 }}>コンセプト</h2>
                  <p>{s.lede}</p>
                </div>
              </section>

              <Section title={zero ? "在籍の女の子" : "本日の出勤"} sub={zero ? undefined : `${list.length}名`} id="pickup" aside={<a className="link" href={`#/shop/${id}?view=list`}>出勤一覧を見る</a>}>
                <ul className="cards">
                  {roster.slice(0, 4).map((c, k) => <GirlCard key={c.id} cast={c} shop={id} next={zero ? `12/${14 + (k % 3)}（${"日月火"[k % 3]}）` : undefined} />)}
                </ul>
                {roster.length > 4 && <p className="more"><a className="link" href={`#/shop/${id}?view=list`}>ほか {roster.length - 4} 名を出勤一覧で見る（空き時間つき）</a></p>}
              </Section>

              <Section title="キャンペーン" id="campaign">
                <div className="campaign">
                  <div>
                    <h3>はじめての方、90 分以上で 2,000 円引き</h3>
                    <p>対象：はじめてのご利用・ネット予約　期限：12/31 まで</p>
                    <p><a className="link" href="#coupon" style={{ fontSize: 13 }}>条件を見る</a></p>
                  </div>
                  <img src="img/campaign-sakura-480.webp" alt="" loading="lazy" width={480} height={457} />
                </div>
              </Section>

              <Section title="日記・お知らせ" id="diary">
                <p className="notice"><b>お知らせ</b><span>12/31（木）は 26:00 まで受付を延長します。</span></p>
                <ul className="feed">
                  {[["mio", "19:02", "今日は 18 時から。寒いので温かくしてきてね"], ["ema", "17:45", "新しいワンピースを着ていきます"], ["sakura", "16:30", "21 時以降ならまだ空いてます"]].map(([cid, t, title]) => {
                    const c = casts.find((x) => x.id === cid)!;
                    return (
                      <li key={cid}>
                        <Portrait cast={c} ks={22} label={false} />
                        <div><span className="num">{t}・{c.name}</span><b>{title}</b></div>
                      </li>
                    );
                  })}
                </ul>
              </Section>

              <Section title="料金" sub="税込" id="ryokin">
                <table className="bill">
                  <caption>コース／時間</caption>
                  <tbody>{courses.map((c) => <tr key={c.min}><td>{c.min}分</td><td>{yen(c.price)}円</td></tr>)}</tbody>
                </table>
                <table className="bill">
                  <caption>指名料（女の子を選ぶ場合）</caption>
                  <tbody>
                    <tr><td>フリー（お店にお任せ）</td><td>0円</td></tr>
                    {nominations.map((n) => <tr key={n.key}><td>{n.label}</td><td>+{yen(n.fee)}円</td></tr>)}
                    <tr><td>特別指名料（一部の女の子）</td><td>+2,000〜3,000円</td></tr>
                  </tbody>
                </table>
                <table className="bill">
                  <caption>交通費（派遣先の市区）</caption>
                  <tbody>{s.areas.map((a) => <tr key={a.name}><td>{a.name}</td><td>{a.fee ? `+${yen(a.fee)}円` : "無料"}</td></tr>)}<tr><td>上記以外</td><td>派遣先により異なります</td></tr></tbody>
                </table>
                <table className="bill">
                  <caption>はじめての方</caption>
                  <tbody><tr><td>入会金（初回のみ）</td><td>+{yen(ENTRY_FEE)}円</td></tr></tbody>
                </table>
                <p className="bill-note">表示は税込です。コースの料金に、指名料・交通費などが加わります。合計は予約の確認画面で明細つきで表示します。</p>
                <p style={{ marginTop: 14 }}><a className="btn btn--shu" href={`#/shop/${id}?view=time`}>空き枠と料金を確認</a></p>
              </Section>

              <Section title="クーポン" id="coupon">
                <div className="ticket">
                  <h3>はじめての方 90 分以上</h3>
                  <span className="v">2,000円引き</span>
                  <dl>
                    <dt>対象</dt><dd>はじめてご利用の方・90 分以上のコース</dd>
                    <dt>期限</dt><dd className="num">2026/12/31 まで</dd>
                    <dt>使い方</dt><dd>ネット予約の確認画面で自動で適用</dd>
                    <dt>併用</dt><dd>ほかのクーポンとは併用できません</dd>
                  </dl>
                  <a className="link" href="#coupon" style={{ gridColumn: "1 / -1", marginTop: 6 }}>利用条件を見る</a>
                </div>
              </Section>

              <Section title="派遣範囲・店舗情報" id="info">
                <dl className="facts" style={{ marginTop: 0 }}>
                  <dt>派遣先</dt><dd>{s.areas.map((a) => a.name).join("、")}</dd>
                  <dt>受付時間</dt><dd className="num">{hhmm(s.open)}–{hhmm(s.close)}（年中無休）</dd>
                  <dt>電話</dt><dd className="num">{s.phone}</dd>
                  <dt>業態</dt><dd>出張専門（無店舗型）。ご来店いただける店舗はありません。</dd>
                </dl>
              </Section>
            </>
          )}
        </main>
        {side}
      </div>
      <Footer />
      {state === "offhours" ? (
        <CTA cls="cta--shop" phone={s.phone} href={`tel:${s.phone}`} label="お電話で予約" note="電話受付中・ネット予約は 21:00 から" />
      ) : (
        <CTA cls="cta--shop" phone={s.phone} href={ctaHref} label={ctaLabel} />
      )}
    </div>
  );
}
