import { useState, type ReactNode } from "react";
import {
  Home, BookOpenText, PhoneCall, Truck, CalendarRange, Users, JapaneseYen, Contact, TicketPercent, ShieldCheck, BarChart3, Settings, UserCog, Search, Phone, Check, X,
} from "lucide-react";
import { BOOKINGS, NOW, girlById, hm, maskTel, yen, type BStatus, type Booking, type Role } from "../data";

export function roleOf(): Role {
  const qs = window.location.hash.split("?")[1] ?? "";
  return new URLSearchParams(qs).get("role") === "staff" ? "staff" : "manager";
}

const NAV: [string, [string, string, ReactNode, number?][]][] = [
  ["日次運用", [
    ["ホーム", "#/admin", <Home size={16} />],
    ["電話受付", "#/admin/call", <PhoneCall size={16} />],
    ["予約台帳", "#/admin/ledger?open=1101", <BookOpenText size={16} />, 3],
    ["派遣ボード", "#/admin/dispatch?open=1096", <Truck size={16} />, 1],
    ["出勤・班表", "#/admin/shifts", <CalendarRange size={16} />],
  ]],
  ["店舗管理", [
    ["女の子", "#/admin/cast/aoi", <Users size={16} />],
    ["料金", "#/admin/cast/aoi", <JapaneseYen size={16} />],
    ["お客様", "#/admin/customers?sel=c01", <Contact size={16} />],
    ["クーポン", "#/admin", <TicketPercent size={16} />],
    ["掲載審査", "#/admin", <ShieldCheck size={16} />, 1],
    ["日次レポート", "#/admin", <BarChart3 size={16} />],
  ]],
  ["店舗設定", [
    ["店舗設定", "#/admin", <Settings size={16} />],
    ["スタッフ", "#/admin", <UserCog size={16} />],
  ]],
];

