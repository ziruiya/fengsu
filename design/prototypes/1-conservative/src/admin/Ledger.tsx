import { useState } from "react";
import { Search } from "lucide-react";
import type { Route } from "../router";
import { BOOKINGS, FUTURE_TOTAL, CLOSED_TODAY, maskTel, yen, type Booking, type Section as Sec } from "../data";
import { Shell, Section, Pill, Table, Pager, ln, roleOf, cx, type Tone } from "./ui";

const of = (s: Sec) => BOOKINGS.filter((b) => b.section === s);
/** "2:59" → minutes left; ≤3 minutes is urgent. */
const urgent = (left?: string) => !!left && Number(left.split(":")[0]) < 3;

const STATUS_TONE: Record<string, Tone> = {
  確定: "ok", 要連絡: "warn", 対応中: "prog", 超過42分: "danger", 一部入金: "warn", 未収: "danger",
};
const statusLabel = (s: string) => s.replace(/^超過(\d+)分$/, "超過 $1分");

export function Ledger({ r }: { r: Route }) {
  const role = roleOf(r);
  const [range, setRange] = useState("本日");
  const no = (b: Booking) => <a className="ad-no" href={ln(r, `/admin/booking/${b.no}`)}>{b.no}</a>;
  const tel = (b: Booking) => <span className="tnum">{maskTel(b.tel, role)}</span>;

  return (
    <Shell r={r} active="ledger" title="予約台帳" badges={<Pill tone="danger">期限3分以内 1</Pill>}>
      <div className="ad-toolbar">
        <label className="ad-search">
          <Search size={15} aria-hidden />
          <input type="search" placeholder="予約番号・お名前・電話の下4桁" aria-label="予約を検索" />
        </label>
        <span className="ad-seg" role="group" aria-label="期間">
          {["本日", "明日", "7日間", "過去"].map((x) => (
            <button key={x} type="button" className={cx(range === x && "ad-seg--on")} onClick={() => setRange(x)}>{x}</button>
          ))}
        </span>
        <select className="ad-select" aria-label="女の子"><option>女の子：すべて</option><option>かのん</option><option>つむぎ</option><option>あおい</option></select>
        <select className="ad-select" aria-label="経路"><option>経路：すべて</option><option>ネット</option><option>電話</option></select>
        <span className="ad-grow" />
        <a className="ad-btn ad-btn--act" href={ln(r, "/admin")}>電話で受付</a>
      </div>

      <Section title="電話確認待ち" count={`${of("phone_wait").length}件`} note="・期限の近い順">
        <Table
          cols={[{ label: "No.", width: 56 }, { label: "期限" }, { label: "時間" }, { label: "女の子" }, { label: "内容" }, { label: "お客様" }, { label: "メモ" }, { label: "架電" }, { label: "", align: "right" }]}
          rows={of("phone_wait").map((b) => ({
            key: b.no,
            accent: urgent(b.left) ? "danger" : undefined,
            cells: [
              no(b),
              <Pill tone={urgent(b.left) ? "danger" : "neutral"}>残り {b.left}</Pill>,
              <span className="tnum">{b.time}</span>,
              b.cast,
              b.content,
              <span className="ad-cust">
                {b.customer} {tel(b)}
                {b.flag && <Pill tone={b.flag === "要注意" ? "danger" : "ok"} solid={b.flag === "要注意"}>{b.flag}</Pill>}
              </span>,
              b.memo ? <Pill tone="prog">{b.memo}</Pill> : <span className="ad-dash">—</span>,
              <Pill>{b.call}</Pill>,
              <a className="ad-btn ad-btn--act ad-btn--sm" href={ln(r, `/admin/booking/${b.no}`)}>担当して電話</a>,
            ],
          }))}
        />
      </Section>

      <Section title="確認中" count={`${of("confirming").length}件`} note="・担当者が電話中">
        <Table
          cols={[{ label: "No.", width: 72 }, { label: "期限" }, { label: "時間" }, { label: "女の子" }, { label: "内容" }, { label: "担当" }, { label: "架電" }]}
          rows={of("confirming").map((b) => ({
            key: b.no,
            accent: "prog",
            cells: [
              no(b),
              <Pill tone="warn">残り {b.left}</Pill>,
              <span className="tnum">{b.time}</span>,
              b.cast,
              b.content,
              <Pill tone="prog">{b.assignee}が対応中</Pill>,
              <Pill tone="warn">{b.call}</Pill>,
            ],
          }))}
        />
      </Section>

      <Section title="本日の確定" count={`${of("today").length}件`}>
        <Table
          cols={[{ label: "No.", width: 72 }, { label: "時間" }, { label: "女の子" }, { label: "内容" }, { label: "料金", align: "right" }, { label: "お客様" }, { label: "経路" }, { label: "状態" }]}
          rows={of("today").map((b) => ({
            key: b.no,
            cells: [
              no(b),
              <span className="tnum">{b.time}</span>,
              b.cast,
              b.content,
              <span className="tnum">{yen(b.price)}円</span>,
              tel(b),
              <Pill>{b.route}</Pill>,
              <span className="ad-pills">
                <Pill tone="ok">確定</Pill>
                {b.status && b.status !== "確定" && <Pill tone={STATUS_TONE[b.status]}>{b.status}</Pill>}
              </span>,
            ],
          }))}
        />
      </Section>

      <Section title="派遣中・対応中" count={`${of("active").length}件`} right={<a className="ad-h2link" href={ln(r, "/admin/dispatch")}>派遣ボードで操作</a>}>
        <Table
          cols={[{ label: "No.", width: 88 }, { label: "時間" }, { label: "女の子" }, { label: "内容" }, { label: "料金", align: "right" }, { label: "状態" }]}
          rows={of("active").map((b) => ({
            key: b.no,
            accent: b.status === "対応中" ? "prog" : "danger",
            cells: [
              no(b),
              <span className="tnum">{b.time}</span>,
              b.cast,
              b.content,
              <span className="tnum">{yen(b.price)}円</span>,
              <Pill tone={STATUS_TONE[b.status ?? ""] ?? "neutral"}>{statusLabel(b.status ?? "")}</Pill>,
            ],
          }))}
        />
      </Section>

      <Section title="精算待ち" count={`${of("unpaid").length}件`}>
        <Table
          cols={[{ label: "No.", width: 76 }, { label: "時間" }, { label: "女の子" }, { label: "内容" }, { label: "料金", align: "right" }, { label: "入金", align: "right" }, { label: "状態" }, { label: "", align: "right" }]}
          rows={of("unpaid").map((b) => ({
            key: b.no,
            accent: "warn",
            cells: [
              no(b),
              <span className="tnum">{b.date} {b.time}</span>,
              b.cast,
              b.content,
              <span className="tnum">{yen(b.price)}円</span>,
              <span className="tnum">{yen(b.paid ?? 0)}円</span>,
              <Pill tone={STATUS_TONE[b.status ?? ""] ?? "neutral"}>{b.status}</Pill>,
              <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm">精算する</button>,
            ],
          }))}
        />
      </Section>

      <Section title="明日以降の確定" count={`${FUTURE_TOTAL}件`} note="・開始時刻順（ネット・電話をまとめて）">
        <Table
          cols={[{ label: "No.", width: 92 }, { label: "時間" }, { label: "女の子" }, { label: "内容" }, { label: "料金", align: "right" }, { label: "経路", width: 120 }]}
          rows={of("future").map((b) => ({
            key: b.no,
            cells: [
              no(b),
              <span className="tnum">{b.date} {b.time}</span>,
              b.cast,
              b.content,
              <span className="tnum">{yen(b.price)}円</span>,
              <Pill>{b.route}</Pill>,
            ],
          }))}
          footer={<Pager text={`1〜${of("future").length}件 / ${FUTURE_TOTAL}件`} />}
        />
      </Section>

      <Section title="本日終了・取消" count={`${CLOSED_TODAY}件`} defaultOpen={false} closedText="開くと表示します">
        <div className="ad-card ad-card--pad ad-muted">完了 {CLOSED_TODAY - 2}件・取消 2件（原型では一覧を省略しています）</div>
      </Section>
    </Shell>
  );
}
