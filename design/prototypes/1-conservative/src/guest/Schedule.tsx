// g3 Schedule (step 1/6): pick a day and a 30-min slot; the girls free at that slot open
// in a panel directly under the slot's row.
import { Fragment, useState } from "react";
import { CalendarDays, Phone } from "lucide-react";
import { href, type Route } from "../router";
import { castsOf, NOW, shopById, SLOTS, WEEK, yen, type Cast, type Slot } from "../data";
import { BottomBar, Crumbs, GuestShell, H2, Portrait, ShopHero, ShopNav, splitDay, toMin, Wrap } from "./ui";

const COLS_D = 6; // desktop slots per row
const COLS_M = 3; // mobile slots per row

/** First minute a cast can take a new booking today (null = not today). */
function freeFrom(c: Cast): number | null {
  const s = c.state;
  if (s.kind === "now") return toMin(s.at);
  if (s.kind === "busy") return toMin(s.freeAt);
  if (s.kind === "next") return toMin(s.at);
  return null;
}

/** Girls free at slot t (10-minute grace so a 19:40 girl counts for 19:30), capped at the slot's count. */
export function freeAt(shop: Cast["shop"], slot: Slot): Cast[] {
  const t = toMin(slot.t);
  return castsOf(shop)
    .filter((c) => { const f = freeFrom(c); return f !== null && f <= t + 10; })
    .slice(0, slot.n);
}

export function SlotCell({ slot, past, selected, onPick }: { slot: Slot; past: boolean; selected: boolean; onPick: () => void }) {
  if (past) return <span className="g-slot g-slot--past">{slot.t}</span>;
  const kind = slot.mark === "◯" ? "ok" : slot.mark === "△" ? "few" : slot.mark === "TEL" ? "tel" : "wait";
  return (
    <button type="button" className={`g-slot g-slot--${kind}${selected ? " is-sel" : ""}`} aria-pressed={selected} onClick={onPick}>
      <span className="g-slot__t">{slot.t}</span>
      <span className="g-slot__m">
        {kind === "ok" && <>〇 {slot.n}名</>}
        {kind === "few" && <>△ {slot.n}名</>}
        {kind === "tel" && <Phone size={14} strokeWidth={2} aria-label="電話で確認" />}
        {kind === "wait" && "待"}
      </span>
    </button>
  );
}

export function Legend() {
  return (
    <ul className="g-legend">
      <li><i className="g-legend__sw g-legend__sw--ok" />空きあり</li>
      <li><i className="g-legend__sw g-legend__sw--few" />残りわずか</li>
      <li><i className="g-legend__sw g-legend__sw--tel" />TEL＝お電話で確認</li>
      <li><i className="g-legend__sw g-legend__sw--wait" />待＝キャンセル待ち</li>
    </ul>
  );
}

function Panel({ shopId, slot, tel, id }: { shopId: Cast["shop"]; slot: Slot; tel: string; id?: string }) {
  const shop = shopById(shopId);
  const base = `/reserve?shop=${shop.id}&time=${slot.t}&step=1`;
  if (slot.mark === "TEL" || slot.mark === "待") {
    return (
      <div className="g-spanel" id={id}>
        <p className="g-spanel__h">{slot.t}〜 は{slot.mark === "TEL" ? "お電話で空きを確認します" : "キャンセル待ちです"}</p>
        <p className="g-spanel__note">{slot.mark === "TEL" ? "ネット予約はできません。お電話いただければすぐにお調べします。" : "キャンセルが出た場合にご案内します。お電話でお申し付けください。"}</p>
        <a className="g-btn g-btn--line" href={`tel:${tel}`}><Phone size={16} />{tel} に電話する</a>
      </div>
    );
  }
  const girls = freeAt(shop.id, slot);
  const min = shop.courses[0];
  return (
    <div className="g-spanel" id={id}>
      <p className="g-spanel__h">{slot.t}〜 に空いている女の子 {girls.length}名</p>
      <div className="g-spanel__free">
        <div>
          <b>フリー（女の子はお店におまかせ）</b>
          <small>60分 {yen(min.price)}円〜・指名料なし</small>
        </div>
        <a className="g-btn g-btn--line g-btn--sm" href={href(base)}>選ぶ</a>
      </div>
      {girls.map((c) => (
        <div key={c.id} className="g-spanel__row">
          <Portrait cast={c} className="g-spanel__pic" />
          <div className="g-spanel__who">
            <span><b className="min">{c.name}</b> <small>{c.age}歳{c.support ? "・応援" : ""}</small></span>
            <small>60分 {yen(c.price60)}円〜・指名料別</small>
          </div>
          <a className="g-btn g-btn--act g-btn--sm" href={href(`/reserve?shop=${shop.id}&cast=${c.id}&time=${slot.t}&step=1`)}>予約</a>
        </div>
      ))}
    </div>
  );
}

