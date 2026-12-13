import { useState } from "react";
import { Search } from "lucide-react";
import type { Route } from "../router";
import { CUSTOMERS, CUSTOMER_TOTAL, maskTel, yen } from "../data";
import { Shell, Pill, Table, Pager, roleOf, cx, type Tone } from "./ui";

const TAG_TONE: Record<string, Tone> = { 常連: "ok", 初回: "neutral", 未収あり: "warn", 要注意: "danger" };
const CAUTION_TOTAL = 3;

export function Customers({ r }: { r: Route }) {
  const role = roleOf(r);
  const [filter, setFilter] = useState<"all" | "caution">("all");
  const list = filter === "all" ? CUSTOMERS : CUSTOMERS.filter((c) => c.tags.includes("要注意"));

  return (
    <Shell r={r} active="customers" title="お客様">
      <div className="ad-toolbar">
        <label className="ad-search">
          <Search size={15} aria-hidden />
          <input type="search" placeholder="お名前・電話の下4桁" aria-label="お客様を検索" />
        </label>
        <span className="ad-seg" role="group" aria-label="絞り込み">
          <button type="button" className={cx(filter === "all" && "ad-seg--on")} onClick={() => setFilter("all")}>すべて {CUSTOMER_TOTAL.toLocaleString("ja-JP")}</button>
          <button type="button" className={cx(filter === "caution" && "ad-seg--on")} onClick={() => setFilter("caution")}>要注意 {CAUTION_TOTAL}</button>
        </span>
        <select className="ad-select" aria-label="並び順">
          <option>最終利用が新しい順</option>
          <option>利用回数が多い順</option>
          <option>累計が多い順</option>
        </select>
      </div>

      {/* R-02: masked for staff, full (and logged) for manager */}
      <p className="ad-note">
        {role === "manager"
          ? "店長権限：電話番号を全桁表示しています。表示は記録されます。"
          : "電話番号は下4桁のみ表示しています。全桁は予約を担当したとき、または店長権限で表示できます。"}
      </p>

      <Table
        cols={[
          { label: "お名前", width: 112 }, { label: "電話番号", width: 132 }, { label: "利用", align: "right", width: 56 },
          { label: "最終利用", width: 96 }, { label: "累計", align: "right", width: 100 }, { label: "よく指名", width: 92 },
          { label: "メモ" }, { label: "", width: 72 },
        ]}
        rows={list.map((c) => ({
          key: c.tel,
          accent: c.tags.includes("要注意") ? "danger" : undefined,
          cells: [
            <b>{c.name}</b>,
            <span className="tnum">{maskTel(c.tel, role)}</span>,
            <span className="tnum">{c.visits}回</span>,
            <span className="tnum">{c.last}</span>,
            <span className="tnum">{yen(c.spend)}円</span>,
            c.fav,
            c.caution ? (
              <Pill tone="danger" solid>{c.caution}</Pill>
            ) : c.tags.length ? (
              <span className="ad-pills">{c.tags.map((t) => <Pill key={t} tone={TAG_TONE[t]}>{t}</Pill>)}</span>
            ) : (
              <span className="ad-dash">—</span>
            ),
            <button type="button" className="ad-linkbtn">詳細</button>,
          ],
        }))}
        footer={<Pager text={filter === "all" ? `1〜${list.length}件 / ${CUSTOMER_TOTAL.toLocaleString("ja-JP")}件` : `1〜${list.length}件 / ${CAUTION_TOTAL}件`} />}
      />
    </Shell>
  );
}
