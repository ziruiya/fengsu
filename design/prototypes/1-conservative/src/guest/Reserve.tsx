// g5 Reserve: screens 2/6..6/6 (step=1..5). Step 1/6 is the time pick on the schedule page.
// Defaults are fixed product decisions: 60分, 指名なし（フリー）even when arriving from a girl page,
// so the running total is never raised by a default nomination. 交通費 joins the total from step 4,
// 入会金 (first visit) on the confirm screen, the coupon (90分以上) on the confirm screen too.
import { useState, type ReactNode } from "react";
import { href, go, withQuery, type Route } from "../router";
import { castById, shopById, TODAY, yen, type Cast } from "../data";
import { Crumbs, GuestShell, Portrait, Silhouette, Wrap } from "./ui";

const TITLES = ["コース・指名", "オプション", "派遣先", "お客様情報", "確認"];
const NEXT = ["次へ（オプション）", "次へ（派遣先）", "次へ（お客様情報）", "次へ（確認）", "この内容で仮予約する"];
const NOM_SUB = ["写真を見て選ぶ方", "ネット予約で指名", "2回目以降の方"];

export interface Draft {
  course: number;
  nom: number; // -1 = 指名なし（フリー）
  opts: number[];
  area: number;
  place: "hotel" | "home";
  hotel: string;
  tel: string;
  name: string;
  callback: "any" | "21";
  first: boolean;
  memo: string;
}

const initial: Draft = { course: 0, nom: -1, opts: [], area: 0, place: "hotel", hotel: "", tel: "", name: "", callback: "any", first: true, memo: "" };

/** Lines of the running total for a given screen. */
export function lines(d: Draft, shopId: string, step: number, cast?: Cast) {
  const shop = shopById(shopId);
  const course = shop.courses[d.course];
  const nom = d.nom >= 0 ? shop.nominations[d.nom] : null;
  const opts = shop.options.filter((o) => !o.label.startsWith("入会金"));
  const out: { label: string; price: number }[] = [
    { label: course.label, price: course.price },
    { label: nom ? (cast ? `${nom.label}（${cast.name}）` : nom.label) : "指名なし（フリー）", price: nom ? nom.price : 0 },
    ...d.opts.map((i) => ({ label: opts[i].label, price: opts[i].price })),
  ];
  if (step >= 4) out.push({ label: `交通費（${shop.areas[d.area].label}）`, price: shop.areas[d.area].price });
  if (step >= 5 && d.first) out.push({ label: "入会金（初回）", price: shop.admission });
  if (step >= 5 && parseInt(course.label) >= 90) out.push({ label: `クーポン（${shop.coupon.title}）`, price: -shop.coupon.amount });
  return out;
}
export const totalOf = (ls: { price: number }[]) => ls.reduce((a, b) => a + b.price, 0);

function Radio({ on, name, onChange, children, price, type = "radio" }: { on: boolean; name: string; onChange: () => void; children: ReactNode; price?: string; type?: "radio" | "checkbox" }) {
  return (
    <label className={`g-opt${on ? " is-on" : ""}`}>
      <input className="sr" type={type} name={name} checked={on} onChange={onChange} />
      <span className={`g-opt__mark g-opt__mark--${type}`} aria-hidden="true" />
      <span className="g-opt__body">{children}</span>
      {price && <span className="g-opt__price">{price}</span>}
    </label>
  );
}

function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return <p className="g-flabel"><b>{children}</b>{hint && <small>{hint}</small>}</p>;
}

