import { useState } from "react";
import type { Route } from "../router";
import { castById, castsOf, shopById, yen } from "../data";
import { Shell, Pill, Dl, ln, withQueries, cx } from "./ui";

type Tab = "basic" | "pricing" | "options" | "contract" | "login";
const TABS: [Tab, string][] = [
  ["basic", "基本情報"],
  ["pricing", "料金・指名料"],
  ["options", "プレイ項目"],
  ["contract", "契約（バック）"],
  ["login", "ログイン・所属"],
];

const shop = shopById("komaki");
const OPTIONS = shop.options.filter((o) => !o.label.startsWith("入会金"));
const NET_NOMINATION = shop.nominations.find((n) => n.label === "ネット指名")?.price ?? 1000;

/** "16,000" → 16000; blank → null (= use the shop's standard price). */
const num = (s: string) => {
  const n = Number(s.replace(/[^\d]/g, ""));
  return s.trim() === "" || Number.isNaN(n) ? null : n;
};
const fmt = (s: string) => {
  const n = num(s);
  return n === null ? "" : yen(n);
};

export function CastEdit({ r, id }: { r: Route; id: string }) {
  const cast = castById(id);
  const tabParam = r.q.get("tab") as Tab | null;
  const tab: Tab = TABS.some(([k]) => k === tabParam) ? (tabParam as Tab) : "pricing";
  const empty = r.q.get("empty") === "1";

  // Pricing state lives here so the unsaved dot on the tab survives tab switches.
  // Saved = blank (shop standard); the screen opens with typed-but-unsaved overrides.
  const [savedPrices, setSavedPrices] = useState<string[]>(["", "", ""]);
  const [prices, setPrices] = useState<string[]>(["16,000", "22,000", "28,000"]);
  const [savedSpecial, setSavedSpecial] = useState("");
  const [special, setSpecial] = useState("1,000");
  const pricingDirty = prices.some((p, i) => fmt(p) !== fmt(savedPrices[i])) || fmt(special) !== fmt(savedSpecial);

  const [savedOpts, setSavedOpts] = useState<boolean[]>([true, false, true]);
  const [opts, setOpts] = useState<boolean[]>([true, false, true]);
  const optsDirty = opts.some((o, i) => o !== savedOpts[i]);

  const tabHref = (k: Tab) => withQueries(r, { tab: k, empty: null });

  return (
    <Shell r={r} active="casts" title={`女の子：${cast.name}`}>
      <nav className="ad-crumb">
        <a href={ln(r, "/admin/casts/aoi")}>女の子</a> › {cast.name}（{cast.age}歳・{shopById(cast.home).name}所属）
        <Pill tone="ok">掲載中</Pill>
      </nav>

      <div className="ad-card ad-tabs">
        <div className="ad-tabs__bar" role="tablist">
          {TABS.map(([k, label]) => (
            <a key={k} role="tab" aria-selected={k === tab} href={tabHref(k)} className={cx("ad-tabs__tab", k === tab && "ad-tabs__tab--on")}>
              {label}
              {((k === "pricing" && pricingDirty) || (k === "options" && optsDirty)) && <span className="ad-tabs__dot" aria-label="未保存" />}
            </a>
          ))}
        </div>

        {tab === "pricing" && (
          <Pricing
            castName={cast.name}
            castId={cast.id}
            prices={prices}
            setPrices={setPrices}
            special={special}
            setSpecial={setSpecial}
            dirty={pricingDirty}
            onReset={() => { setPrices(savedPrices); setSpecial(savedSpecial); }}
            onSave={() => { const p = prices.map(fmt); setPrices(p); setSavedPrices(p); setSpecial(fmt(special)); setSavedSpecial(fmt(special)); }}
          />
        )}

        {tab === "options" && (
          <>
            <div className="ad-tabs__body">
              {empty ? (
                <div className="ad-empty">
                  <strong>この店舗にはまだオプションがありません</strong>
                  <p>先に店舗のオプション（名前と料金）を登録すると、ここで女の子ごとに「対応する／しない」を選べます。</p>
                  <a className="ad-btn ad-btn--act ad-btn--sm" href={ln(r, "/admin")}>料金 › オプションを登録する</a>
                </div>
              ) : (
                <>
                  <p className="ad-lead">店舗のオプションのうち、{cast.name}が対応するものを選びます。料金は店舗の設定に従います。</p>
                  <div className="ad-tablewrap">
                    <table className="ad-table">
                      <thead>
                        <tr><th>オプション</th><th style={{ textAlign: "right", width: 140 }}>料金（店舗）</th><th style={{ width: "48%" }}>対応</th></tr>
                      </thead>
                      <tbody>
                        {OPTIONS.map((o, i) => (
                          <tr key={o.label}>
                            <td>{o.label}</td>
                            <td style={{ textAlign: "right" }} className="tnum">{yen(o.price)}円</td>
                            <td>
                              <label className="ad-check">
                                <input type="checkbox" checked={opts[i]} onChange={() => setOpts(opts.map((x, j) => (j === i ? !x : x)))} />
                                <span>{opts[i] ? "対応する" : "対応しない"}</span>
                              </label>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
            <SaveBar label="プレイ項目" dirty={!empty && optsDirty} onReset={() => setOpts(savedOpts)} onSave={() => setSavedOpts(opts)} />
          </>
        )}

        {tab === "basic" && (
          <div className="ad-tabs__body">
            <Dl labelWidth={120} rows={[
              ["源氏名", cast.name],
              ["年齢", `${cast.age}歳`],
              ["サイズ", cast.sizes],
              ["タイプ", cast.profile.type],
              ["店長コメント", cast.comment],
            ]} />
          </div>
        )}

        {tab === "contract" && (
          <div className="ad-tabs__body">
            <p className="ad-lead">バック率は店長のみ変更できます。変更は保存した日の営業から適用されます。</p>
            <Dl labelWidth={120} rows={[
              ["コース", "料金の 50%"],
              ["指名料", "全額"],
              ["オプション", "料金の 50%"],
            ]} />
          </div>
        )}

        {tab === "login" && (
          <div className="ad-tabs__body">
            <Dl labelWidth={120} rows={[
              ["ログインID", `${cast.id}-komaki`],
              ["パスワード", "10文字以上。変更すると本人は再ログインが必要です。"],
              ["権限", "女の子（自分の出勤・予約のみ）。権限を変えると再ログインが必要です。"],
              ["所属", `${shopById(cast.home).name}。未完了の予約がある間は所属を外せません。`],
            ]} />
          </div>
        )}
      </div>
    </Shell>
  );
}

function SaveBar({ label, dirty, onReset, onSave }: { label: string; dirty: boolean; onReset: () => void; onSave: () => void }) {
  return (
    <div className="ad-savebar">
      <span className={dirty ? "ad-savebar__dirty" : "ad-faint"}>{dirty ? `「${label}」に未保存の変更があります` : "変更はありません"}</span>
      <span className="ad-savebar__btns">
        <button type="button" className="ad-btn ad-btn--text" onClick={onReset} disabled={!dirty}>元に戻す</button>
        <button type="button" className="ad-btn ad-btn--act" onClick={onSave}>「{label}」を保存</button>
      </span>
    </div>
  );
}

function Pricing({ castName, castId, prices, setPrices, special, setSpecial, dirty, onReset, onSave }: {
  castName: string; castId: string; prices: string[]; setPrices: (p: string[]) => void; special: string; setSpecial: (s: string) => void;
  dirty: boolean; onReset: () => void; onSave: () => void;
}) {
  const eff = shop.courses.map((c, i) => num(prices[i]) ?? c.price);
  const sp = num(special) ?? 0;
  const p60 = eff[0];

  // Preview: where this girl sits among the shop's girls by 60-minute price (equal prices count as one step).
  const others = castsOf("komaki").filter((c) => c.id !== castId).map((c) => c.price60);
  const all = [...others, p60];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const rank = 1 + others.filter((p) => p > p60).length + (others.some((p) => p === p60) ? 1 : 0);

  return (
    <>
      <div className="ad-tabs__body">
        <p className="ad-lead">空欄にすると店舗の標準料金を使います。変更は保存した時点から新しい予約に適用され、既存の予約の金額は変わりません。</p>
        <div className="ad-tablewrap">
          <table className="ad-table ad-table--price">
            <thead>
              <tr>
                <th>コース</th>
                <th style={{ textAlign: "right" }}>店舗標準</th>
                <th style={{ textAlign: "right" }}>{castName}の料金</th>
                <th style={{ textAlign: "right" }}>差額</th>
              </tr>
            </thead>
            <tbody>
              {shop.courses.map((c, i) => {
                const own = num(prices[i]);
                const diff = own === null ? 0 : own - c.price;
                return (
                  <tr key={c.label}>
                    <td>{c.label}</td>
                    <td style={{ textAlign: "right" }} className="tnum">{yen(c.price)}円</td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        className="ad-input ad-input--num tnum"
                        inputMode="numeric"
                        value={prices[i]}
                        placeholder={yen(c.price)}
                        aria-label={`${c.label} ${castName}の料金`}
                        onChange={(e) => setPrices(prices.map((p, j) => (j === i ? e.target.value : p)))}
                      />
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {diff === 0 ? <span className="ad-dash">—</span> : <Pill tone={diff > 0 ? "warn" : "prog"}>{diff > 0 ? "+" : "−"}{yen(Math.abs(diff))}円</Pill>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="ad-field">
          <label className="ad-field__label" htmlFor="ad-special">特別指名料</label>
          <div className="ad-field__help">本人を指名したときに通常の指名料へ加算</div>
          <input id="ad-special" className="ad-input ad-input--w" inputMode="numeric" value={special} placeholder="0" onChange={(e) => setSpecial(e.target.value)} />
        </div>

        <div className="ad-preview">
          <div className="ad-cardhead">
            <h3 className="ad-h3">お客様に表示される金額</h3>
            <span className="ad-faint">保存前のプレビュー</span>
          </div>
          <Dl labelWidth={104} rows={[
            ["カード・女の子ページ", <span><b className="tnum">60分 {yen(p60)}円〜</b>　指名料別</span>],
            ["ネット指名の例", (
              <span className="tnum">
                60分 {yen(p60)}円 ＋ ネット指名 {yen(NET_NOMINATION)}円{sp > 0 && <> ＋ 特別指名 {yen(sp)}円</>} ＝ <b>{yen(p60 + NET_NOMINATION + sp)}円</b>
              </span>
            )],
            ["同じ店の女の子", <span className="tnum">60分 {yen(lo)}円〜{yen(hi)}円（{all.length}名）。{castName}は高い方から {rank}番目</span>],
          ]} />
        </div>
      </div>
      <SaveBar label="料金・指名料" dirty={dirty} onReset={onReset} onSave={onSave} />
    </>
  );
}
