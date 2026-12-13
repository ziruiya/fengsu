import { useState, type CSSProperties, type ReactNode } from "react";
import { bookings, castById, casts, courses, customers, hhmm, NOW, options, shopById, statusLabel, yen, type Booking, type BookingStatus } from "../data";
import { Portrait } from "../ui";

type Role = "manager" | "staff";
const roleOf = (q: URLSearchParams): Role => (q.get("role") === "staff" ? "staff" : "manager");
const fullTel = (tail: string) => `090-1234-${tail}`;
const masked = (tail: string) => `090-****-${tail}`;

const NAV: { group: string; items: { key: string; label: string; href: string; cnt?: number; hot?: boolean }[] }[] = [
  {
    group: "日次運用",
    items: [
      { key: "home", label: "ホーム", href: "#/admin" },
      { key: "ledger", label: "予約台帳", href: "#/admin/ledger", cnt: 3, hot: true },
      { key: "tel", label: "電話直接受付", href: "#/admin/ledger" },
      { key: "dispatch", label: "派遣ボード", href: "#/admin/dispatch", cnt: 4 },
      { key: "shifts", label: "出勤・班表", href: "#/admin/shifts", cnt: 2 },
    ],
  },
  {
    group: "店舗管理",
    items: [
      { key: "cast", label: "女の子", href: "#/admin/cast" },
      { key: "prices", label: "料金", href: "#/admin/cast" },
      { key: "customers", label: "お客様", href: "#/admin/customers" },
      { key: "coupon", label: "クーポン", href: "#/admin" },
      { key: "review", label: "掲載審査", href: "#/admin", cnt: 2 },
      { key: "report", label: "日次レポート", href: "#/admin" },
    ],
  },
  { group: "店舗設定", items: [{ key: "settings", label: "店舗設定", href: "#/admin" }, { key: "staff", label: "スタッフ", href: "#/admin" }] },
];

