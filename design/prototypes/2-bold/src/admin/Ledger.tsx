import { BOOKINGS, girlById, hm, maskTel, yen, type Booking } from "../data";
import { AdminShell, Badge, CallBooking, CallIdle, Left, bookingByNo, roleOf } from "./ui";

const TABS: [string, string, (b: Booking) => boolean][] = [
  ["before", "確定前", (b) => ["phone_wait", "confirming"].includes(b.status)],
  ["pay", "精算待ち", (b) => ["done_unpaid", "partial"].includes(b.status)],
  ["future", "明日以降", (b) => !!b.date],
  ["history", "本日の終了・取消", (b) => !b.date && ["closed", "cancelled", "expired_store"].includes(b.status)],
];

export function Ledger({ q }: { q: URLSearchParams }) {
  const role = roleOf();
  const tab = q.get("tab") ?? "before";
  const openNo = Number(q.get("open") ?? 0);
  const sel = bookingByNo(openNo);
  const [, , fn] = TABS.find((t) => t[0] === tab) ?? TABS[0];
  const rows = BOOKINGS.filter(fn).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.start - b.start);
  const flowCount = BOOKINGS.filter((b) => !b.date && ["confirmed", "dispatched", "in_service"].includes(b.status)).length;
  const keep = role === "staff" ? "&role=staff" : "";

  return (
    <AdminShell title="予約台帳" active="予約台帳"
      dock={sel ? <CallBooking key={sel.no} b={sel} initial={q.get("stage") === "new" ? "new" : sel.status === "phone_wait" ? "recite" : "claimed"} /> : <CallIdle />}>
      <div className="tabs" role="tablist" aria-label="台帳の表示">
        {TABS.map(([k, label, f]) => (
          <a key={k} role="tab" aria-selected={tab === k} href={`#/admin/ledger?tab=${k}${keep}`}>{label}<em className="num">{BOOKINGS.filter(f).length}</em></a>
        ))}
        <a className="tabs-out" href="#/admin/dispatch?open=1096">確定後の流れは派遣ボードへ（{flowCount}件）</a>
      </div>

      {tab === "before" && (
        <p className="ledger-note">期限の早い順。行を選ぶと右の通話パネルで、担当・発信・復唱・確定まで続けて進められます。</p>
      )}

      <table className="tbl tbl-ledger">
        <thead>
          <tr>
            <th>{tab === "before" ? "期限" : "日時"}</th><th>No.</th><th>状態</th><th>女の子・時刻</th><th>内容・お伺い先</th><th className="r">合計</th><th>お客様</th><th>担当</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.no} className={b.no === openNo ? "is-sel" : undefined}>
              <td data-k="期限">{b.holdUntil ? <><span className="num">{hm(b.holdUntil)}</span> <Left until={b.holdUntil} /></> : <span className="num">{b.date ?? "本日"}</span>}</td>
              <td data-k="No."><a className="num rowlink" href={`#/admin/ledger?tab=${tab}&open=${b.no}${keep}`}>{b.no}</a></td>
              <td data-k="状態"><Badge s={b.status} /> <span className="ch">{b.channel}</span></td>
              <td data-k="女の子"><b>{girlById(b.girl).name}</b> <span className="num">{hm(b.start)}〜{hm(b.end)}</span></td>
              <td data-k="内容">{b.course}<br /><span className="muted small">{b.area}{b.place ? `・${b.place}` : ""}</span></td>
              <td data-k="合計" className="r"><span className="num">{yen(b.total)}</span>{b.paid ? <small className="paid">入金 {yen(b.paid)}</small> : null}</td>
              <td data-k="お客様">{b.nick}{b.flag && <span className={`bd ${b.flag === "要注意" ? "bd-danger" : "bd-ok"}`}>{b.flag}</span>}<br /><span className="num tel">{maskTel(b.phone, role)}</span>{b.callback && <span className="cbtag">折返し {b.callback}</span>}</td>
              <td data-k="担当">{b.claimedBy ?? (b.status === "phone_wait" ? <span className="muted">未担当</span> : "—")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="empty-a">電話待ちはありません。新しいネット予約が入るとここに出ます。</p>}
    </AdminShell>
  );
}
