import { useState, type ReactNode } from "react";
import { Copy, Phone } from "lucide-react";
import { NOW, freeSlots, ghm, girlById, shopById, yen, GIRLS } from "../data";
import { GuestFrame, Portrait } from "./ui";

type Sec = "course" | "option" | "place" | "contact" | "confirm";
const ORDER: Sec[] = ["course", "option", "place", "contact", "confirm"];

export function Reserve({ q }: { q: URLSearchParams }) {
  const g = girlById(q.get("girl") ?? "aoi");
  const shop = shopById(q.get("shop") ?? g.home);
  const t = Number(q.get("t") ?? NOW + 20);
  const state = q.get("state");
  const all = q.get("view") === "all";

  const [open, setOpen] = useState<Sec>(state === "taken" ? "confirm" : "course");
  const [course, setCourse] = useState(0);
  const [nom, setNom] = useState("free"); // R-01: default フリー — the first total shown is never raised by a nomination
  const [opts, setOpts] = useState<string[]>([]);
  const [area, setArea] = useState(0);
  const [kind, setKind] = useState<"hotel" | "home">("hotel");
  const [cb, setCb] = useState("いつでも");

  const c = shop.courses[course];
  const n = shop.nominations.find((x) => x.key === nom)!;
  const optSum = shop.options.filter((o) => opts.includes(o.key)).reduce((a, o) => a + o.price, 0);
  const special = nom === "free" ? 0 : g.special;
  const fee = shop.areas[area].fee;
  const total = c.price + n.fee + special + optSum + fee + shop.admission;

  if (state === "done") return <Done g={g.name} shopTel={shop.tel} t={t} total={total} />;

  const isOpen = (s: Sec) => all || open === s;
  const done = (s: Sec) => ORDER.indexOf(s) < ORDER.indexOf(open) && !all;
  const next = (s: Sec) => () => setOpen(ORDER[ORDER.indexOf(s) + 1]);

  return (
    <GuestFrame
      shop={shop.id}
      actionBar={
        <div className="totalbar">
          <div className="totalbar-in">
            <div className="totalbar-sum">合計（税込・入会金含む）<b>{yen(total)}円</b></div>
            <button className="btn btn-act" onClick={() => setOpen("confirm")}>{open === "confirm" ? "仮予約する" : "確認へ"}</button>
          </div>
        </div>
      }
    >
      <div className="rv">
        <div className="rv-who">
          <Portrait g={g} size="s" />
          <div>
            <h1>{g.name}・{shop.short}店</h1>
            <p>今日 12/13（日） <b className="num" style={{ fontSize: 18 }}>{ghm(t)}</b> から</p>
          </div>
          <a href={`#/g/girl/${g.id}#reserve`}>変更</a>
        </div>

        {state === "taken" && <Taken gid={g.id} shopId={shop.id} t={t} />}

        <Acc n={1} id="course" title="コースと指名" summary={`${c.min}分・${n.key === "free" ? "指名なし" : n.label}`} open={isOpen("course")} done={done("course")} onOpen={setOpen}>
          <p className="sub-h">コース</p>
          <div className="opts three" role="radiogroup" aria-label="コース">
            {shop.courses.map((x, i) => (
              <button key={x.min} className="opt" role="radio" aria-checked={course === i} onClick={() => setCourse(i)}>
                <span>{x.min}分</span><b>{yen(x.price)}</b>
              </button>
            ))}
          </div>
          <p className="sub-h">指名</p>
          <div className="opts" role="radiogroup" aria-label="指名">
            <button className="opt" role="radio" aria-checked={nom === "free"} onClick={() => setNom("free")}><span>指名しない<small>フリー料金のまま（指名料 0円）</small></span><b>+0</b></button>
            {shop.nominations.filter((x) => x.fee).map((x) => (
              <button key={x.key} className="opt" role="radio" aria-checked={nom === x.key} onClick={() => setNom(x.key)}>
                <span>{x.label}{g.special ? <small>{g.name}の特別指名料 {yen(g.special)}円を含む</small> : null}</span><b>+{yen(x.fee + g.special)}</b>
              </button>
            ))}
          </div>
          {!all && <button className="btn btn-ghost btn-block" style={{ marginTop: 14 }} onClick={next("course")}>次へ：オプション</button>}
        </Acc>

        <Acc n={2} id="option" title="オプション" summary={opts.length ? shop.options.filter((o) => opts.includes(o.key)).map((o) => o.label).join("・") : "なし（任意）"} open={isOpen("option")} done={done("option")} onOpen={setOpen}>
          <div className="opts" role="group" aria-label="オプション">
            {shop.options.map((o) => (
              <button key={o.key} className="opt" aria-pressed={opts.includes(o.key)} onClick={() => setOpts((p) => (p.includes(o.key) ? p.filter((x) => x !== o.key) : [...p, o.key]))}>
                <span>{o.label}</span><b>+{yen(o.price)}</b>
              </button>
            ))}
          </div>
          {!all && <button className="btn btn-ghost btn-block" style={{ marginTop: 14 }} onClick={next("option")}>次へ：お伺い先</button>}
        </Acc>

        <Acc n={3} id="place" title="お伺い先" summary={`${shop.areas[area].name}・${kind === "hotel" ? "ホテル" : "ご自宅"}`} open={isOpen("place")} done={done("place")} onOpen={setOpen}>
          <p className="sub-h">エリア</p>
          <div className="opts two" role="radiogroup" aria-label="エリア">
            {shop.areas.map((a, i) => (
              <button key={a.name} className="opt" role="radio" aria-checked={area === i} onClick={() => setArea(i)}>
                <span>{a.name}<small>交通費</small></span><b>{a.fee ? `+${yen(a.fee)}` : "無料"}</b>
              </button>
            ))}
          </div>
          <p className="sub-h">場所</p>
          <div className="opts two" role="radiogroup" aria-label="場所の種類">
            <button className="opt" role="radio" aria-checked={kind === "hotel"} onClick={() => setKind("hotel")}><span>ホテル</span></button>
            <button className="opt" role="radio" aria-checked={kind === "home"} onClick={() => setKind("home")}><span>ご自宅</span></button>
          </div>
          <label className="field"><span>{kind === "hotel" ? "ホテル名" : "ご住所"}<em>必須</em></span><input placeholder={kind === "hotel" ? "例：ホテル サンプル" : "番地・建物名まで"} autoComplete="off" /></label>
          <p className="hint">部屋番号は、お店からの確認のお電話でお伝えください。</p>
          {!all && <button className="btn btn-ghost btn-block" style={{ marginTop: 14 }} onClick={next("place")}>次へ：ご連絡先</button>}
        </Acc>

        <Acc n={4} id="contact" title="ご連絡先" summary="お電話番号・お呼びする名前" open={isOpen("contact")} done={done("contact")} onOpen={setOpen}>
          <label className="field"><span>お電話番号<em>必須</em></span><input type="tel" inputMode="tel" autoComplete="tel" placeholder="090-0000-0000" /></label>
          <p className="hint">お店から確認のお電話をします。つながると予約が確定します。</p>
          <label className="field"><span>お呼びする名前</span><input placeholder="ニックネームで構いません" /></label>
          <p className="sub-h">お電話してほしい時間</p>
          <div className="opts three" role="radiogroup" aria-label="折り返しの希望">
            {["いつでも", "22:00以降", "23:00以降"].map((x) => (
              <button key={x} className="opt" role="radio" aria-checked={cb === x} onClick={() => setCb(x)}><span>{x}</span></button>
            ))}
          </div>
          <p className="hint">ご希望はお店に伝わります。確認の期限は変わりません。</p>
          <label className="field"><span>ご要望</span><textarea rows={2} /></label>
          <details style={{ marginTop: 12, fontSize: 13 }}><summary>クーポン・ポイントを使う</summary><label className="field"><span>クーポンコード</span><input /></label></details>
          {!all && <button className="btn btn-ghost btn-block" style={{ marginTop: 14 }} onClick={next("contact")}>次へ：内容の確認</button>}
        </Acc>

        <Acc n={5} id="confirm" title="内容の確認" summary="仮予約の前に確認" open={isOpen("confirm")} done={false} onOpen={setOpen}>
          <dl className="confirm-list">
            <dt>女の子</dt><dd>{g.name}（{shop.short}店）</dd>
            <dt>日時</dt><dd>12/13（日） {ghm(t)}〜{ghm(t + c.min)}</dd>
            <dt>コース</dt><dd>{c.min}分・{n.key === "free" ? "指名なし" : n.label}</dd>
            <dt>お伺い先</dt><dd>{shop.areas[area].name}・{kind === "hotel" ? "ホテル" : "ご自宅"}</dd>
          </dl>
          <dl className="breakdown">
            <dt>{c.min}分コース</dt><dd>{yen(c.price)}</dd>
            {n.fee > 0 && <><dt>{n.label}</dt><dd>{yen(n.fee + special)}</dd></>}
            {optSum > 0 && <><dt>オプション</dt><dd>{yen(optSum)}</dd></>}
            <dt>交通費（{shop.areas[area].name}）</dt><dd>{yen(fee)}</dd>
            <dt>入会金（はじめての方）</dt><dd>{yen(shop.admission)}</dd>
            <dt className="total">合計</dt><dd className="total">{yen(total)}円</dd>
          </dl>
          <p className="hint">「仮予約する」のあと、お店から確認のお電話があります。つながった時点で予約が確定します。</p>
          <a className="btn btn-act btn-block" style={{ marginTop: 12 }} href={`#/g/reserve?girl=${g.id}&shop=${shop.id}&t=${t}&state=done`}>この内容で仮予約する</a>
        </Acc>
      </div>
    </GuestFrame>
  );
}

