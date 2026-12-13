import { useState, type ReactNode } from "react";
import type { Route } from "../router";
import { NOW, yen } from "../data";
import { Shell, Pill, ln, cx, type Tone } from "./ui";

interface Card {
  no: number;
  time: string;
  cast: string;
  city: string;
  place: string;
  meta: string;
  late?: string; // amber strip
  overdue?: { min: number; next: string; price: number };
  actions: ReactNode;
}

function DispatchCard({ r, c }: { r: Route; c: Card }) {
  return (
    <article className={cx("ad-dcard", c.late && "ad-dcard--late", c.overdue && "ad-dcard--over")}>
      <div className="ad-dcard__head">
        <span className="ad-dcard__time tnum">{c.time}</span>
        <span className="ad-dcard__cast">{c.cast}</span>
        <a className="ad-dcard__no" href={ln(r, `/admin/booking/${c.no}`)}>No.{c.no}</a>
      </div>
      <div className="ad-dcard__place"><b>{c.city}</b>・{c.place}</div>
      <div className="ad-dcard__meta tnum">{c.meta}</div>
      {c.late && <Pill tone="warn" block>{c.late}</Pill>}
      {c.overdue ? <Settle over={c.overdue} /> : <div className="ad-dcard__actions">{c.actions}</div>}
    </article>
  );
}

/** D-9: an overdue booking stays on the board with a reminder and an inline settlement form. */
function Settle({ over }: { over: NonNullable<Card["overdue"]> }) {
  const [amount, setAmount] = useState(yen(over.price));
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<null | "paid" | "later">(null);
  const n = Number(amount.replace(/[^\d]/g, ""));
  const differs = n !== over.price;
  return (
    <>
      <div className="ad-dcard__alert">
        <strong>{over.min}分超過</strong>
        <div>{over.next}</div>
      </div>
      <hr className="ad-hr" />
      {done ? (
        <p className="ad-small">{done === "paid" ? `完了と入金 ${yen(n)}円を記録しました（${NOW}）。` : `完了だけ記録しました（${NOW}）。精算待ちに入ります。`}</p>
      ) : (
        <>
          <div className="ad-2col">
            <label className="ad-field">
              <span className="ad-field__label">実際の終了</span>
              <select className="ad-select ad-select--full" defaultValue="now">
                <option value="now">{NOW}（いま）</option>
                <option>19:00</option>
                <option>18:50</option>
              </select>
            </label>
            <label className="ad-field">
              <span className="ad-field__label">お支払い</span>
              <select className="ad-select ad-select--full" defaultValue="cash">
                <option value="cash">現金</option>
                <option>カード</option>
                <option>未収（後日）</option>
              </select>
            </label>
          </div>
          <label className="ad-field">
            <span className="ad-field__label">受け取った金額</span>
            <span className="ad-field__help">予約時 {yen(over.price)}円。違う場合は理由が必要です</span>
            <input className="ad-input tnum" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          {differs && (
            <label className="ad-field">
              <span className="ad-field__label">金額が違う理由</span>
              <input className="ad-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例：延長30分を追加" />
            </label>
          )}
          <div className="ad-dcard__actions">
            <button type="button" className="ad-btn ad-btn--act ad-btn--sm" disabled={differs && !reason.trim()} onClick={() => setDone("paid")}>完了と入金を記録</button>
            <button type="button" className="ad-btn ad-btn--text ad-btn--sm" onClick={() => setDone("later")}>完了だけ記録（精算は後で）</button>
          </div>
        </>
      )}
    </>
  );
}

const act = (label: string) => <button type="button" className="ad-btn ad-btn--act ad-btn--sm">{label}</button>;

const COLUMNS: { label: string; tone: Tone; cards: Card[] }[] = [
  {
    label: "派遣待ち", tone: "neutral", cards: [
      { no: 1036, time: "22:10〜", cast: "あおい", city: "小牧市", place: "ホテル 月見（仮）", meta: "90分・27,000円", actions: act("派遣する") },
      { no: 1045, time: "19:00〜", cast: "ひかり", city: "春日井市", place: "ホテル 白樺（仮）", meta: "60分・17,000円", late: "開始 12分遅れ・未派遣", actions: act("派遣する") },
    ],
  },
  {
    label: "移動中", tone: "prog", cards: [
      {
        no: 1035, time: "19:00〜", cast: "あおい", city: "犬山市", place: "自宅（住所は詳細で表示）", meta: "120分・30,000円・18:32 出発",
        actions: <>{act("到着・対応開始")}<button type="button" className="ad-btn ad-btn--text ad-btn--sm">到着時刻を入力</button></>,
      },
    ],
  },
  {
    label: "対応中", tone: "ok", cards: [
      { no: 1040, time: "17:50〜19:20", cast: "しずく", city: "小牧市", place: "ホテル 青葉（仮）", meta: "60分＋延長30分・26,000円", actions: act("完了して精算") },
      {
        no: 1041, time: "17:30〜18:30", cast: "さくら", city: "小牧市", place: "ホテル 月見（仮）", meta: "60分・17,000円",
        overdue: { min: 42, next: "次の予約：さくら 19:40〜 No.1046。お客様へ遅延のご連絡を。", price: 17000 },
        actions: null,
      },
    ],
  },
];

export function Dispatch({ r }: { r: Route }) {
  return (
    <Shell r={r} active="dispatch" title="派遣ボード" badges={<Pill tone="danger">超過 1</Pill>}>
      <p className="ad-summary">
        本日の派遣 18件：派遣待ち 2・移動中 1・対応中 2・完了 13（完了分は <a href={ln(r, "/admin/ledger")}>台帳の本日終了</a>）
      </p>
      <div className="ad-board">
        {COLUMNS.map((col) => (
          <section key={col.label} className="ad-board__col" aria-label={col.label}>
            <div className="ad-board__head">
              <Pill tone={col.tone}>{col.label}</Pill>
              <span className="ad-board__count">{col.cards.length}件</span>
            </div>
            {col.cards.map((c) => <DispatchCard key={c.no} r={r} c={c} />)}
          </section>
        ))}
      </div>
      <p className="ad-note ad-note--foot">ご自宅の住所は移動中・対応中のあいだだけ予約詳細で表示され、完了後は表示されません。</p>
    </Shell>
  );
}
