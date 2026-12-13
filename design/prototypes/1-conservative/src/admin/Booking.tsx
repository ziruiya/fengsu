import { useState } from "react";
import { Phone } from "lucide-react";
import type { Route } from "../router";
import { BOOKINGS, NOW, maskTel, yen, type Booking } from "../data";
import { Shell, Pill, Dl, ln, roleOf, cx, type Tone } from "./ui";

// Extra fictional booking details that data.ts does not carry.
const DETAIL: Record<number, { dest: string; deadline?: string; visits?: string; contact?: string; claimedBy?: string }> = {
  1291: { dest: "小牧市・ホテル 月見（仮）", deadline: "19:15", visits: "初回", contact: "21時以降希望", claimedBy: "山田（仮）" },
  1292: { dest: "春日井市・ホテル 白樺（仮）", deadline: "19:26", visits: "3回目", contact: "いつでも" },
  1293: { dest: "小牧市・ホテル 月見（仮）", deadline: "19:30", visits: "初回", contact: "いつでも" },
  1288: { dest: "小牧市・ホテル 青葉（仮）", deadline: "19:18", visits: "初回", contact: "いつでも", claimedBy: "山田（仮）" },
};

const SECTION_LABEL: Record<Booking["section"], [string, Tone]> = {
  phone_wait: ["電話確認待ち", "warn"],
  confirming: ["確認中", "prog"],
  today: ["確定", "ok"],
  active: ["派遣中・対応中", "prog"],
  unpaid: ["精算待ち", "warn"],
  future: ["確定", "ok"],
  closed: ["終了", "neutral"],
};

const RESULTS = ["接続・確認できた", "不在", "話し中", "番号違い", "お客様がキャンセル"];

function NotFound({ r, no }: { r: Route; no: number }) {
  return (
    <Shell r={r} active="ledger" title={`予約 No.${no}`}>
      <nav className="ad-crumb"><a href={ln(r, "/admin/ledger")}>予約台帳</a> › No.{no}</nav>
      <div className="ad-card ad-card--pad ad-muted">この予約は原型のデータにありません。</div>
    </Shell>
  );
}

export function BookingDetail({ r, no }: { r: Route; no: number }) {
  const b = BOOKINGS.find((x) => x.no === no);
  if (!b) return <NotFound r={r} no={no} />;
  return <Detail key={b.no} r={r} b={b} />;
}