function Acc({ n, id, title, summary, open, done, onOpen, children }: {
  n: number; id: Sec; title: string; summary: string; open: boolean; done: boolean; onOpen: (s: Sec) => void; children: ReactNode;
}) {
  return (
    <section className={`acc${open ? " is-open" : ""}${done ? " is-done" : ""}`} aria-labelledby={`acc-${id}`}>
      <button className="acc-h" id={`acc-${id}`} aria-expanded={open} onClick={() => onOpen(id)}>
        <span className="acc-n" aria-hidden>{done ? "✓" : n}</span>
        <span className="acc-t">{title}<small>{summary}</small></span>
        {!open && <span className="acc-edit">{done ? "変更" : "開く"}</span>}
      </button>
      {open && <div className="acc-b">{children}</div>}
    </section>
  );
}

function Taken({ gid, shopId, t }: { gid: string; shopId: string; t: number }) {
  const g = girlById(gid);
  const near = freeSlots(g, shopId as never).filter((x) => x.t !== t).slice(0, 2);
  const others = GIRLS.filter((x) => x.id !== gid && freeSlots(x, shopId as never).some((s) => Math.abs(s.t - t) <= 30)).slice(0, 2);
  return (
    <section className="taken" role="alert">
      <h2>{ghm(t)} はいま別のご予約で埋まりました</h2>
      <p>コース・オプション・お伺い先はそのまま残しています。時刻か女の子を選び直すだけで確認に戻れます。</p>
      <h3>{g.name}の近い空き</h3>
      {near.map((x) => (
        <div className="alt" key={x.t}><span><b>{ghm(x.t)}</b>〜 {g.name}</span><a className="btn btn-act btn-s" href={`#/g/reserve?girl=${gid}&shop=${shopId}&t=${x.t}&view=all`}>この時刻にする</a></div>
      ))}
      <h3>同じ時刻に空いている女の子</h3>
      {others.map((x) => {
        const s = freeSlots(x, shopId as never).find((v) => Math.abs(v.t - t) <= 30)!;
        return <div className="alt" key={x.id}><span><b>{ghm(s.t)}</b>〜 {x.name}（{x.age}歳）</span><a className="btn btn-ghost btn-s" href={`#/g/reserve?girl=${x.id}&shop=${shopId}&t=${s.t}&view=all`}>この子にする</a></div>;
      })}
    </section>
  );
}