export function Schedule({ r, id }: { r: Route; id: string }) {
  const shop = shopById(id);
  const [day, setDay] = useState(() => Math.min(Math.max(Number(r.q.get("day")) || 0, 0), WEEK.length - 1));
  const firstOpen = SLOTS.findIndex((s) => toMin(s.t) >= toMin(NOW) && s.mark === "◯");
  const [sel, setSel] = useState(firstOpen);
  const isPast = (s: Slot) => day === 0 && toMin(s.t) < toMin(NOW);
  const slot = SLOTS[sel];

  // Insert the panel after the row holding the selected slot (separately for desktop and mobile columns).
  const endD = sel >= 0 ? Math.min(Math.ceil((sel + 1) / COLS_D) * COLS_D, SLOTS.length) - 1 : -1;
  const endM = sel >= 0 ? Math.min(Math.ceil((sel + 1) / COLS_M) * COLS_M, SLOTS.length) - 1 : -1;

  const scrollToPanel = () => {
    const el = Array.from(document.querySelectorAll<HTMLElement>(".g-spanel")).find((p) => p.offsetParent !== null);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <GuestShell bar={<BottomBar tel={shop.tel} cta={{ label: "この時間で女の子を選ぶ", onClick: scrollToPanel }} />}>
      <ShopHero shop={shop} />
      <ShopNav shop={shop} active="schedule" />
      <Wrap className="g-sched">
        <Crumbs items={[["店舗一覧", "/"], [shop.name, `/shop/${shop.id}`], ["出勤・空き時間"]]} />
        <h2 className="g-h2 g-sched__h">空き時間から予約</h2>

        <div className="g-days" role="tablist" aria-label="日付">
          {WEEK.map((d, i) => {
            const [md, wd] = splitDay(d);
            return (
              <button key={d} type="button" role="tab" aria-selected={day === i} className={`g-day${day === i ? " is-on" : ""}`} onClick={() => { setDay(i); setSel(i === 0 ? firstOpen : 0); }}>
                <b>{md}</b><small>{i === 0 ? "今日" : `(${wd})`}</small>
              </button>
            );
          })}
          <button type="button" className="g-day g-day--more"><CalendarDays size={16} strokeWidth={1.8} /><small>先の日付</small></button>
        </div>

        <Legend />
        <p className="g-hint">時間を押すと、その時間に空いている女の子がこの下に出ます。</p>

        <div className="g-slots">
          {SLOTS.map((s, i) => {
            // Days other than today: the demo shows every slot as open.
            const shown: Slot = day === 0 ? s : { ...s, mark: "◯", n: Math.max(s.n, 3) };
            return (
              <Fragment key={s.t}>
                <SlotCell slot={shown} past={isPast(s)} selected={sel === i} onPick={() => setSel(i)} />
                {slot && i === endD && <div className="g-slots__panel g-slots__panel--d"><Panel shopId={shop.id} slot={day === 0 ? slot : { ...slot, mark: "◯", n: Math.max(slot.n, 3) }} tel={shop.tel} /></div>}
                {slot && i === endM && <div className="g-slots__panel g-slots__panel--m"><Panel shopId={shop.id} slot={day === 0 ? slot : { ...slot, mark: "◯", n: Math.max(slot.n, 3) }} tel={shop.tel} /></div>}
              </Fragment>
            );
          })}
        </div>

        <section className="g-sec">
          <H2>コース料金</H2>
          <p className="g-courseline">
            {shop.courses.map((c) => `${c.label.replace("コース", "")} ${yen(c.price)}円`).join("／")}
            （指名料・交通費は別。<a href={href(`/shop/${shop.id}`)}>料金表</a>）
          </p>
        </section>
      </Wrap>
    </GuestShell>
  );
}
