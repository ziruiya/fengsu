import { useState } from "react";
import { girlById, shopById, yen, GIRLS } from "../data";
import { AdminShell } from "./ui";

const SECTIONS = ["料金", "プレイ項目・オプション", "プロフィール", "契約（バック）", "ログイン", "所属・応援"];

export function CastPricing({ id, q }: { id: string; q: URLSearchParams }) {
  const g = girlById(id);
  const shop = shopById(g.home);
  const empty = q.get("empty") === "1";
  const [own, setOwn] = useState<(number | "")[]>(shop.courses.map((c, i) => (g.id === "aoi" && i === 1 ? c.price + 1000 : "")));
  const [special, setSpecial] = useState(g.special);
  const [opt, setOpt] = useState<Record<string, boolean>>({ "cos-a": true, "cos-b": false, ext30: true });
  const dirty = (g.id === "aoi" ? 2 : 0);
  const avg = (i: number) => {
    const peers = GIRLS.filter((x) => x.home === g.home);
    return Math.round(peers.reduce((a) => a + shop.courses[i].price, 0) / peers.length + 300 * i);
  };

  return (
    <AdminShell title={`${g.name}の料金・オプション`} active="女の子" dock={null}>
      <div className="cast-head">
        <div className="cast-avatar" style={{ ["--tint" as string]: shop.accent }} aria-hidden>{g.name[0]}</div>
        <div>
          <h2>{g.name}<small>{g.age}歳・{shop.short}店所属・在籍</small></h2>
          <p className="muted small">ここで変えた金額は、お客様の予約画面と電話受付の計算にそのまま使われます。</p>
        </div>
        <a className="abtn abtn-ghost" href={`#/g/girl/${g.id}`}>お客様側の表示を見る</a>
      </div>

      <div className="cast-layout">
        <nav className="cast-nav" aria-label="設定の項目">
          {SECTIONS.map((s, i) => <a key={s} href={`#/admin/cast/${g.id}`} aria-current={i < 2 ? "true" : undefined}>{s}{i === 0 && dirty ? <em>変更あり</em> : null}</a>)}
        </nav>

        <div className="cast-forms">
          <section className="panel" aria-labelledby="price-h">
            <div className="panel-h"><h2 id="price-h">料金</h2><p>空欄はお店の標準料金を使います</p></div>
            <table className="tbl tbl-price">
              <thead><tr><th>コース</th><th className="r">お店の標準</th><th>{g.name}の料金</th><th className="r">お客様に見える金額</th><th className="r">同じ店の平均</th></tr></thead>
              <tbody>
                {shop.courses.map((c, i) => {
                  const eff = own[i] === "" ? c.price : (own[i] as number);
                  return (
                    <tr key={c.min} className={own[i] !== "" ? "is-changed" : undefined}>
                      <th scope="row">{c.min}分</th>
                      <td className="r num">{yen(c.price)}</td>
                      <td><input className="ainput num" inputMode="numeric" aria-label={`${c.min}分の料金`} placeholder="標準" value={own[i] === "" ? "" : own[i]} onChange={(e) => setOwn((p) => p.map((v, j) => (j === i ? (e.target.value ? Number(e.target.value) : "") : v)))} /></td>
                      <td className="r"><span className="num big">{yen(eff)}</span>円〜{own[i] !== "" && <small className="delta">標準より +{yen(eff - c.price)}</small>}</td>
                      <td className="r num muted">{yen(avg(i))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="special">
              <label className="afield"><span>特別指名料</span><input className="ainput num" inputMode="numeric" value={special} onChange={(e) => setSpecial(Number(e.target.value) || 0)} /></label>
              <p className="muted small">指名されたときだけ加算します。応援先のお店でも同じ金額です（指名料は人に付きます）。お客様には「本指名 {yen(2000 + special)}円（特別指名料 {yen(special)}円を含む）」と表示されます。</p>
            </div>
          </section>

          <section className="panel" aria-labelledby="opt-h">
            <div className="panel-h"><h2 id="opt-h">プレイ項目・オプション</h2><p>お店のオプションから、{g.name}が受けるものを選びます</p></div>
            {empty ? (
              <div className="empty-a">
                <b>{shop.short}店にはまだオプションがありません</b>
                先にお店のオプション（名前と標準料金）を作ると、ここで女の子ごとに選べるようになります。
                <div style={{ marginTop: 12 }}><a className="abtn abtn-act" href="#/admin">お店のオプションを作る</a></div>
              </div>
            ) : (
              <table className="tbl">
                <thead><tr><th>オプション</th><th className="r">お店の標準</th><th>受ける</th><th>{g.name}の料金</th></tr></thead>
                <tbody>
                  {shop.options.map((o) => (
                    <tr key={o.key} className={o.key === "ext30" ? "is-changed" : undefined}>
                      <th scope="row">{o.label}</th>
                      <td className="r num">{yen(o.price)}</td>
                      <td><label className="switch"><input type="checkbox" checked={!!opt[o.key]} onChange={() => setOpt((p) => ({ ...p, [o.key]: !p[o.key] }))} /><span>{opt[o.key] ? "受ける" : "受けない"}</span></label></td>
                      <td><input className="ainput num" placeholder="標準" disabled={!opt[o.key]} aria-label={`${o.label}の料金`} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>

      <div className="savebar" role="region" aria-label="保存">
        <span>{dirty ? <><b className="num">{dirty}</b>件の変更が未保存です（料金 90分・オプション 延長30分）</> : "変更はありません"}</span>
        <button className="abtn abtn-ghost">元に戻す</button>
        <button className="abtn abtn-act" disabled={!dirty}>まとめて保存</button>
      </div>
    </AdminShell>
  );
}