function Shell({ active, title, q, actions, children, protoItems }: { active: string; title: string; q: URLSearchParams; actions?: ReactNode; children: ReactNode; protoItems?: { label: string; href: string }[] }) {
  const role = roleOf(q);
  const here = location.hash.split("?")[0] || "#/admin";
  const qs = new URLSearchParams(q);
  const roleHref = (r: Role) => {
    const n = new URLSearchParams(qs);
    if (r === "staff") n.set("role", "staff");
    else n.delete("role");
    const s = n.toString();
    return `${here}${s ? `?${s}` : ""}`;
  };
  return (
    <div className="a">
      <nav className="side" aria-label="管理メニュー">
        <div className="side-shop">
          <b>小牧店</b>
          <span>店舗を切り替える</span>
        </div>
        {NAV.map((g) => (
          <div key={g.group} style={{ display: "contents" }}>
            <h2>{g.group}</h2>
            {g.items.map((i) => (
              <a key={i.key} href={i.href + (role === "staff" ? "?role=staff" : "")} aria-current={i.key === active ? "page" : undefined}>
                {i.label}
                {i.cnt ? <span className={`cnt${i.hot ? " cnt--hot" : ""}`}>{i.cnt}</span> : null}
              </a>
            ))}
          </div>
        ))}
      </nav>
      <div className="main">
        <div className="proto" role="note">
          <span>原型・虚構データ｜表示ロール：</span>
          <a href={roleHref("manager")} aria-current={role === "manager" ? "true" : undefined}>店長</a>
          <a href={roleHref("staff")} aria-current={role === "staff" ? "true" : undefined}>店員</a>
          {protoItems && <span>｜状態：</span>}
          {protoItems?.map((p) => (
            <a key={p.href} href={p.href} aria-current={location.hash === p.href ? "true" : undefined}>{p.label}</a>
          ))}
          <span>｜<a href="#/">客人端へ</a></span>
        </div>
        <header className="top">
          <div>
            <h1>{title}</h1>
            <p className="dateline" style={{ margin: 0 }}>
              <span>営業日 <b className="num">12/13（土）</b></span>
              <span className="num">受付 10:00–24:00</span>
              <span className="num">現在 <b>{hhmm(NOW)}</b></span>
              <span>{role === "manager" ? "店長 山田" : "店員 佐藤"}</span>
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <a className="alert-pill" href="#/admin">店側未対応の期限切れ 1</a>
            {actions}
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

const badgeClass: Record<BookingStatus, string> = {
  phone_wait: "b-danger",
  confirming: "b-warn",
  confirmed: "b-ok",
  dispatched: "b-info",
  in_service: "b-info",
  settle_wait: "b-warn",
  done: "b-mute",
  expired: "b-mute",
};
const Badge = ({ s }: { s: BookingStatus }) => <span className={`badge ${badgeClass[s]}`}>{statusLabel[s]}</span>;
const flagLabel = { regular: "常連", caution: "要注意", first: "初回" } as const;
const Flags = ({ b }: { b: Booking }) => (
  <>
    {b.flags?.map((f) => (
      <span key={f} className={`badge ${f === "caution" ? "b-danger" : f === "regular" ? "b-ok" : "b-mute"}`} style={{ marginLeft: 4 }}>{flagLabel[f]}</span>
    ))}
  </>
);
const left = (d?: number) => (d ? d - NOW : 0);

/* ───────── ホーム ───────── */
export function AdminHome({ q }: { q: URLSearchParams }) {
  const komaki = casts.filter((c) => c.segments.some((s) => s.shop === "komaki"));
  const from = 960, to = 1440;
  const queue: { cls: string; when: ReactNode; what: ReactNode; act: ReactNode }[] = [
    { cls: "q--hot", when: <><b className="num">期限切れ</b>19:00</>, what: <><b>店側未対応で期限切れ　K-1213-007 リク様</b><p>えま 20:00〜60分。お詫びのお電話を店長から。優待はつけません。</p></>, act: <button className="ab ab--p ab--sm">お詫びの電話をする</button> },
    { cls: "q--hot", when: <><b className="num">のこり {left(1166)}分</b>期限 {hhmm(1166)}</>, what: <><b>電話待ち　K-1213-031 タナカ様</b> <Flags b={bookings[0]} /><p>えま 20:30〜90分・春日井市ホテル・1 回目不通</p></>, act: <a className="ab ab--p ab--sm" href="#/admin/ledger">担当して電話</a> },
    { cls: "q--warn", when: <><b className="num">のこり {left(1172)}分</b>期限 {hhmm(1172)}</>, what: <><b>確認中　K-1213-033 ケン様</b> <Flags b={bookings[2]} /><p>佐藤が対応中・ことね（岐阜店から応援）21:30〜60分</p></>, act: <a className="ab ab--sm" href="#/admin/ledger">開く</a> },
    { cls: "q--warn", when: <><b className="num">超過 10分</b>予定 19:00</>, what: <><b>対応中のまま終了予定を過ぎています　かえで</b><p>K-1213-016 シン様・自宅。この後のかえでの予約はありません。</p></>, act: <a className="ab ab--sm" href="#/admin/dispatch">派遣ボードへ</a> },
    { cls: "", when: <><b className="num">のこり {left(1185)}分</b>期限 {hhmm(1185)}</>, what: <><b>電話待ち　K-1213-032 ヨシ様</b> <Flags b={bookings[1]} /><p>みお 22:30〜60分・折返し希望「20:00 以降」</p></>, act: <a className="ab ab--sm" href="#/admin/ledger">担当して電話</a> },
    { cls: "", when: <><b>承認</b>応援</>, what: <><b>ことねの応援出勤（12/13 19:00–23:00）</b><p>岐阜店長は承認済み。小牧店長の承認待ちです。</p></>, act: <a className="ab ab--sm" href="#/admin/shifts">確認する</a> },
    { cls: "", when: <><b>精算</b>15:00</>, what: <><b>精算待ち　K-1213-012 アキ様</b><p>みお 60分・17,000円</p></>, act: <a className="ab ab--sm" href="#/admin/ledger">精算する</a> },
  ];
  return (
    <Shell active="home" title="ホーム" q={q} actions={<a className="ab ab--p" href="#/admin/ledger">電話で受付</a>}>
      <div className="content">
        <div className="kpis">
          <a className="kpi kpi--alert" href="#/admin/ledger"><span>電話待ち</span><b>2</b></a>
          <a className="kpi kpi--warn" href="#/admin/ledger"><span>確認中</span><b>1</b></a>
          <a className="kpi" href="#/admin/dispatch"><span>確定・出発待ち</span><b>2</b></a>
          <a className="kpi kpi--warn" href="#/admin/dispatch"><span>移動中・対応中</span><b>3</b></a>
          <a className="kpi" href="#/admin/ledger"><span>本日売上（精算済み）</span><b>{yen(24000)}</b></a>
        </div>
        <div className="split" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <section className="card" aria-labelledby="todo">
            <div className="card-h"><h2 id="todo">いまやること</h2><span style={{ fontSize: 12, color: "var(--muted)" }}>急ぐ順。片付くと消えます</span></div>
            <ul className="queue">
              {queue.map((x, i) => (
                <li key={i} className={`q ${x.cls}`}>
                  <div className="q-when">{x.when}</div>
                  <div className="q-what">{x.what}</div>
                  <div>{x.act}</div>
                </li>
              ))}
            </ul>
          </section>
          <section className="card" aria-labelledby="tl">
            <div className="card-h"><h2 id="tl">今夜の番組表</h2><a className="ab ab--ghost ab--sm" href="#/admin/shifts">出勤・班表へ</a></div>
            <div className="card-b" style={{ padding: 0 }}>
              <MiniGantt list={komaki} from={from} to={to} />
            </div>
          </section>
        </div>
      </div>
    </Shell>
  );
}

function MiniGantt({ list, from, to }: { list: typeof casts; from: number; to: number }) {
  const hours = (to - from) / 60;
  const pct = (m: number) => `${((m - from) / (to - from)) * 100}%`;
  return (
    <div className="gantt">
      <div style={{ minWidth: 520 }}>
        <div className="g-head" style={{ gridTemplateColumns: "88px 1fr" }}>
          <span style={{ padding: "6px 12px" }}>女の子</span>
          <div className="g-hours" style={{ "--hours": hours } as CSSProperties}>
            {Array.from({ length: hours }, (_, i) => <span key={i}>{(from / 60 + i) % 24 === 0 ? 24 : from / 60 + i}</span>)}
          </div>
        </div>
        {list.map((c) => (
          <div className="g-row" key={c.id} style={{ gridTemplateColumns: "88px 1fr", minHeight: 36 }}>
            <div className="g-name"><b>{c.name}</b></div>
            <div className="g-track" style={{ "--hours": hours, height: 36 } as CSSProperties}>
              {c.segments.filter((s) => s.shop === "komaki").map((s, i) => (
                <span key={i} className={`bar${s.support ? " bar--sup" : ""}`} style={{ left: pct(Math.max(s.from, from)), width: `calc(${pct(s.to)} - ${pct(Math.max(s.from, from))})`, top: 13, height: 10, background: s.support ? shopById("gifu").color : "#d8cebf" }} />
              ))}
              {c.booked.filter(([a]) => a >= from).map(([a, b]) => (
                <span key={a} className="bar" style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})`, top: 7, height: 22, background: "var(--ink)", fontSize: 11, lineHeight: "22px", padding: "0 4px" }}>{hhmm(a)}</span>
              ))}
              <span className="nowline" style={{ left: pct(NOW) }} />
            </div>
          </div>
        ))}
        <p style={{ fontSize: 12, color: "var(--muted)", padding: "8px 12px", margin: 0 }}>細い帯＝出勤、黒＝予約、斜線＝他店からの応援、赤線＝現在</p>
      </div>
    </div>
  );
}

/* ───────── 予約台帳 ───────── */
export function Ledger({ q }: { q: URLSearchParams }) {
  const role = roleOf(q);
  const claimed = q.get("claimed") !== "0";
  const [tab, setTab] = useState("pre");
  const [sel, setSel] = useState("K-1213-031");
  const tabs = [
    { k: "pre", label: "確定前", n: 3, filter: (b: Booking) => b.status === "phone_wait" || b.status === "confirming" },
    { k: "settle", label: "精算待ち", n: 1, filter: (b: Booking) => b.status === "settle_wait" },
    { k: "today", label: "本日すべて", n: bookings.length, filter: () => true },
    { k: "later", label: "明日以降", n: 76, filter: () => false },
    { k: "hist", label: "終了・期限切れ", n: 2, filter: (b: Booking) => b.status === "done" || b.status === "expired" },
  ];
  const cur = tabs.find((t) => t.k === tab)!;
  const rows = bookings.filter(cur.filter).sort((a, b) => (a.deadline ?? a.start) - (b.deadline ?? b.start));
  const b = bookings.find((x) => x.no === sel)!;
  const cast = castById(b.cast);
  const showFull = role === "manager" || claimed;
  const base = `#/admin/ledger${role === "staff" ? "?role=staff&" : "?"}`;
  return (
    <Shell
      active="ledger"
      title="予約台帳"
      q={q}
      actions={<a className="ab ab--p" href="#/admin/ledger">電話で受付</a>}
      protoItems={[{ label: "担当済み", href: `${base}claimed=1` }, { label: "未担当", href: `${base}claimed=0` }]}
    >
      <div className="content">
        <div className="split">
          <section className="card">
            <div className="tabsA" role="tablist">
              {tabs.map((t) => (
                <button key={t.k} role="tab" aria-selected={t.k === tab} onClick={() => setTab(t.k)}>
                  {t.label}<span className={`cnt${t.k === "pre" ? " cnt--hot" : ""}`}>{t.n}</span>
                </button>
              ))}
            </div>
            <div className="tools">
              <input className="ai" style={{ flex: "1 1 220px" }} placeholder="予約番号・お名前・電話番号の下 4 桁" aria-label="予約を探す" />
              <select className="ai" aria-label="日付"><option>12/13（土）</option><option>12/14（日）</option></select>
              <select className="ai" aria-label="受付経路"><option>ネット・電話</option><option>ネットのみ</option><option>電話のみ</option></select>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="tbl tbl--resp">
                <thead>
                  <tr><th>期限・開始</th><th>状態</th><th>お客様</th><th>女の子・内容</th><th>派遣先</th><th className="r">金額</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.no} aria-selected={r.no === sel} onClick={() => setSel(r.no)} style={{ cursor: "pointer" }} className="stripe">
                      <td className="t" style={{ boxShadow: `inset 3px 0 0 ${r.status === "phone_wait" ? "var(--danger)" : r.status === "confirming" ? "var(--warn)" : "transparent"}` }}>
                        {r.deadline ? <><b style={{ color: left(r.deadline) <= 20 ? "var(--danger)" : undefined }}>のこり {left(r.deadline)}分</b><br /><span style={{ color: "var(--muted)" }}>開始 {hhmm(r.start)}</span></> : <>開始 {hhmm(r.start)}</>}
                      </td>
                      <td data-h="状態"><Badge s={r.status} />{r.channel === "tel" && <span className="badge b-mute" style={{ marginLeft: 4 }}>電話</span>}{r.staff && <span style={{ fontSize: 12, color: "var(--muted)", marginLeft: 4 }}>{r.staff}</span>}</td>
                      <td data-h="お客様">{r.customer} <span className="num" style={{ color: "var(--muted)" }}>{role === "manager" ? fullTel(r.phoneTail) : masked(r.phoneTail)}</span><Flags b={r} />{r.callback && r.callback !== "いつでも" && <span className="badge b-info" style={{ marginLeft: 4 }}>折返し {r.callback}</span>}</td>
                      <td data-h="内容">{castById(r.cast).name}・{r.min}分</td>
                      <td data-h="派遣先">{r.area}・{r.place.startsWith("ホテル") ? r.place : r.place === "自宅" ? "自宅" : r.place}</td>
                      <td className="r" data-h="金額">{yen(r.total)}円</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr><td colSpan={6} style={{ height: 80, textAlign: "center", color: "var(--muted)" }}>このタブに対応待ちの予約はありません。</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <aside className="card drawer" aria-label="選択中の予約">
            <div className="card-h">
              <h2 className="num">{b.no}</h2>
              <Badge s={b.status} />
            </div>
            <div className="card-b" style={{ display: "grid", gap: 16 }}>
              {b.deadline && (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end" }}>
                  <div><span style={{ fontSize: 12, color: "var(--muted)" }}>確認期限 {hhmm(b.deadline)}</span><div className="countdown" aria-live="polite">のこり {left(b.deadline)}分</div></div>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>不通 {b.calls ?? 0} 回</span>
                </div>
              )}
              <dl className="kv">
                <dt>お客様</dt><dd>{b.customer} 様 <Flags b={b} /></dd>
                <dt>電話</dt>
                <dd>
                  {showFull ? (
                    <>
                      <a className="num" href={`tel:${fullTel(b.phoneTail)}`} style={{ fontSize: 18, fontWeight: 600 }}>{fullTel(b.phoneTail)}</a>
                      {role === "staff" && <div style={{ fontSize: 12, color: "var(--muted)" }}>担当した時点で全桁を表示し、記録しました（{hhmm(NOW)} 佐藤）</div>}
                    </>
                  ) : (
                    <span className="num">{masked(b.phoneTail)}</span>
                  )}
                </dd>
                <dt>折返し希望</dt><dd>{b.callback ?? "—"}</dd>
                <dt>内容</dt><dd className="num">{cast.name}・12/13 {hhmm(b.start)}〜{b.min}分</dd>
                <dt>派遣先</dt><dd>{b.area}・{b.place}</dd>
                <dt>合計</dt><dd className="num">{yen(b.total)}円（コース・指名・交通費・入会金込み）</dd>
              </dl>
              {role === "staff" && !claimed ? (
                <button className="ab ab--p" style={{ height: 44 }}>担当して電話する（全桁を表示）</button>
              ) : (
                <>
                  <div>
                    <p className="fl">通話の結果</p>
                    <div className="callgrid">
                      <button className="ab ab--p">つながった・内容確認へ</button>
                      <button className="ab">出ない</button>
                      <button className="ab">話し中</button>
                      <button className="ab">かけ直し希望</button>
                      <button className="ab">番号違い</button>
                      <button className="ab">お客様がキャンセル</button>
                    </div>
                  </div>
                  <div>
                    <p className="fl">復唱して確認<small>すべて確認すると確定できます</small></p>
                    {["日時 12/13 20:30〜", "女の子 えま（写真指名）", "コース 90分", "派遣先 春日井市・ホテル", `合計 ${yen(b.total)}円`].map((x, i) => (
                      <label key={x} className="check"><input type="checkbox" defaultChecked={i < 2} />{x}</label>
                    ))}
                  </div>
                  <button className="ab ab--p" style={{ height: 44 }} disabled>予約を確定する（あと 3 項目）</button>
                </>
              )}
            </div>
          </aside>
        </div>
      </div>
    </Shell>
  );
}

/* ───────── 女の子：料金・オプション ───────── */
export function CastPricing({ q }: { q: URLSearchParams }) {
  const c = castById("ema");
  const empty = q.get("state") === "empty";
  const [own, setOwn] = useState<Record<number, string>>({ 90: "23000" });
  const [special, setSpecial] = useState("2000");
  const dirty = Object.keys(own).length + (special !== "2000" ? 1 : 0);
  return (
    <Shell
      active="cast"
      title="女の子 ／ えま"
      q={q}
      protoItems={[{ label: "通常", href: "#/admin/cast" }, { label: "店舗オプション未設定", href: "#/admin/cast?state=empty" }]}
    >
      <div className="content" style={{ paddingBottom: 0 }}>
        <section className="card">
          <div className="card-b" style={{ display: "grid", gridTemplateColumns: "64px 1fr auto", gap: 16, alignItems: "center" }}>
            <Portrait cast={c} ks={26} label={false} />
            <div>
              <b style={{ fontFamily: "var(--mincho)", fontSize: 18 }}>えま</b> <span className="num" style={{ color: "var(--muted)" }}>22歳・小牧店所属・新人</span>
              <div style={{ fontSize: 13, color: "var(--muted)" }}>本日 18:30–24:00 出勤・掲載中</div>
            </div>
            <a className="ab ab--sm" href="#/girl/mio">客人端で見る</a>
          </div>
          <div className="tabsA" role="tablist">
            {["プロフィール", "料金・オプション", "出勤", "契約・バック", "ログイン"].map((t) => (
              <button key={t} role="tab" aria-selected={t === "料金・オプション"}>{t}</button>
            ))}
          </div>
        </section>

        <div className="split" style={{ gridTemplateColumns: "1fr 320px" }}>
          <div style={{ display: "grid", gap: 24 }}>
            <section className="card">
              <div className="card-h"><h2>コース料金</h2><span style={{ fontSize: 12, color: "var(--muted)" }}>空欄は店舗の料金をそのまま使います</span></div>
              <table className="tbl">
                <thead><tr><th>コース</th><th className="r">店舗の料金</th><th>えまの料金</th><th className="r">お客様に表示される額</th></tr></thead>
                <tbody>
                  {courses.map((x) => (
                    <tr key={x.min} className={own[x.min] ? "dirty" : ""}>
                      <td className="t">{x.min}分</td>
                      <td className="r">{yen(x.price)}円</td>
                      <td>
                        <input className="ai num" style={{ width: 120, height: 30 }} inputMode="numeric" placeholder={String(x.price)} value={own[x.min] ?? ""} aria-label={`${x.min}分のえまの料金`}
                          onChange={(e) => setOwn((o) => { const n = { ...o }; if (e.target.value) n[x.min] = e.target.value; else delete n[x.min]; return n; })} />
                      </td>
                      <td className="r">{yen(Number(own[x.min] ?? x.price))}円{own[x.min] && <span className="badge b-warn" style={{ marginLeft: 6 }}>個別</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className={`card${special !== "2000" ? " dirty" : ""}`}>
              <div className="card-h"><h2>特別指名料</h2><span style={{ fontSize: 12, color: "var(--muted)" }}>どの店舗で出勤しても、えまの指名に加算</span></div>
              <div className="card-b fgrid">
                <label><span className="fl">金額</span><input className="ai num" value={special} onChange={(e) => setSpecial(e.target.value)} inputMode="numeric" style={{ width: "100%" }} /></label>
                <div className="preview"><h3>お客様の見え方</h3>写真指名 1,000円 ＋ 特別指名料 {yen(Number(special || 0))}円</div>
              </div>
            </section>
            <section className="card">
              <div className="card-h"><h2>できること（オプション）</h2><a className="ab ab--ghost ab--sm" href="#/admin">店舗のオプション設定へ</a></div>
              {empty ? (
                <div className="card-b">
                  <div style={{ border: "1px dashed var(--line-strong)", borderRadius: 8, padding: 16 }}>
                    <b>小牧店にはまだオプションがありません。</b>
                    <p style={{ margin: "4px 0 12px", color: "var(--muted)", fontSize: 13 }}>先に店舗のオプション（名前と料金）を登録すると、ここで女の子ごとに「対応する・しない」と個別料金を選べます。</p>
                    <a className="ab ab--p ab--sm" href="#/admin">店舗のオプションを登録する</a>
                  </div>
                </div>
              ) : (
                <table className="tbl">
                  <thead><tr><th>オプション</th><th>対応</th><th className="r">店舗の料金</th><th>えまの料金</th></tr></thead>
                  <tbody>
                    {options.map((o, i) => (
                      <tr key={o.key}>
                        <td>{o.label}</td>
                        <td><label className="check" style={{ padding: 0 }}><input type="checkbox" defaultChecked={i !== 1} />対応する</label></td>
                        <td className="r">{yen(o.fee)}円</td>
                        <td><input className="ai num" style={{ width: 120, height: 30 }} placeholder={String(o.fee)} aria-label={`${o.label}のえまの料金`} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
          <aside className="card drawer">
            <div className="card-h"><h2>客人端での見え方</h2></div>
            <div className="card-b" style={{ background: "var(--paper)", display: "grid", gridTemplateColumns: "72px 1fr", gap: 12 }}>
              <Portrait cast={c} ks={28} label={false} />
              <div style={{ fontSize: 13 }}>
                <b style={{ fontFamily: "var(--mincho)", fontSize: 16 }}>えま</b> <span className="num" style={{ color: "var(--muted)" }}>22歳</span>
                <div style={{ fontWeight: 600, marginTop: 4 }} className="num">60分 15,000円から</div>
                <div style={{ color: "var(--muted)" }} className="num">特別指名料 +{yen(Number(special || 0))}円</div>
                <div style={{ color: "var(--muted)", marginTop: 6 }} className="num">90分は {yen(Number(own[90] ?? 22000))}円で表示</div>
              </div>
            </div>
            <p style={{ fontSize: 12, color: "var(--muted)", padding: "0 16px 12px", margin: 0 }}>カードには最も短いコースの店舗料金を「から」で表示します（指名料は別）。</p>
          </aside>
        </div>
      </div>
      <div className="savebar" role="region" aria-label="保存">
        <span>{dirty ? `未保存の変更 ${dirty} 件（料金・オプションをまとめて保存）` : "変更はありません"}</span>
        <span style={{ display: "flex", gap: 8 }}>
          <button className="ab" onClick={() => { setOwn({}); setSpecial("2000"); }}>変更を取り消す</button>
          <button className="ab ab--p" disabled={!dirty}>保存する</button>
        </span>
      </div>
    </Shell>
  );
}

/* ───────── 出勤・班表 ───────── */
export function Shifts({ q }: { q: URLSearchParams }) {
  const from = 600, to = 1560;
  const hours = (to - from) / 60;
  const pct = (m: number) => `${((m - from) / (to - from)) * 100}%`;
  const w = (a: number, b: number) => `calc(${pct(b)} - ${pct(a)})`;
  const list = casts.filter((c) => c.segments.some((s) => s.shop === "komaki"));
  return (
    <Shell active="shifts" title="出勤・班表" q={q} actions={<button className="ab ab--p">出勤を追加</button>}>
      <div className="content">
        <section className="card">
          <div className="tools" style={{ justifyContent: "space-between" }}>
            <div className="tt-days" style={{ margin: 0 }}>
              {["12/13 土", "14 日", "15 月", "16 火", "17 水", "18 木", "19 金"].map((d, i) => (
                <button key={d} aria-pressed={i === 0}>{d}</button>
              ))}
            </div>
            <span style={{ fontSize: 13, color: "var(--muted)" }} className="num">本日 {list.length} 名・延べ 41 時間</span>
          </div>
          <div className="gantt">
            <div className="gantt-in">
              <div className="g-head">
                <span style={{ padding: "6px 12px" }}>女の子</span>
                <div className="g-hours" style={{ "--hours": hours } as CSSProperties}>
                  {Array.from({ length: hours }, (_, i) => <span key={i}>{10 + i}</span>)}
                </div>
              </div>
              {list.map((c) => (
                <div className="g-row" key={c.id}>
                  <div className="g-name"><b>{c.name}</b>{c.home !== "komaki" && <div style={{ fontSize: 11, color: shopById(c.home).color }}>{shopById(c.home).name}所属</div>}</div>
                  <div className="g-track" style={{ "--hours": hours } as CSSProperties}>
                    {c.segments.map((s, i) => {
                      const sh = shopById(s.shop);
                      const other = s.shop !== "komaki";
                      return (
                        <span key={i}>
                          <span className={`bar${s.support ? " bar--sup" : ""}`} style={{ left: pct(s.from), width: w(s.from, s.to), background: other ? "#9aa79d" : s.support ? sh.color : "var(--ink)" }}>
                            {other ? `${sh.name}（参照）` : s.support ? `応援 ${hhmm(s.from)}–${hhmm(s.to)}` : `${hhmm(s.from)}–${hhmm(s.to)}`}
                          </span>
                          {other && <span className="bar bar--buf" style={{ left: pct(s.to), width: w(s.to, s.to + 60) }}>移動 60分</span>}
                        </span>
                      );
                    })}
                    {c.id === "yui" && <span className="bar bar--req" style={{ left: pct(1440), width: w(1440, 1500) }}>延長申請 24:00–25:00</span>}
                    {c.id === "hina" && <span className="bar bar--req bar--bad" style={{ left: pct(1260), width: w(1260, 1380), top: 4, height: 18, lineHeight: "16px" }}>申請 21:00–23:00 重複</span>}
                    <span className="nowline" style={{ left: pct(NOW) }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <p style={{ fontSize: 12, color: "var(--muted)", padding: "8px 16px", margin: 0, borderTop: "1px solid var(--line)" }}>
            黒＝小牧店の出勤、斜線＝他店からの応援、灰＝他店での出勤（参照のみ）と移動時間、点線＝申請中、赤枠＝既存の出勤と重なる
          </p>
        </section>
        <section className="card">
          <div className="card-h"><h2>承認待ち</h2><span className="cnt cnt--hot">2</span></div>
          <ul className="queue">
            <li className="q q--warn">
              <div className="q-when"><b>応援</b>12/13</div>
              <div className="q-what"><b>ことね（岐阜店所属）19:00–23:00 を小牧店で</b><p>岐阜店長 承認済み ・ 小牧店長 未承認。岐阜店の出勤 17:00 終了から移動 60 分を確保済み。</p></div>
              <div style={{ display: "flex", gap: 8 }}><button className="ab ab--sm">見送る</button><button className="ab ab--p ab--sm">小牧店長として承認</button></div>
            </li>
            <li className="q q--hot">
              <div className="q-when"><b>申請</b>12/13</div>
              <div className="q-what"><b>ひな 21:00–23:00 の追加申請</b><p>17:00–22:00 の出勤と 1 時間重なっています。承認するには既存の出勤を延長に変更してください。</p></div>
              <div style={{ display: "flex", gap: 8 }}><button className="ab ab--sm">差し戻す</button><button className="ab ab--sm">延長に変更して承認</button></div>
            </li>
          </ul>
        </section>
      </div>
    </Shell>
  );
}

/* ───────── お客様 ───────── */
export function Customers({ q }: { q: URLSearchParams }) {
  const role = roleOf(q);
  return (
    <Shell active="customers" title="お客様" q={q}>
      <div className="content">
        <section className="card">
          <div className="tools">
            <input className="ai" style={{ flex: "1 1 240px" }} placeholder="お名前・電話番号（下 4 桁でも可）" aria-label="お客様を探す" />
            {["すべて", "常連", "要注意", "初回", "30 日以上ご無沙汰"].map((f, i) => (
              <button key={f} className={`ab ab--sm${i === 0 ? " ab--p" : ""}`} aria-pressed={i === 0}>{f}</button>
            ))}
          </div>
          {role === "staff" && <p style={{ margin: 0, padding: "8px 16px", fontSize: 12, color: "var(--muted)", borderBottom: "1px solid var(--line)" }}>店員の表示では電話番号の中 4 桁を隠しています。全桁は予約を担当したときだけ表示されます。</p>}
          <div style={{ overflowX: "auto" }}>
            <table className="tbl tbl--resp">
              <thead><tr><th>お名前</th><th>電話番号</th><th className="r">利用回数</th><th>最終利用</th><th className="r">累計</th><th>区分</th><th>メモ</th></tr></thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.tail}>
                    <td><b>{c.name}</b></td>
                    <td className="t" data-h="電話">{role === "manager" ? fullTel(c.tail) : masked(c.tail)}</td>
                    <td className="r" data-h="回数">{c.visits}回</td>
                    <td className="t" data-h="最終">{c.last}</td>
                    <td className="r" data-h="累計">{yen(c.spend)}円</td>
                    <td data-h="区分">{c.tags.map((t) => <span key={t} className={`badge ${t === "要注意" ? "b-danger" : t === "常連" ? "b-ok" : "b-mute"}`}>{t}</span>)}</td>
                    <td style={{ color: "var(--muted)" }}>{c.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager"><span className="num">1–11 件目 / 1,284 件</span><span style={{ display: "flex", gap: 8 }}><button className="ab ab--sm" disabled>前へ</button><button className="ab ab--sm">次へ</button></span></div>
        </section>
      </div>
    </Shell>
  );
}

/* ───────── 派遣ボード ───────── */
export function Dispatch({ q }: { q: URLSearchParams }) {
  const job = (b: Booking, acts: ReactNode, extra?: ReactNode, late?: boolean) => (
    <article className="job" key={b.no} style={late ? { boxShadow: "inset 3px 0 0 var(--danger)" } : undefined}>
      <div className="job-top"><span className="job-time">{hhmm(b.start)}–{hhmm(b.start + b.min)}</span><span className="num" style={{ fontSize: 12, color: "var(--muted)" }}>{b.no}</span></div>
      <div><b style={{ fontFamily: "var(--mincho)", fontSize: 16 }}>{castById(b.cast).name}</b>　{b.customer} 様・{b.min}分 <Flags b={b} /></div>
      <p>{b.area}・{b.place}</p>
      {b.note && <p style={{ color: "var(--danger)", fontWeight: 600 }}>{b.note}</p>}
      {extra}
      <div className="job-acts">{acts}</div>
    </article>
  );
  const by = (s: BookingStatus) => bookings.filter((b) => b.status === s);
  return (
    <Shell active="dispatch" title="派遣ボード" q={q}>
      <div className="content">
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>確定した予約の「出発 → 到着 → 終了・精算」をここで進めます。確定前の予約は予約台帳で扱います。</p>
        <div className="lanes">
          <section className="lane">
            <h2>出発待ち <span className="cnt">{by("confirmed").length}</span></h2>
            {by("confirmed").map((b) => job(b, <><button className="ab ab--p ab--sm">出発した</button><a className="ab ab--sm" href="#/admin/ledger">詳細</a></>))}
          </section>
          <section className="lane">
            <h2>移動中 <span className="cnt">{by("dispatched").length}</span></h2>
            {by("dispatched").map((b) => job(b, <><button className="ab ab--p ab--sm">到着・開始</button><button className="ab ab--sm">到着時刻を入力</button></>, <p className="num">18:20 出発・安全確認の連絡予定 19:30</p>))}
          </section>
          <section className="lane">
            <h2>対応中 <span className="cnt">{by("in_service").length}</span></h2>
            {by("in_service").map((b) =>
              b.cast === "kaede"
                ? job(
                    b,
                    <><button className="ab ab--p ab--sm">終了と入金を記録</button><button className="ab ab--sm">終了だけ記録</button></>,
                    <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "grid", gap: 8 }}>
                      <div className="fgrid" style={{ gridTemplateColumns: "1fr 1fr" }}>
                        <label><span className="fl">実際の終了</span><input className="ai num" defaultValue="19:10" style={{ width: "100%" }} /></label>
                        <label><span className="fl">受取方法</span><select className="ai" style={{ width: "100%" }}><option>現金（前回と同じ）</option><option>カード</option></select></label>
                      </div>
                      <label><span className="fl">受取金額<small>予約時の合計 {yen(b.total)}円</small></span><input className="ai num" defaultValue={String(b.total)} style={{ width: "100%" }} /></label>
                    </div>,
                    true,
                  )
                : job(b, <><button className="ab ab--sm">終了・精算</button></>),
            )}
          </section>
        </div>
      </div>
    </Shell>
  );
}