function Detail({ r, b }: { r: Route; b: Booking }) {
  const role = roleOf(r);
  const d = DETAIL[b.no] ?? { dest: "小牧市・ホテル 月見（仮）" };
  const isPhoneStep = b.section === "phone_wait" || b.section === "confirming";
  const date = b.date ? b.date.replace(/\(.\)$/, "") : "12/13";
  const dateFull = b.date ?? "12/13(日)";
  const caution = b.flag === "要注意";

  // R-02: staff sees the number only after claiming the booking (the reveal is logged).
  const [claimedBy, setClaimedBy] = useState<string | undefined>(d.claimedBy);
  const [claimedAt, setClaimedAt] = useState<string>(NOW);
  const showFull = role === "manager" || !!claimedBy;
  const [result, setResult] = useState(RESULTS[0]);

  const nomination = b.content.split("・").find((x) => x.includes("指名"));
  const course = b.content.split("・")[0];
  const checks = [
    `日時 ${date} ${b.time}`,
    `女の子 ${b.cast}${nomination ? `（${nomination}）` : ""}`,
    `${course}コース ${yen(b.price)}円`,
    `派遣先 ${d.dest}`,
    `合計 ${yen(b.price)}円・現金`,
  ];
  const [ticked, setTicked] = useState<boolean[]>([true, true, true, false, false]);
  const [confirmed, setConfirmed] = useState(false);
  const done = ticked.filter(Boolean).length;
  const canConfirm = done === checks.length && result === RESULTS[0] && !confirmed;
  const [sectionLabel, sectionTone] = confirmed ? (["確定", "ok"] as [string, Tone]) : SECTION_LABEL[b.section];

  return (
    <Shell r={r} active="ledger" title={`予約 No.${b.no}`}>
      <nav className="ad-crumb"><a href={ln(r, "/admin/ledger")}>予約台帳</a> › No.{b.no}</nav>

      {caution && (
        <div className="ad-alert ad-alert--danger">
          <div>
            <strong>要注意のお客様です（当日無断キャンセル 2回）</strong>
            <div>受付は可能です。復唱の前に店長へ確認してください。</div>
          </div>
        </div>
      )}

      {isPhoneStep && (
        <section className="ad-card ad-call">
          <div className="ad-call__head">
            <h2 className="ad-h3">確認の電話</h2>
            {b.left && <Pill tone={Number(b.left.split(":")[0]) < 3 ? "danger" : "neutral"}>残り {b.left}</Pill>}
            {d.deadline && <span className="ad-faint">期限 {d.deadline}</span>}
            {/* D-5: the callback preference is a hint only */}
            {b.memo && <Pill tone="prog">{b.memo}</Pill>}
            {confirmed && <Pill tone="ok">確定しました</Pill>}
          </div>

          <div className="ad-call__tel">
            <span className="ad-call__num tnum">{maskTel(b.tel, role, !!claimedBy)}</span>
            {showFull ? (
              <>
                <a className="ad-btn ad-btn--act" href={`tel:${b.tel}`}><Phone size={15} aria-hidden /> 発信する</a>
                <span className="ad-call__log">
                  {claimedBy
                    ? `${claimedBy}が担当・${claimedAt} に番号を表示（記録済み）`
                    : "店長権限で全桁を表示しています（記録済み）"}
                </span>
              </>
            ) : (
              <>
                <button type="button" className="ad-btn ad-btn--act" onClick={() => { setClaimedBy("山田（仮）"); setClaimedAt(NOW); }}>
                  <Phone size={15} aria-hidden /> 担当して電話（番号を表示）
                </button>
                <span className="ad-call__log">担当すると番号の全桁が表示され、記録されます。</span>
              </>
            )}
          </div>

          {showFull && (
            <>
              <div className="ad-call__label">通話の結果</div>
              <div className="ad-call__results" role="group" aria-label="通話の結果">
                {RESULTS.map((x) => (
                  <button key={x} type="button" className={cx("ad-btn", x === result ? "ad-btn--act" : "ad-btn--ghost")} aria-pressed={x === result} onClick={() => setResult(x)}>{x}</button>
                ))}
              </div>
              {result === RESULTS[0] ? (
                <>
                  <div className="ad-call__label">お客様に復唱した項目にチェック</div>
                  <ul className="ad-checks">
                    {checks.map((c, i) => (
                      <li key={c}>
                        <label>
                          <input type="checkbox" checked={ticked[i]} disabled={confirmed} onChange={() => setTicked(ticked.map((t, j) => (j === i ? !t : t)))} />
                          <span>{c}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  <div className="ad-call__confirm">
                    <button type="button" className="ad-btn ad-btn--act" disabled={!canConfirm} onClick={() => setConfirmed(true)}>予約を確定する</button>
                    <span className="ad-faint tnum">{done}/{checks.length} 項目</span>
                  </div>
                </>
              ) : (
                <p className="ad-call__other">
                  「{result}」を記録します。{result === "お客様がキャンセル" ? "予約は取消になり、女の子の枠が空きます。" : "期限内にもう一度おかけください。"}
                </p>
              )}
            </>
          )}
        </section>
      )}

      <div className="ad-detail2">
        <section className="ad-card ad-card--pad">
          <div className="ad-cardhead">
            <h2 className="ad-h3">予約内容</h2>
            <Pill tone={sectionTone}>{sectionLabel}</Pill>
            {b.route && <Pill>{b.route}</Pill>}
          </div>
          <Dl rows={[
            ["日時", <span className="tnum">{dateFull} {b.time}</span>],
            ["女の子", b.cast],
            ["内容", b.content],
            ["派遣先", d.dest],
            ["料金", <span className="tnum">{yen(b.price)}円</span>],
          ]} />
        </section>
        <section className="ad-card ad-card--pad">
          <div className="ad-cardhead">
            <h2 className="ad-h3">お客様</h2>
          </div>
          <Dl rows={[
            ["お名前", b.customer ?? "—"],
            ["利用回数", d.visits ?? "—"],
            ["連絡のご希望", d.contact ?? "いつでも"],
            ["備考", "—"],
          ]} />
        </section>
      </div>
    </Shell>
  );
}
