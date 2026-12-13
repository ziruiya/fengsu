import { BOOKINGS, GIRLS, NOW, girlById, hm, yen } from "../data";
import { AdminShell, Badge } from "./ui";

type Todo = { tone: "danger" | "warn" | "prog" | "neutral"; kind: string; title: string; detail: string; action: string; href: string; when?: string };

const TODOS: Todo[] = [
  { tone: "danger", kind: "店側の確認漏れ", title: "#1089 N 様 19:00 みお が期限切れ", detail: "お客様へ店長からお詫びの折り返し。理由を選んで記録してください。", action: "折り返す", href: "#/admin/customers?sel=c08", when: "20:22" },
  { tone: "danger", kind: "期限まで 8分", title: "#1101 たなか 様 22:00 みお・90分", detail: "ネット仮予約。折返し希望：いつでも。常連（4回）。", action: "担当して電話", href: "#/admin/ledger?open=1101", when: "21:18" },
  { tone: "warn", kind: "超過 10分", title: "#1096 みお 対応中（予定 21:00 まで）", detail: "次の仮予約 #1101 22:00 に影響する可能性。お客様への遅れ連絡が必要か確認。", action: "派遣ボードで見る", href: "#/admin/dispatch?open=1096", when: "21:00" },
  { tone: "warn", kind: "期限まで 20分", title: "#1102 K 様 23:30 りお・60分", detail: "ネット仮予約・初めてのお客様。折返し希望：21:30以降。", action: "担当して電話", href: "#/admin/ledger?open=1102", when: "21:30" },
  { tone: "prog", kind: "出発待ち", title: "#1100 M 様 22:00 りお（要注意）", detail: "21:40 までに出発。お伺い先：小牧市・ホテル。", action: "派遣する", href: "#/admin/dispatch", when: "21:40" },
  { tone: "neutral", kind: "精算", title: "未収 2件・合計 29,000円", detail: "#1090 つむぎ 23,000円／#1091 つむぎ 残り 6,000円", action: "精算する", href: "#/admin/ledger?tab=pay", },
  { tone: "neutral", kind: "応援の確認", title: "ひなた 12/14 岐阜店 18:00〜24:00", detail: "岐阜店から応援の依頼。両店の店長の確認が必要です。", action: "確認する", href: "#/admin/shifts" },
];

export function AdminHome() {
  const tl = GIRLS.filter((g) => g.shifts.some((s) => s.shop === "komaki" && s.end > NOW));
  const from = 18 * 60, to = 29 * 60;
  const pct = (t: number) => `${((t - from) / (to - from)) * 100}%`;
  return (
    <AdminShell title="ホーム" active="ホーム">
      <dl className="kpis">
        <div><dt>本日の予約</dt><dd className="num">14</dd></div>
        <div><dt>売上（精算済）</dt><dd><span className="num">182,000</span>円</dd></div>
        <div><dt>出勤中</dt><dd className="num">5<small>名</small></dd></div>
        <div><dt>未収</dt><dd className="num is-warn">2<small>件</small></dd></div>
      </dl>

      <section className="panel" aria-labelledby="todo-h">
        <div className="panel-h"><h2 id="todo-h">今やること</h2><p>急ぐ順に並んでいます。終わると消えます。</p></div>
        <ol className="todo">
          {TODOS.map((t) => (
            <li key={t.title} className={`todo-row tone-${t.tone}`}>
              <span className="todo-kind">{t.kind}{t.when && <span className="num">{t.when}</span>}</span>
              <div className="todo-body"><b>{t.title}</b><p>{t.detail}</p></div>
              <a className={`abtn ${t.tone === "danger" ? "abtn-act" : "abtn-ghost"}`} href={t.href}>{t.action}</a>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel" aria-labelledby="tl-h">
        <div className="panel-h"><h2 id="tl-h">今夜の流れ</h2><p>女の子ごとの予約。帯を選ぶと詳細を開きます。</p></div>
        <div className="tl">
          <div className="tl-axis">{Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60).map((t) => <span key={t} style={{ left: pct(t) }} className="num">{t >= 1440 ? hm(t - 1440) : hm(t)}</span>)}</div>
          {tl.map((g) => {
            const sh = g.shifts.find((s) => s.shop === "komaki")!;
            const bs = BOOKINGS.filter((b) => b.girl === g.id && !b.date && b.end > from && !["cancelled", "expired_store"].includes(b.status));
            return (
              <div className="tl-row" key={g.id}>
                <span className="tl-name">{g.name}</span>
                <div className="tl-track">
                  <span className="tl-shift" style={{ left: pct(Math.max(sh.start, from)), width: `calc(${pct(sh.end)} - ${pct(Math.max(sh.start, from))})` }} />
                  {bs.map((b) => (
                    <a key={b.no} href={`#/admin/ledger?open=${b.no}`} className={`tl-b st-${b.status}`} style={{ left: pct(Math.max(b.start, from)), width: `calc(${pct(b.end)} - ${pct(Math.max(b.start, from))})` }}>
                      <span className="num">#{b.no}</span>
                    </a>
                  ))}
                </div>
              </div>
            );
          })}
          <span className="tl-now" style={{ left: `calc(84px + (100% - 84px) * ${(NOW - from) / (to - from)})` }} aria-hidden />
        </div>
        <ul className="tl-legend"><li><i className="st-phone_wait" />電話待ち</li><li><i className="st-confirmed" />確定</li><li><i className="st-in_service" />移動・対応中</li><li><i className="st-done_unpaid" />未収</li></ul>
      </section>

      <section className="panel" aria-labelledby="next-h">
        <div className="panel-h"><h2 id="next-h">このあと 2 時間</h2><a href="#/admin/ledger">台帳を開く</a></div>
        <table className="tbl">
          <thead><tr><th>時刻</th><th>No.</th><th>状態</th><th>女の子</th><th>お伺い先</th><th className="r">合計</th></tr></thead>
          <tbody>
            {BOOKINGS.filter((b) => !b.date && b.start >= NOW - 60 && b.start <= NOW + 120 && !["cancelled", "expired_store", "closed"].includes(b.status)).sort((a, b) => a.start - b.start).map((b) => (
              <tr key={b.no}><td className="num">{hm(b.start)}</td><td className="num">{b.no}</td><td><Badge s={b.status} /></td><td>{girlById(b.girl).name}</td><td>{b.area}</td><td className="r num">{yen(b.total)}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </AdminShell>
  );
}
