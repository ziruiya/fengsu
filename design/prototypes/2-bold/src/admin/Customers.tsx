import { BOOKINGS, CUSTOMERS, girlById, hm, maskTel, yen } from "../data";
import { AdminShell, Badge, roleOf } from "./ui";

export function Customers({ q }: { q: URLSearchParams }) {
  const role = roleOf();
  const sel = CUSTOMERS.find((c) => c.id === q.get("sel"));
  const keep = role === "staff" ? "&role=staff" : "";
  const hist = sel ? BOOKINGS.filter((b) => b.phone === sel.phone) : [];
  return (
    <AdminShell
      title="お客様" active="お客様"
      dock={sel ? (
        <div className="cp">
          <div className="cp-h"><h2>{sel.nick} 様</h2>{sel.flag && <span className={`bd ${sel.flag === "常連" ? "bd-ok" : "bd-danger"}`}>{sel.flag}</span>}</div>
          <p className="cp-telbig num">{maskTel(sel.phone, role)}</p>
          {role === "staff" && <p className="muted small">店員は番号の一部を伏せて表示します。予約を担当すると通話パネルで全桁が出ます（記録されます）。</p>}
          <dl className="cp-what">
            <dt>来店</dt><dd>{sel.visits}回</dd><dt>最終</dt><dd>{sel.last}</dd><dt>累計</dt><dd><span className="num">{yen(sel.spend)}</span>円</dd><dt>よく指名</dt><dd>{sel.fav ?? "—"}</dd>
          </dl>
          {sel.note && <p className="cust-note">メモ：{sel.note}</p>}
          <a className="abtn abtn-act abtn-block" href={`#/admin/call?c=${sel.id}${keep}`}>この方で電話受付</a>
          <button className="abtn abtn-ghost abtn-block">前回と同じ内容で受付</button>
          <h3 className="cp-h3">予約の履歴</h3>
          <ul className="cp-hist">
            {hist.length ? hist.map((b) => <li key={b.no}><span className="num">{b.date ?? "12/13"} {hm(b.start)}</span> {girlById(b.girl).name}・{b.course} <Badge s={b.status} /></li>) : <li className="muted">この店での履歴はありません</li>}
          </ul>
        </div>
      ) : undefined}
    >
      <div className="cfilter">
        <label className="ad-search wide"><span className="sr">検索</span><input placeholder="電話番号の下4桁・名前で探す" defaultValue="" /></label>
        <div className="segs" role="group" aria-label="しぼりこみ">
          <button aria-pressed="true">すべて <span className="num">12</span></button><button aria-pressed="false">常連 <span className="num">4</span></button><button aria-pressed="false">要注意・受付不可 <span className="num">2</span></button><button aria-pressed="false">未収あり <span className="num">1</span></button>
        </div>
      </div>
      <table className="tbl">
        <thead><tr><th>お名前</th><th>電話番号</th><th className="r">来店</th><th>最終</th><th className="r">累計</th><th>よく指名</th><th>注意</th></tr></thead>
        <tbody>
          {CUSTOMERS.map((c) => (
            <tr key={c.id} className={c.id === sel?.id ? "is-sel" : undefined}>
              <td><a className="rowlink" href={`#/admin/customers?sel=${c.id}${keep}`}>{c.nick}</a></td>
              <td className="num tel">{maskTel(c.phone, role)}</td>
              <td className="r num">{c.visits}</td>
              <td className="num">{c.last}</td>
              <td className="r num">{yen(c.spend)}</td>
              <td>{c.fav ?? "—"}</td>
              <td>{c.flag && c.flag !== "常連" ? <span className="bd bd-danger">{c.flag}</span> : c.flag ? <span className="bd bd-ok">常連</span> : null}{c.note && <span className="muted small"> {c.note}</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <nav className="pager" aria-label="ページ"><span>1–12 / 12件</span><button className="abtn abtn-ghost" disabled>前へ</button><button className="abtn abtn-ghost" disabled>次へ</button></nav>
    </AdminShell>
  );
}