function Done({ g, shopTel, t, total }: { g: string; shopTel: string; t: number; total: number }) {
  const deadline = Math.min(NOW + 20, t - 30);
  return (
    <GuestFrame tab="mine">
      <div className="rv done">
        <h1>仮予約を受け付けました</h1>
        <p className="done-no">予約番号<b>1103</b> <button className="btn btn-ghost btn-s" style={{ marginLeft: 8 }}><Copy size={14} aria-hidden />コピー</button></p>
        <ol className="steps">
          <li className="is-done"><span className="n">1</span><h3>仮予約</h3><p>{g}・12/13 {ghm(t)}〜・合計 {yen(total)}円</p></li>
          <li className="is-now"><span className="n">2</span><h3>お店からの確認のお電話</h3>
            <p><b className="countdown">{ghm(deadline)}</b> までにお電話します（あと <span aria-live="polite">{deadline - NOW}分</span>）。この番号からかかります。</p>
            <a className="calltel" href={`tel:${shopTel}`}><small>発信元の番号</small><b>{shopTel}</b></a>
            <p>出られなかったときは、この番号へ折り返してください。期限を過ぎると仮予約は取り消しになります。</p>
          </li>
          <li><span className="n">3</span><h3>予約確定</h3><p>お電話で内容を確認したら確定です。女の子がお伺いします。</p></li>
        </ol>
        <a className="btn btn-ghost btn-block" href="#/g"><Phone size={16} aria-hidden />予約確認ページを開く</a>
        <div className="soft-join"><b>次回はもっと早く予約できます</b>電話番号で会員登録すると、入力の省略とマイガール登録が使えます（任意・無料）。</div>
      </div>
    </GuestFrame>
  );
}
