// g3 Girl page: portrait + key facts, her own free slots, comment, profile, 7-day shifts, price, reviews.
import { useState } from "react";
import { Heart } from "lucide-react";
import { href, type Route } from "../router";
import { castById, CASTS, NOW, SHOP, WEEK, yen, type Cast, type Slot } from "../data";
import {
  BottomBar, Crumbs, EmptyReviews, GuestShell, H2, Portrait, PriceTable, Silhouette, splitDay, stateLine, toHHMM, toMin, weekOf, Wrap,
} from "./ui";
import { SlotCell } from "./Schedule";

// Her own bookable slots today. 20:00 / 21:30 are already booked in the demo.
const TAKEN = new Set(["20:00", "21:30"]);
function slotsOf(c: Cast, shift: string | null): Slot[] {
  if (!shift || c.state.kind === "closed") return [];
  const [, end] = shift.split("〜");
  const s = c.state;
  const from = s.kind === "busy" ? toMin(s.freeAt) : s.kind === "now" || s.kind === "next" ? toMin(s.at) : 0;
  // Start on the half hour at/after max(NOW, first free), with 10-min grace (19:40 → 19:30).
  let t = Math.ceil((Math.max(from - 10, toMin(NOW)) ) / 30) * 30;
  const last = toMin(end) - 60;
  const out: Slot[] = [];
  for (; t <= last; t += 30) {
    const hm = toHHMM(t);
    out.push(t === last ? { t: hm, n: 1, mark: "TEL" } : { t: hm, n: TAKEN.has(hm) ? 0 : 1, mark: TAKEN.has(hm) ? "待" : "◯" });
  }
  return out;
}

function nextFree(c: Cast) {
  const s = c.state;
  if (s.kind === "now" || s.kind === "next") return { text: `本日 ${s.at}〜`, hot: true };
  if (s.kind === "busy") return { text: `本日 ${s.freeAt}〜`, hot: true };
  return { text: "本日受付終了", hot: false };
}

