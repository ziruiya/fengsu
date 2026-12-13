import { useEffect, useState, type CSSProperties } from "react";
import { castById, courses, ENTRY_FEE, hhmm, nominations, options, shopById, yen, type ShopId } from "../data";
import { Footer, Portrait, ProtoBar } from "../ui";

interface Sel {
  course: number;
  nom: string | null;
  opts: string[];
  area: string;
  place: "hotel" | "home";
  first?: boolean;
}

const KEY = "proto3-slip"; // 只存非个人信息（コース・指名・オプション・エリア）
const load = (): Sel => {
  try {
    return { course: 60, nom: null, opts: [], area: "小牧市", place: "hotel", ...JSON.parse(sessionStorage.getItem(KEY) ?? "{}") };
  } catch {
    return { course: 60, nom: null, opts: [], area: "小牧市", place: "hotel" };
  }
};

export function Reserve({ q }: { q: URLSearchParams }) {
  const shopId = (q.get("shop") ?? "komaki") as ShopId;
  const shop = shopById(shopId);
  const castId = q.get("cast");
  const cast = castId ? castById(castId) : null;
  const t = Number(q.get("t") ?? 1290);
  const step = Number(q.get("step") ?? 1);
  const err = q.get("err");
  const [sel, setSel] = useState<Sel>(load);
  useEffect(() => sessionStorage.setItem(KEY, JSON.stringify(sel)), [sel]);
  const base = `#/reserve?shop=${shopId}${castId ? `&cast=${castId}` : ""}&t=${t}`;
  const go = (n: number) => `${base}&step=${n}`;

  const course = courses.find((c) => c.min === sel.course)!;
  const nom = cast ? nominations.find((n) => n.key === sel.nom) : null;
  const special = cast && nom ? cast.special : 0;
  const area = shop.areas.find((a) => a.name === sel.area) ?? shop.areas[0];
  const opts = options.filter((o) => sel.opts.includes(o.key));
  const lines: [string, number | null][] = [
    [`コース ${course.min}分`, course.price],
    [cast ? (nom ? `指名料（${nom.label.replace(/（.*/, "")}）` : "指名料") : "フリー（指名なし）", cast ? (nom ? nom.fee : null) : 0],
    ...(special ? ([["特別指名料", special]] as [string, number][]) : []),
    ...opts.map((o) => [o.label, o.fee] as [string, number]),
    [`交通費（${area.name}）`, area.fee],
    ...(sel.first ? ([["入会金（初回）", ENTRY_FEE]] as [string, number][]) : []),
  ];
  const total = lines.reduce((s, [, v]) => s + (v ?? 0), 0);
  const steps = ["指名・コース", "派遣先", "お客様", "確認"];
  const set = (p: Partial<Sel>) => setSel((s) => ({ ...s, ...p }));

  const Receipt = () => (
    <aside className="receipt" aria-label="お見積り">
      <h3>お見積り</h3>
      <dl>
        <dt>日時</dt><dd>12/13（土） {hhmm(t)}〜</dd>
        <dt>店舗</dt><dd>{shop.name}</dd>
        <dt>女の子</dt><dd>{cast ? cast.name : "お店にお任せ"}</dd>
        {lines.map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd>{v === null ? <span style={{ color: "var(--shu)" }}>選択してください</span> : v === 0 ? "0円" : `${yen(v)}円`}</dd>
          </div>
        ))}
        <dt className="sum">合計（税込）</dt><dd className="sum">{yen(total)}円</dd>
      </dl>
    </aside>
  );

  if (step === 5) {
    return (
      <div className="g" style={{ "--shop": shop.color } as CSSProperties}>
        <ProtoBar current="完了" items={[{ label: "① 指名・コース", href: go(1) }, { label: "④ 確認", href: go(4) }, { label: "完了", href: go(5) }]} />
        <header className="slip-top"><div className="g-wrap"><p className="issue" style={{ borderTop: 0, margin: 0 }}><b>仮予約を受け付けました</b><span>予約番号 K-1213-034</span></p></div></header>
        <main className="g-wrap form-col">
          <h1 className="form-h">お店からの確認電話を<br />お待ちください</h1>
          <ol className="timeline">
            <li><span className="dot dot--done" aria-hidden>✓</span><div><b>仮予約の受付</b><p>{hhmm(1150)} 受付済み</p></div></li>
            <li>
              <span className="dot dot--now" aria-hidden>2</span>
              <div>
                <b>お店から確認のお電話（{hhmm(1170)} までに）</b>
                <p>下の番号からかけます。出られないと {hhmm(1170)} に仮予約が取り消されます。</p>
                <p className="num" aria-live="polite" style={{ color: "var(--ink)", fontWeight: 600, marginTop: 6 }}>のこり 19 分</p>
                <a className="bigtel num" href={`tel:${shop.phone}`}>{shop.phone}</a>
                <p>{shop.name}（電話帳に登録しておくと安心です）</p>
              </div>
            </li>
            <li><span className="dot" aria-hidden>3</span><div><b>予約確定</b><p>電話で内容を確認したら確定です。女の子が {hhmm(t)} ごろ伺います。</p></div></li>
          </ol>
          <div className="receipt" style={{ marginTop: 8 }}>
            <h3>予約番号</h3>
            <p className="num" style={{ fontSize: 22, margin: "0 0 8px", fontWeight: 600 }}>K-1213-034</p>
            <button className="btn btn--sm">予約番号をコピー</button>
          </div>
          <p className="hint" style={{ marginTop: 28 }}>
            次回から電話番号の入力を省きたい方は <a className="link" href="#/">会員登録（無料）</a> もできます。登録しなくても、これまでどおりご予約いただけます。
          </p>
          <p style={{ marginTop: 20 }}><a className="link" href="#/">今夜の出勤に戻る</a></p>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="g" style={{ "--shop": shop.color } as CSSProperties}>
      <ProtoBar
        current={err ? "送信時に埋まった" : `${"①②③④"[step - 1]} ${steps[step - 1]}`}
        items={[
          ...steps.map((s, i) => ({ label: `${"①②③④"[i]} ${s}`, href: go(i + 1) })),
          { label: "送信時に埋まった", href: `${go(4)}&err=taken` },
          { label: "完了", href: go(5) },
        ]}
      />
      <header className="slip-top">
        <div className="g-wrap">
          <div className="slip-sum">
            {cast ? <Portrait cast={cast} ks={18} label={false} /> : <span />}
            <p>
              <b>{cast ? cast.name : "フリー"}</b>　{shop.name}
              <br />
              <span className="num">12/13（土） {hhmm(t)}〜 {course.min}分</span>
            </p>
            <p className="slip-total">
              <b className="num">{yen(total)}円</b>
              {cast && !nom ? "指名料は選択後に加算" : "ここまでの合計"}
            </p>
          </div>
          <ol className="steps">
            {steps.map((s, i) => (
              <li key={s} aria-current={i + 1 === step ? "step" : undefined} className={i + 1 < step ? "done" : ""}>
                {i + 1}. {s}
              </li>
            ))}
          </ol>
        </div>
      </header>
      <main className="g-wrap slip-layout">
        <div className="form-col">
          {step === 1 && (
            <>
              <h1 className="form-h">指名とコース</h1>
              {cast ? (
                <fieldset className="field">
                  <legend>指名の種類<span className="req">必須</span></legend>
                  <div className="choices">
                    {nominations.map((n) => (
                      <label key={n.key} className="choice">
                        <input type="radio" name="nom" checked={sel.nom === n.key} onChange={() => set({ nom: n.key })} />
                        <span>{n.label}</span>
                        <span className="p">+{yen(n.fee)}円</span>
                      </label>
                    ))}
                  </div>
                  <p className="hint">
                    はじめて{cast.name}さんを呼ぶ方は写真指名です。
                    {cast.special > 0 && ` ${cast.name}さんは特別指名料 +${yen(cast.special)}円がかかります。`}
                    女の子をお店に任せる場合は <a className="link" href={`#/reserve?shop=${shopId}&t=${t}`}>フリーで予約</a>（指名料なし）。
                  </p>
                </fieldset>
              ) : (
                <div className="field">
                  <p style={{ margin: 0, fontWeight: 600 }}>フリー（指名なし）</p>
                  <p className="hint">女の子はお店が選び、確認のお電話でお伝えします。指名料はかかりません。</p>
                </div>
              )}
              <fieldset className="field">
                <legend>コース<span className="req">必須</span></legend>
                <div className="choices choices--2">
                  {courses.map((c) => (
                    <label key={c.min} className="choice">
                      <input type="radio" name="course" checked={sel.course === c.min} onChange={() => set({ course: c.min })} />
                      <span className="num">{c.min}分</span>
                      <span className="p num">{yen(c.price)}円</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="field">
                <p style={{ margin: 0, fontWeight: 600 }}>開始時刻</p>
                <p className="num" style={{ margin: "4px 0 0" }}>12/13（土） {hhmm(t)}〜{hhmm(t + sel.course)}　<a className="link" href={`#/shop/${shopId}?view=time`}>変える</a></p>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <h1 className="form-h">派遣先とオプション</h1>
              <fieldset className="field">
                <legend>派遣先の市区<span className="req">必須</span></legend>
                <div className="choices choices--2">
                  {shop.areas.map((a) => (
                    <label key={a.name} className="choice">
                      <input type="radio" name="area" checked={sel.area === a.name} onChange={() => set({ area: a.name })} />
                      <span>{a.name}</span>
                      <span className="p num">{a.fee ? `+${yen(a.fee)}円` : "無料"}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset className="field">
                <legend>派遣先の種類<span className="req">必須</span></legend>
                <div className="choices choices--2">
                  <label className="choice"><input type="radio" name="place" checked={sel.place === "hotel"} onChange={() => set({ place: "hotel" })} /><span>ホテル</span><span /></label>
                  <label className="choice"><input type="radio" name="place" checked={sel.place === "home"} onChange={() => set({ place: "home" })} /><span>ご自宅</span><span /></label>
                </div>
              </fieldset>
              <div className="field">
                <label htmlFor="pl">{sel.place === "hotel" ? "ホテル名" : "ご住所"}<span className="opt">{sel.place === "hotel" ? "決まっていれば" : "必須・お部屋番号まで"}</span></label>
                <input id="pl" className="input" placeholder={sel.place === "hotel" ? "例：ホテル ルナ小牧" : "例：小牧市○○町 1-2-3 ○○マンション 201"} />
                <p className="hint">{sel.place === "hotel" ? "未定の場合は、確認のお電話でお伝えください。" : "ご住所は担当の女の子が向かう間だけ表示され、終了後は女の子の画面から消えます。"}</p>
              </div>
              <fieldset className="field">
                <legend>オプション<span className="opt">任意</span></legend>
                <div className="choices">
                  {options.map((o) => (
                    <label key={o.key} className="choice">
                      <input type="checkbox" checked={sel.opts.includes(o.key)} onChange={(e) => set({ opts: e.target.checked ? [...sel.opts, o.key] : sel.opts.filter((x) => x !== o.key) })} />
                      <span>{o.label}</span>
                      <span className="p num">+{yen(o.fee)}円</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          {step === 3 && (
            <>
              <h1 className="form-h">お客様のこと</h1>
              <div className="field">
                <label htmlFor="tel">電話番号<span className="req">必須</span></label>
                <input id="tel" className="input num" inputMode="tel" autoComplete="tel" placeholder="09012345678" />
                <p className="hint">この番号にお店から確認のお電話をします。会員登録は不要です。</p>
              </div>
              <div className="field">
                <label htmlFor="nick">お呼びする名前<span className="opt">任意・ニックネームで可</span></label>
                <input id="nick" className="input" placeholder="例：タナカ" />
              </div>
              <fieldset className="field">
                <legend>折返しのお電話がつながりやすい時間<span className="opt">任意</span></legend>
                <div className="choices choices--2">
                  <label className="choice"><input type="radio" name="cb" defaultChecked /><span>いつでも</span><span /></label>
                  <label className="choice"><input type="radio" name="cb" /><span>20:00 以降</span><span /></label>
                </div>
                <p className="hint">ご希望はお店に伝わりますが、仮予約の確認期限は変わりません（{hhmm(1170)} まで）。</p>
              </fieldset>
              <fieldset className="field">
                <legend>はじめてのご利用ですか</legend>
                <div className="choices choices--2">
                  <label className="choice"><input type="radio" name="first" checked={sel.first === true} onChange={() => set({ first: true })} /><span>はじめて</span><span className="p num">+{yen(ENTRY_FEE)}円</span></label>
                  <label className="choice"><input type="radio" name="first" checked={sel.first === false} onChange={() => set({ first: false })} /><span>2 回目以降</span><span /></label>
                </div>
              </fieldset>
              <details className="fold">
                <summary>クーポン・ポイントを使う</summary>
                <p className="hint">はじめての方・90 分以上は 2,000 円引きのクーポンが確認画面で自動で適用されます。お持ちのクーポンコードはここに入力してください。</p>
                <input className="input" placeholder="クーポンコード" style={{ marginTop: 8 }} />
              </details>
              <div className="field">
                <label htmlFor="memo">お店への連絡<span className="opt">任意</span></label>
                <textarea id="memo" className="input" />
              </div>
            </>
          )}
          {step === 4 && (
            <>
              <h1 className="form-h">内容の確認</h1>
              {err === "taken" ? (
                <div className="status status--stop" role="alert">
                  <span>
                    <b>{hhmm(t)} はたった今ほかのご予約で埋まりました。</b>選んだコース・オプション・派遣先はそのままです。時間か女の子を選び直してください。
                    <span className="chips" style={{ marginBottom: 0 }}>
                      {[t - 60, t + 60, t + 90].map((x) => (
                        <a key={x} className="chip num" href={`#/reserve?shop=${shopId}${castId ? `&cast=${castId}` : ""}&t=${x}&step=4`} style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>
                          {cast?.name ?? "フリー"} {hhmm(x)}
                        </a>
                      ))}
                      <a className="chip" href={`#/shop/${shopId}?view=time`} style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>{hhmm(t)} の他の女の子</a>
                    </span>
                  </span>
                </div>
              ) : (
                <p className="hint" style={{ marginTop: 12 }}>この内容で仮予約します。確定はお店からの確認電話のあとです。</p>
              )}
              <div style={{ marginTop: 18 }}><Receipt /></div>
              <dl className="facts" style={{ marginTop: 24 }}>
                <dt>電話番号</dt><dd className="num">090-1234-5678</dd>
                <dt>お名前</dt><dd>タナカ</dd>
                <dt>派遣先</dt><dd>{sel.area}・{sel.place === "hotel" ? "ホテル" : "ご自宅"}</dd>
                <dt>折返し</dt><dd>いつでも</dd>
              </dl>
            </>
          )}
          <div className="nav-steps">
            {step > 1 ? <a className="btn" href={go(step - 1)}>戻る</a> : <a className="btn" href={cast ? `#/girl/${cast.id}` : `#/shop/${shopId}`}>戻る</a>}
            {step < 4 ? (
              <a className={`btn btn--shu`} href={step === 1 && cast && !nom ? "#" : go(step + 1)} aria-disabled={step === 1 && !!cast && !nom}>
                {step === 1 && cast && !nom ? "指名を選んでください" : "次へ"}
              </a>
            ) : (
              <a className="btn btn--shu" href={go(5)}>仮予約を申し込む</a>
            )}
          </div>
        </div>
        {step < 4 && <div className="desk-only"><Receipt /></div>}
      </main>
      <Footer />
    </div>
  );
}