export function AdminShell({ title, active, children, dock, sub }: { title: string; active: string; children: ReactNode; dock?: ReactNode; sub?: ReactNode }) {
  const role = roleOf();
  const base = window.location.hash.split("?")[0];
  const qs = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
  const flip = new URLSearchParams(qs); if (role === "manager") flip.set("role", "staff"); else flip.delete("role");
  return (
    <div className={`ad${dock === null ? " no-dock" : ""}`}>
      <aside className="ad-side" aria-label="管理メニュー">
        <div className="ad-shop"><b>小牧店</b><span>テストグループ</span></div>
        <nav>
          {NAV.map(([group, items]) => (
            <div key={group} className="ad-group">
              <p>{group}</p>
              {items.map(([label, href, icon, badge]) => (
                <a key={label} href={href} aria-current={label === active ? "page" : undefined}>
                  {icon}<span>{label}</span>{badge ? <em className="num" aria-label={`${badge}件`}>{badge}</em> : null}
                </a>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <div className="ad-main">
        <header className="ad-top">
          <div>
            <h1>{title}</h1>
            <p>営業日 12/13（日）・<span className="num">{hm(NOW)}</span>{sub}</p>
          </div>
          <label className="ad-search"><Search size={16} aria-hidden /><span className="sr">検索</span><input placeholder="電話番号・名前・予約番号" /></label>
          <a className="ad-role" href={`${base}?${flip.toString()}`} title="試作：権限の切替">{role === "manager" ? "店長" : "店員"}として表示</a>
        </header>
        <div className="ad-content">{children}</div>
      </div>
      {dock !== null && <aside className="ad-dock" aria-label="通話パネル">{dock ?? <CallIdle />}</aside>}
      <a className="ad-callfab" href="#/admin/call"><Phone size={18} aria-hidden />通話パネル</a>
    </div>
  );
}

export const STATUS: Record<BStatus, [string, string]> = {
  phone_wait: ["電話待ち", "warn"],
  confirming: ["確認中", "prog"],
  confirmed: ["確定", "ok"],
  dispatched: ["移動中", "prog"],
  in_service: ["対応中", "prog"],
  done_unpaid: ["未収", "danger"],
  partial: ["一部入金", "warn"],
  closed: ["精算済", "neutral"],
  cancelled: ["キャンセル", "neutral"],
  expired_store: ["期限切れ（店側）", "danger"],
};

export function Badge({ s }: { s: BStatus }) {
  const [label, tone] = STATUS[s];
  return <span className={`bd bd-${tone}`}>{label}</span>;
}

export function Left({ until }: { until: number }) {
  const m = until - NOW;
  return <span className={`left ${m <= 10 ? "is-hot" : ""}`}><span className="num">{m}</span>分</span>;
}

export function CallIdle() {
  return (
    <div className="cp cp-idle">
      <div className="cp-h"><h2>通話パネル</h2><p>電話が鳴ったら番号を入れる</p></div>
      <label className="cp-tel"><span className="sr">着信番号</span><input inputMode="tel" placeholder="着信番号を入力・貼り付け" /></label>
      <a className="abtn abtn-act abtn-block" href="#/admin/call">この番号で受付を始める</a>
      <p className="cp-sub">ネット予約は台帳の行を選ぶとここに開きます。</p>
      <h3 className="cp-h3">最近の着信</h3>
      <ul className="cp-recent">
        <li><span className="num">21:04</span>090-0000-6034<b>S・常連</b></li>
        <li><span className="num">20:51</span>080-0000-4466<b>いとう</b></li>
        <li><span className="num">20:33</span>非通知<b>—</b></li>
      </ul>
    </div>
  );
}

const RESULTS = ["つながった・確認できた", "出ない", "話し中", "番号ちがい", "お客様都合でキャンセル"];
const RECITE = ["女の子と開始時刻", "コース・指名・オプション", "合計金額", "お伺い先（ホテル名・部屋番号）", "お客様のお名前"];

/** The call panel: claim → number → result → recite → confirm, without leaving the ledger. */
export function CallBooking({ b, initial }: { b: Booking; initial: "new" | "claimed" | "recite" }) {
  const role = roleOf();
  const [stage, setStage] = useState(initial);
  const [checked, setChecked] = useState<number[]>(initial === "recite" ? [0, 1, 2] : []);
  const g = girlById(b.girl);
  const total = b.holdUntil ? 20 : 1;
  const left = b.holdUntil ? b.holdUntil - NOW : 0;
  const claimed = stage !== "new";
  // D-2 + R-02 (B): claiming reveals the full number to whoever claimed it, and the reveal is logged.
  const tel = claimed ? b.phone : maskTel(b.phone, role);
  return (
    <div className="cp">
      <div className="cp-h">
        <h2><span className="num">#{b.no}</span> {b.channel}仮予約</h2>
        <Badge s={claimed && b.status === "phone_wait" ? "confirming" : b.status} />
      </div>
      {b.holdUntil && (
        <div className={`cp-clock${left <= 10 ? " is-hot" : ""}`}>
          <span>確認期限 <b className="num">{hm(b.holdUntil)}</b></span>
          <span className="cp-left">残り <b className="num">{left}</b>分</span>
          <span className="cp-bar" style={{ ["--p" as string]: `${Math.max(0, (left / total) * 100)}%` }} aria-hidden />
        </div>
      )}
      <div className="cp-cust">
        <p><b>{b.nick}</b>{b.flag && <span className={`bd ${b.flag === "要注意" ? "bd-danger" : "bd-ok"}`}>{b.flag}</span>} 来店 {b.visits}回</p>
        {b.callback && <p className="cp-cb">折返し希望：{b.callback}</p>}
      </div>
      <dl className="cp-what">
        <dt>女の子</dt><dd>{g.name}</dd>
        <dt>時刻</dt><dd className="num">{hm(b.start)}〜{hm(b.end)}</dd>
        <dt>内容</dt><dd>{b.course}</dd>
        <dt>お伺い先</dt><dd>{b.area}・{b.place}</dd>
        <dt>合計</dt><dd><span className="num">{yen(b.total)}</span>円</dd>
      </dl>

      {!claimed ? (
        <button className="abtn abtn-act abtn-block abtn-l" onClick={() => setStage("claimed")}>担当して電話する</button>
      ) : (
        <>
          <a className="cp-dial" href={`tel:${b.phone}`}><Phone size={18} aria-hidden /><span className="num">{tel}</span><small>タップで発信</small></a>
          <p className="cp-log">番号表示を記録しました（{hm(NOW)}・{role === "manager" ? "店長" : "店員A"}）</p>
          {stage === "claimed" && (
            <div className="cp-results" role="group" aria-label="通話の結果">
              {RESULTS.map((r, i) => (
                <button key={r} className={`abtn ${i === 0 ? "abtn-act" : "abtn-ghost"}`} onClick={() => i === 0 && setStage("recite")}>{r}</button>
              ))}
            </div>
          )}
          {stage === "recite" && (
            <div className="cp-recite">
              <h3 className="cp-h3">復唱して確認（{checked.length}/{RECITE.length}）</h3>
              {RECITE.map((r, i) => (
                <label key={r} className="ck">
                  <input type="checkbox" checked={checked.includes(i)} onChange={() => setChecked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))} />
                  <span>{r}</span>
                </label>
              ))}
              <button className="abtn abtn-act abtn-block abtn-l" disabled={checked.length < RECITE.length}>
                <Check size={16} aria-hidden />予約を確定する
              </button>
              <button className="abtn abtn-ghost abtn-block" onClick={() => setStage("claimed")}><X size={14} aria-hidden />通話結果を選び直す</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export const bookingByNo = (no: number) => BOOKINGS.find((b) => b.no === no);