export function GirlPage({ r: _r, id }: { r: Route; id: string }) {
  const cast = castById(id);
  const week = weekOf(cast);
  const today = week[0];
  const slots = slotsOf(cast, today);
  const firstOpen = slots.findIndex((s) => s.mark === "◯");
  const [day, setDay] = useState(0);
  const [sel, setSel] = useState(firstOpen);
  const selSlot = day === 0 && sel >= 0 ? slots[sel] : undefined;
  const reserveTo = `/reserve?cast=${cast.id}&time=${selSlot && selSlot.mark !== "TEL" ? selSlot.t : slots[firstOpen]?.t ?? "19:30"}&step=1`;
  const nf = nextFree(cast);
  // Extra placeholder shots for the gallery (other tones only; no real photos).
  const gallery = cast.photo ? CASTS.filter((c) => c.photo && c.id !== cast.id).slice(0, 3) : [];
  const pickedDay = week[day];
  const st = stateLine(cast);

  return (
    <GuestShell active="casts" bar={<BottomBar cta={{ label: "この子を予約", to: reserveTo }} />}>
      <Wrap className="g-girl">
        <Crumbs items={[["トップ", "/"], ["女の子一覧", "/?sec=casts"], [cast.name]]} />

        <div className="g-girl__top">
          <div className="g-girl__photo">
            <Portrait cast={cast} className="g-girl__pic" />
            {gallery.length > 0 && (
              <div className="g-girl__thumbs">
                {gallery.map((g, i) => (
                  <span key={g.id} className="g-girl__thumb"><Silhouette tone={g.tone} long={i === 1} /></span>
                ))}
              </div>
            )}
          </div>
          <div className="g-girl__facts">
            <p className="g-girl__tags">
              {cast.isNew && <span className="g-badge">新人</span>}
              <span className={`g-pill g-pill--${st.tone}`}>{st.text}</span>
            </p>
            <h1 className="g-girl__name">{cast.name} <small>{cast.age}歳</small></h1>
            <p className="g-girl__size">{cast.sizes}</p>
            <dl className="g-girl__kv">
              <div><dt>次の空き</dt><dd className={nf.hot ? "is-hot" : ""}>{nf.text}</dd></div>
              <div><dt>基本料金</dt><dd>60分 {yen(cast.price60)}円〜</dd></div>
              <div><dt>本日の出勤</dt><dd>{today ?? "お休み"}</dd></div>
            </dl>
            <p className="g-girl__note">指名料（{yen(SHOP.nominations[0].price)}円〜）と交通費は別途。</p>
            <button type="button" className="g-girl__fav"><Heart size={15} strokeWidth={1.8} />マイガールに追加 <small>（会員・無料）</small></button>
          </div>
        </div>

        <div className="g-girl__cols">
          <div className="g-girl__main">
            <section className="g-sec g-sec--tight">
              <H2>空き時間・ネット予約</H2>
              <div className="g-days" role="tablist" aria-label="日付">
                {WEEK.map((d, i) => {
                  const [md, wd] = splitDay(d);
                  const off = !week[i];
                  return (
                    <button key={d} type="button" role="tab" aria-selected={day === i} disabled={off} className={`g-day${day === i ? " is-on" : ""}${off ? " is-off" : ""}`} onClick={() => setDay(i)}>
                      <b>{md}</b><small>{i === 0 ? "今日" : off ? "休み" : `(${wd})`}</small>
                    </button>
                  );
                })}
              </div>
              {pickedDay && (
                <p className="g-girl__where">{WEEK[day]} の出勤 <b>{pickedDay}</b></p>
              )}
              {day === 0 ? (
                slots.length ? (
                  <>
                    <div className="g-slots g-slots--girl">
                      {slots.map((s, i) => (
                        <SlotCell key={s.t} slot={s} past={s.mark === "待"} selected={sel === i} onPick={() => setSel(i)} />
                      ))}
                    </div>
                    {selSlot?.mark === "TEL" ? (
                      <a className="g-btn g-btn--act g-btn--wide" href={`tel:${SHOP.tel}`}>{selSlot.t}〜 はお電話で確認</a>
                    ) : (
                      <a className="g-btn g-btn--act g-btn--wide" href={href(reserveTo)}>{selSlot?.t ?? slots[firstOpen]?.t}〜 で予約に進む</a>
                    )}
                  </>
                ) : (
                  <p className="g-hint">本日のネット予約は受付を終了しました。お電話でお問い合わせください。</p>
                )
              ) : (
                <p className="g-hint">この日の空き時間は前日 {SHOP.opensTomorrow} から表示します。お電話でもご予約いただけます。</p>
              )}
            </section>

            {cast.pick && (
              <section className="g-sec g-sec--tight">
                <H2>店長コメント</H2>
                <p>{cast.comment}</p>
              </section>
            )}

            <section className="g-sec g-sec--tight">
              <H2>プロフィール</H2>
              <dl className="g-info g-info--narrow">
                <div><dt>年齢</dt><dd>{cast.age}歳</dd></div>
                <div><dt>サイズ</dt><dd>{cast.sizes}</dd></div>
                <div><dt>タイプ</dt><dd>{[cast.isNew && "新人", cast.profile.type].filter(Boolean).join("・")}</dd></div>
                <div><dt>趣味</dt><dd>{cast.profile.hobby}</dd></div>
              </dl>
              <p className="g-faint g-small">未登録の項目は表示していません。</p>
            </section>
          </div>

          <aside className="g-girl__side">
            <section className="g-sec g-sec--tight">
              <H2>出勤予定</H2>
              <table className="g-week">
                <tbody>
                  {WEEK.map((d, i) => {
                    const sh = week[i];
                    return (
                      <tr key={d} className={`${i === 0 ? "is-today" : ""}${sh ? "" : " is-off"}`}>
                        <th scope="row">{d}</th>
                        <td>{sh ?? "お休み"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
            <section className="g-sec g-sec--tight">
              <H2>料金</H2>
              <PriceTable compact />
            </section>
          </aside>
        </div>

        <section className="g-sec">
          <H2>口コミ</H2>
          <EmptyReviews title={`${cast.name}さんの口コミはまだありません`} body="ご利用後に、予約番号と電話番号の下4桁で投稿できます。" />
        </section>
      </Wrap>
    </GuestShell>
  );
}