export function Reserve({ r }: { r: Route }) {
  const shop = shopById(r.q.get("shop"));
  const castId = r.q.get("cast");
  const cast = castId ? castById(castId) : undefined;
  const time = r.q.get("time") ?? "19:30";
  const step = Math.min(Math.max(Number(r.q.get("step")) || 1, 1), 5);
  const [d, setD] = useState<Draft>(initial);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));

  const ls = lines(d, shop.id, step, cast);
  const total = totalOf(ls);
  const nom = d.nom >= 0 ? shop.nominations[d.nom] : null;
  const opts = shop.options.filter((o) => !o.label.startsWith("入会金"));

  const toStep = (n: number) => withQuery(r, "step", String(n)).slice(1);
  const done = () => {
    const q = new URLSearchParams({ shop: shop.id, time, course: String(d.course), nom: String(d.nom), area: String(d.area), place: d.place, total: String(total) });
    if (cast) q.set("cast", cast.id);
    go(`/reserve/complete?${q}`);
  };

  const who = nom && cast ? <><b>{cast.name}</b><small>（{nom.label}）</small></> : <><b>フリー</b>{cast && <small>（ご希望 {cast.name}）</small>}</>;

  return (
    <GuestShell>
      <Wrap className="g-rsv">
        <Crumbs items={[[shop.name, `/shop/${shop.id}`], ["ネット予約"]]} />

        <div className="g-prog" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => <span key={i} className={i <= step ? "is-on" : ""} />)}
        </div>
        <div className="g-prog__row">
          <h1 className="g-prog__t"><span className="tnum">{step + 1}/6</span>{TITLES[step - 1]}</h1>
          <span className="g-prog__left">あと {5 - step} 画面</span>
        </div>

        <div className="g-rsum">
          {cast ? <Portrait cast={cast} className="g-rsum__pic" /> : <span className="g-rsum__pic g-portrait"><Silhouette tone={["#e3dbd2", "#5c4a3e", "#c4b3a2"]} long={false} /></span>}
          <div className="g-rsum__who">
            <p>{who}</p>
            <p>本日 {TODAY} {time}〜・{shop.name}</p>
          </div>
          <div className="g-rsum__tot"><b className="tnum">{yen(total)}円</b><small>現在の合計</small></div>
        </div>

        {step === 1 && (
          <>
            <Label>コース</Label>
            <div className="g-opts">
              {shop.courses.map((c, i) => (
                <Radio key={c.label} name="course" on={d.course === i} onChange={() => set({ course: i })} price={`${yen(c.price)}円`}>{c.label}</Radio>
              ))}
            </div>
            <Label hint="指名すると指名料がかかります">指名</Label>
            <div className="g-opts">
              <Radio name="nom" on={d.nom === -1} onChange={() => set({ nom: -1 })} price="0円">
                指名なし（フリー）<small>お店が女の子を決めます。ご希望の女の子にならない場合があります</small>
              </Radio>
              {shop.nominations.map((n, i) => (
                <Radio key={n.label} name="nom" on={d.nom === i} onChange={() => set({ nom: i })} price={`+${yen(n.price)}円`}>
                  {cast ? `${cast.name}さんを${n.label}` : n.label}<small>{NOM_SUB[i]}</small>
                </Radio>
              ))}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <Label hint="なしでも進めます">オプション</Label>
            <div className="g-opts">
              {opts.map((o, i) => {
                const on = d.opts.includes(i);
                return (
                  <Radio key={o.label} type="checkbox" name="opt" on={on} onChange={() => set({ opts: on ? d.opts.filter((x) => x !== i) : [...d.opts, i].sort() })} price={`+${yen(o.price)}円`}>{o.label}</Radio>
                );
              })}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <Label>派遣エリア</Label>
            <div className="g-opts">
              {shop.areas.map((a, i) => (
                <Radio key={a.label} name="area" on={d.area === i} onChange={() => set({ area: i })} price={a.price === 0 ? "交通費無料" : `+${yen(a.price)}円`}>{a.label}</Radio>
              ))}
            </div>
            <Label>派遣先</Label>
            <div className="g-opts g-opts--2">
              <Radio name="place" on={d.place === "hotel"} onChange={() => set({ place: "hotel" })}>ホテル</Radio>
              <Radio name="place" on={d.place === "home"} onChange={() => set({ place: "home" })}>ご自宅</Radio>
            </div>
            {d.place === "hotel" ? (
              <>
                <Label hint="未定なら空欄で、お電話の際にお伝えください">ホテル名</Label>
                <input className="g-input" value={d.hotel} onChange={(e) => set({ hotel: e.target.value })} placeholder="例：ホテル 月見（仮）" />
              </>
            ) : (
              <>
                <Label hint="町名まで。詳しくはお電話で伺います">ご住所</Label>
                <input className="g-input" value={d.hotel} onChange={(e) => set({ hotel: e.target.value })} placeholder="例：小牧市○○町" />
              </>
            )}
          </>
        )}

        {step === 4 && (
          <>
            <Label hint="必須・確認のお電話をこの番号にかけます">電話番号</Label>
            <input className="g-input" type="tel" inputMode="tel" autoComplete="tel" value={d.tel} onChange={(e) => set({ tel: e.target.value })} placeholder="000-0000-0000" />
            <Label hint="任意">お名前（ニックネーム可）</Label>
            <input className="g-input" value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="例：たなか" />
            <Label hint="任意">確認のお電話のご希望</Label>
            <div className="g-opts g-opts--2">
              <Radio name="cb" on={d.callback === "any"} onChange={() => set({ callback: "any" })}>いつでも</Radio>
              <Radio name="cb" on={d.callback === "21"} onChange={() => set({ callback: "21" })}>21時以降</Radio>
            </div>
            <p className="g-fnote">ご希望はスタッフに伝わります。確認期限（19:20）は変わりません。</p>
            <Label>ご利用は初めてですか</Label>
            <div className="g-opts g-opts--2">
              <Radio name="first" on={d.first} onChange={() => set({ first: true })}>初めて<small>入会金 {yen(shop.admission)}円</small></Radio>
              <Radio name="first" on={!d.first} onChange={() => set({ first: false })}>2回目以降</Radio>
            </div>
            <details className="g-coupon-d" open>
              <summary>クーポン・ポイントを使う</summary>
              <p>{shop.coupon.cond.startsWith("90分以上") ? `90分以上のコースで「${shop.coupon.title}」が自動で適用されます。` : `「${shop.coupon.title}」：${shop.coupon.cond}`}</p>
            </details>
            <Label hint="任意">お店への連絡</Label>
            <textarea className="g-input g-input--area" rows={4} value={d.memo} onChange={(e) => set({ memo: e.target.value })} />
          </>
        )}

        {step === 5 && <p className="g-rsv__lead">この内容で仮予約します。お店から確認のお電話が入った時点で予約確定です。</p>}

        <div className="g-total">
          {ls.map((l) => (
            <div key={l.label} className="g-total__row"><span>{l.label}</span><span className="tnum">{l.price < 0 ? `-${yen(-l.price)}` : yen(l.price)}円</span></div>
          ))}
          <div className="g-total__sum"><span>合計（税込）</span><span className="tnum">{yen(total)}円</span></div>
          {step <= 3 && <p className="g-total__note">交通費・入会金は次の画面以降で加算されます。</p>}
        </div>

        <div className="g-rsv__acts">
          {step === 1 ? (
            <a className="g-btn g-btn--line g-btn--lg" href={href(cast ? `/girl/${cast.id}` : `/shop/${shop.id}/schedule`)}>日時を変える</a>
          ) : (
            <a className="g-btn g-btn--line g-btn--lg" href={href(toStep(step - 1))}>戻る</a>
          )}
          {step < 5 ? (
            <a className="g-btn g-btn--act g-btn--lg" href={href(toStep(step + 1))}>{NEXT[step - 1]}</a>
          ) : (
            <button type="button" className="g-btn g-btn--act g-btn--lg" onClick={done}>{NEXT[4]}</button>
          )}
        </div>
      </Wrap>
    </GuestShell>
  );
}
