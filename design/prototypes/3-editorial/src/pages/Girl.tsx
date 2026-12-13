import { useState, type CSSProperties } from "react";
import { castById, courses, hhmm, NOW, options, shopById, yen, type Cast } from "../data";
import { AvailLine, CTA, Footer, Masthead, Portrait, ProtoBar, Section } from "../ui";

function BookCard({ cast }: { cast: Cast }) {
  const [pick, setPick] = useState<{ at: number; shop: string } | null>(null);
  return (
    <div className="book" id="book">
      <h2>空き時間と料金</h2>
      <AvailLine cast={cast} />
      {cast.segments.map((seg) => {
        const s = shopById(seg.shop);
        const slots: { at: number; ok: boolean }[] = [];
        for (let t = seg.from; t + 60 <= seg.to; t += 30) {
          const ok = t >= NOW + 20 && !cast.booked.some(([a, b]) => t < b + 10 && t + 60 > a);
          slots.push({ at: t, ok });
        }
        const past = seg.to <= NOW;
        return (
          <div key={seg.shop} style={{ "--shop": s.color } as CSSProperties}>
            <p className="segtitle">
              <span className="tag tag--shop">{s.name}</span>
              <span className="num">{hhmm(seg.from)}–{hhmm(seg.to)}</span>
              {seg.support && <span>応援</span>}
              {past && <span>受付終了</span>}
            </p>
            {!past && (
              <div className="chips" role="group" aria-label={`${s.name}の開始時刻`}>
                {slots.map((x) => (
                  <button key={x.at} className="chip" disabled={!x.ok} aria-pressed={pick?.at === x.at && pick.shop === seg.shop} onClick={() => setPick({ at: x.at, shop: seg.shop })}>
                    {hhmm(x.at)}
                    {!x.ok && <span className="sr">（予約済み）</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <p className="book-shop num" style={{ marginTop: 4 }}>
        料金は {courses[0].min}分 {yen(courses[0].price)}円から（コース料金）。指名料・交通費は選んだ内容に応じて確認画面で加算されます。
        {cast.special > 0 && <> この子は特別指名料 +{yen(cast.special)}円です。</>}
      </p>
      <a className="btn btn--shu btn--block" href={pick ? `#/reserve?shop=${pick.shop}&cast=${cast.id}&t=${pick.at}` : "#book"} aria-disabled={pick === null}>
        {pick === null ? "開始時刻を選んでください" : `${shopById(pick.shop as never).name} ${hhmm(pick.at)}から予約に進む`}
      </a>
    </div>
  );
}

export function GirlPage({ id, q }: { id: string; q: URLSearchParams }) {
  void q;
  const c = castById(id);
  const home = shopById(c.home);
  const today = c.segments.find((s) => s.to > NOW) ?? c.segments[0];
  const prof: [string, string | undefined][] = [
    ["年齢", `${c.age}歳`],
    ["身長", `${c.t}cm`],
    ["スリーサイズ", c.b ? `B${c.b}(${c.cup})・W${c.w}・H${c.h}` : undefined],
    ["所属", home.name],
  ];
  return (
    <div className="g" style={{ "--shop": home.color } as CSSProperties}>
      <ProtoBar
        current={c.id === "kotone" ? "応援あり（ことね）" : "通常（みお）"}
        items={[{ label: "応援あり（ことね）", href: "#/girl/kotone" }, { label: "通常（みお）", href: "#/girl/mio" }]}
      />
      <Masthead />
      <main className="g-wrap">
        <p style={{ fontSize: 13, color: "var(--muted)", margin: "12px 0 0" }}>
          <a className="link" href="#/" style={{ fontSize: 13 }}>今夜の出勤</a> ／ <a className="link" href={`#/shop/${c.home}`} style={{ fontSize: 13 }}>{home.name}</a> ／ {c.name}
        </p>
        <div className="person">
          <div className="person-photo person-head">
            <div>
              <Portrait cast={c} ks={96} vs={16} />
              <p style={{ fontSize: 12, color: "var(--muted)", margin: "6px 0 0" }}>写真 1/1（仮画像）</p>
            </div>
            <div className="mobile-only">
              <h1 className="person-name">{c.name}<small className="num">{c.age}歳</small></h1>
              <p className="person-catch">{c.catch}</p>
            </div>
          </div>
          <div>
            <div className="desk-only">
              <h1 className="person-name">{c.name}<small className="num">{c.age}歳</small></h1>
              <p className="person-catch">{c.catch}</p>
            </div>
            <dl className="facts">
              <dt>本日</dt>
              <dd className="num">
                {c.segments.map((s, i) => (
                  <span key={i}>{i > 0 && "、"}{shopById(s.shop).name} {hhmm(s.from)}–{hhmm(s.to)}</span>
                ))}
              </dd>
              <dt>料金</dt>
              <dd className="num">{courses[0].min}分 {yen(courses[0].price)}円から{c.special > 0 && `（特別指名料 +${yen(c.special)}円）`}</dd>
            </dl>
            <div style={{ marginTop: 18 }}>
              <BookCard cast={c} />
            </div>
            <p className="hint">
              気になる子は <a className="link" href="#/">マイガールに保存</a> できます（保存には電話番号の確認が必要です）。
            </p>

            {c.comment && (
              <Section title="店長より" id="comment">
                <blockquote className="pull" style={{ "--shop": shopById(today.shop).color } as CSSProperties}>{c.comment}</blockquote>
                <p className="pull-by">{home.name} 店長</p>
              </Section>
            )}
            <Section title="プロフィール" id="prof">
              <dl className="facts" style={{ marginTop: 0 }}>
                {prof.filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd className="num">{v}</dd></div>
                ))}
              </dl>
            </Section>
            <Section title="出勤予定" sub="7日間" id="week">
              <table className="week num">
                <tbody>
                  {["13（土）", "14（日）", "15（月）", "16（火）", "17（水）", "18（木）", "19（金）"].map((d, i) => (
                    <tr key={d} className={i === 0 ? "today" : ""}>
                      <th scope="row">12/{d}</th>
                      <td>
                        {i === 0
                          ? c.segments.map((s) => `${shopById(s.shop).name} ${hhmm(s.from)}–${hhmm(s.to)}`).join("　")
                          : i % 3 === 1
                            ? "お休み"
                            : `${home.name} 18:00–24:00`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
            <Section title="できること" sub="オプション" id="opt">
              <table className="bill">
                <tbody>
                  {options.map((o) => (
                    <tr key={o.key}><td>{o.label}</td><td>+{yen(o.fee)}円</td></tr>
                  ))}
                </tbody>
              </table>
            </Section>
            <Section title="口コミ" id="review">
              <div className="empty">
                <b>口コミはまだありません。</b>
                ご利用後、予約番号と電話番号の下 4 桁で投稿できます。掲載前に店舗が内容を確認します。
              </div>
            </Section>
          </div>
        </div>
      </main>
      <Footer />
      <CTA phone={shopById(today.shop).phone} href="#book" label="この子を予約" />
    </div>
  );
}
