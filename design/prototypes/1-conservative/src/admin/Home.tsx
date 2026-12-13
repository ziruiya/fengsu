import type { Route } from "../router";
import { WEEK } from "../data";
import { Shell, Pill, Table, Dl, ln, type Tone } from "./ui";

interface Stat { label: string; n: number; sub: string; tone?: "danger" | "warn" }

// Ordered by urgency (いまの状況).
const STATS: Stat[] = [
  { label: "期限3分以内", n: 1, sub: "電話確認待ち No.1291", tone: "danger" },
  { label: "時間超過", n: 1, sub: "さくら 42分超過", tone: "danger" },
  { label: "電話確認待ち", n: 3, sub: "最短 残り3分", tone: "danger" },
  { label: "掲載の承認待ち", n: 2, sub: "写真1・日記1", tone: "warn" },
  { label: "お客様への連絡待ち", n: 1, sub: "No.1035 応援取消", tone: "warn" },
  { label: "未精算", n: 3, sub: "うち一部入金 1", tone: "warn" },
  { label: "本日確定", n: 3, sub: "次 19:00 ひかり" },
  { label: "対応中", n: 2, sub: "派遣中 1" },
];

const UPCOMING: { at: string; no: number; cast: string; content: string; state: [string, Tone]; accent?: Tone }[] = [
  { at: "19:00", no: 1045, cast: "ひかり", content: "60分・春日井市", state: ["派遣遅れ 12分", "warn"], accent: "warn" },
  { at: "19:40", no: 1046, cast: "さくら", content: "60分・小牧市", state: ["前の予約が超過", "danger"] },
  { at: "22:10", no: 1036, cast: "あおい", content: "90分・小牧市", state: ["確定", "ok"] },
];

// 7-day attendance (fictional). 1 = 出勤, 0 = none.
const WEEK_ROWS: [string, number[]][] = [
  ["みお", [1, 0, 1, 1, 1, 0, 1]],
  ["えま", [1, 1, 0, 1, 0, 1, 1]],
  ["つむぎ", [1, 1, 1, 0, 1, 0, 0]],
  ["しずく", [1, 0, 0, 1, 1, 1, 0]],
  ["あおい", [1, 1, 1, 1, 0, 0, 1]],
  ["きらら（応援）", [1, 0, 0, 0, 0, 0, 0]],
  ["りこ", [1, 0, 1, 0, 1, 0, 1]],
  ["かのん", [1, 1, 0, 0, 1, 1, 1]],
];

export function AdminHome({ r }: { r: Route }) {
  return (
    <Shell r={r} active="home" title="ホーム" badges={<><Pill tone="danger" solid>漏れ 1</Pill><Pill tone="danger">超過 1</Pill></>}>
      {/* D-6: the store missed the confirmation deadline → apology + manager callback, no discount */}
      <div className="ad-alert ad-alert--danger">
        <div>
          <strong>店側の確認漏れ 1件（No.1279・期限切れ 18:52）</strong>
          <div>お客様へ店長から折り返しのお電話が必要です。お詫びの文面は「確認漏れのお詫び」テンプレートを使ってください。</div>
        </div>
        <a className="ad-btn ad-btn--ghost" href={ln(r, "/admin/ledger")}>対応する</a>
      </div>
      {/* D-9: overdue dispatch is only a persistent reminder */}
      <div className="ad-alert ad-alert--warn">
        <div>
          <strong>さくら（No.1041）が 42分超過しています</strong>
          <div>次の予約 19:40〜 No.1046（さくら）に影響します。お客様へ遅延のご連絡を。</div>
        </div>
        <a className="ad-btn ad-btn--ghost" href={ln(r, "/admin/dispatch")}>派遣ボード</a>
      </div>

      <div className="ad-h2row">
        <h2 className="ad-h2">いまの状況</h2>
        <span className="ad-h2note">急ぎの順に並んでいます</span>
      </div>
      <div className="ad-stats">
        {STATS.map((s) => (
          <div key={s.label} className={`ad-stat${s.tone ? ` ad-stat--${s.tone}` : ""}`}>
            <div className="ad-stat__label">{s.label}</div>
            <div className="ad-stat__n tnum">{s.n}<small>件</small></div>
            <div className="ad-stat__sub">{s.sub}</div>
          </div>
        ))}
      </div>

      <div className="ad-home2">
        <div>
          <div className="ad-h2row">
            <h2 className="ad-h2">これからの予約（本日）</h2>
            <span className="ad-h2note">3件</span>
            <a className="ad-h2link" href={ln(r, "/admin/ledger")}>台帳を開く</a>
          </div>
          <Table
            cols={[{ label: "開始", width: 80 }, { label: "No.", width: 80 }, { label: "女の子", width: 88 }, { label: "内容" }, { label: "状態" }]}
            rows={UPCOMING.map((u) => ({
              key: u.no,
              accent: u.accent,
              cells: [
                <span className="tnum">{u.at}</span>,
                <a className="ad-no" href={ln(r, `/admin/booking/${u.no}`)}>{u.no}</a>,
                u.cast,
                u.content,
                <Pill tone={u.state[1]}>{u.state[0]}</Pill>,
              ],
            }))}
          />
        </div>
        <div>
          <div className="ad-h2row">
            <h2 className="ad-h2">本日の出勤</h2>
            <span className="ad-h2note">14名・応援 1名</span>
            <a className="ad-h2link" href={ln(r, "/admin/shifts")}>班表</a>
          </div>
          <div className="ad-card ad-card--pad">
            <Dl rows={[
              ["出勤中", "7名（うち接客中 2名）"],
              ["これから出勤", "りこ 21:00・ここな 20:00"],
              ["退勤済み", "ひなた・さくら（超過中）・まりあ"],
            ]} />
          </div>
        </div>
      </div>

      <div className="ad-h2row">
        <h2 className="ad-h2">7日間の出勤</h2>
        <a className="ad-btn ad-btn--ghost ad-h2btn" href={ln(r, "/admin/shifts")}>出勤を編集</a>
      </div>
      <Table
        className="ad-week"
        cols={[{ label: "女の子", width: 148 }, ...WEEK.map((d) => ({ label: d }))]}
        rows={WEEK_ROWS.map(([name, days]) => ({
          key: name,
          cells: [name, ...days.map((on) => (on ? <Pill tone="ok">出勤</Pill> : <span className="ad-dash">—</span>))],
        }))}
      />
    </Shell>
  );
}
