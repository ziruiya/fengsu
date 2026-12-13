import { parseHourLabel } from "@/lib/time/tokyo";
import { NOMINATION_CODES, type DayKind } from "@/server/pricing/engine";
import type { DraftInput } from "@/server/pricing/admin";

/**
 * 草稿编辑表单 → DraftInput（纯函数，便于单测）。字段命名：
 *   c_sell_<courseId> / c_amt_<courseId>      コース（勾选＝出售）
 *   n_<code>                                   指名料（空＝不接受该指名）
 *   o_sell_<id> / o_amt_<id> / o_inc_<id>      オプション
 *   e_min[] / e_amt[]                          延長（整行空白忽略）
 *   s_label[] / s_day[] / s_from[] / s_to[] / s_amt[]  时间带（HH:MM，30 小时制）
 *   a_sell_<areaId> / a_amt_<areaId>           交通費
 */
export function parseDraftForm(f: FormData): { input: DraftInput; problems: string[] } {
  const problems: string[] = [];
  const str = (k: string) => {
    const v = f.get(k);
    return typeof v === "string" ? v.trim() : "";
  };
  const all = (k: string) => f.getAll(k).map((v) => (typeof v === "string" ? v.trim() : ""));
  const num = (raw: string): number => {
    const s = raw
      .replace(/[,，円\s]/g, "")
      .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
      .replace(/^[−ー]/, "-");
    if (!/^-?\d+$/.test(s)) {
      problems.push("invalid.number");
      return NaN;
    }
    return Number(s);
  };
  const hm = (raw: string): number => {
    try {
      return parseHourLabel(raw);
    } catch {
      problems.push("invalid.surcharge_range");
      return NaN;
    }
  };
  const idsWith = (prefix: string) => [
    ...new Set([...f.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))),
  ];

  const courses = idsWith("c_sell_").map((id) => ({ courseId: id, amountYen: num(str(`c_amt_${id}`)) }));
  const nominations = NOMINATION_CODES.filter((c) => str(`n_${c}`) !== "").map((code) => ({
    code,
    amountYen: num(str(`n_${code}`)),
  }));
  const options = idsWith("o_sell_").map((id) => ({
    optionId: id,
    amountYen: num(str(`o_amt_${id}`)),
    includedFromCourseMinutes: str(`o_inc_${id}`) === "" ? null : num(str(`o_inc_${id}`)),
  }));

  const eMin = all("e_min");
  const eAmt = all("e_amt");
  const extensions = eMin
    .map((m, i) => [m, eAmt[i] ?? ""] as const)
    .filter(([m, a]) => m !== "" || a !== "")
    .map(([m, a]) => ({ minutes: num(m), amountYen: num(a) }));

  const sLabel = all("s_label");
  const sDay = all("s_day");
  const sFrom = all("s_from");
  const sTo = all("s_to");
  const sAmt = all("s_amt");
  const surcharges = sLabel
    .map((label, i) => ({ label, day: sDay[i] ?? "all", from: sFrom[i] ?? "", to: sTo[i] ?? "", amt: sAmt[i] ?? "" }))
    .filter((r) => r.label !== "" || r.from !== "" || r.to !== "" || r.amt !== "")
    .map((r) => ({
      label: r.label,
      dayKind: r.day as DayKind,
      fromMinute: hm(r.from),
      toMinute: hm(r.to),
      amountYen: num(r.amt),
    }));

  const areas = idsWith("a_sell_").map((id) => ({ areaId: id, amountYen: num(str(`a_amt_${id}`)) }));

  const input: DraftInput = {
    note: str("note") || null,
    admissionFeeYen: str("admission") === "" ? 0 : num(str("admission")),
    extraCostNote: str("extra") || null,
    ...(f.has("party_rates") ? {
      partyRates: [...f.keys()].filter((k) => /^party_\d+$/.test(k) && str(k)).map((k) => {
        const raw = str(k);
        return { partySize: Number(k.slice(6)), multiplierBp: /^\d+(\.\d{1,4})?$/.test(raw) ? Math.round(Number(raw) * 10_000) : NaN };
      }),
    } : {}),
    courses,
    nominations,
    options,
    extensions,
    surcharges,
    areas,
  };
  return { input, problems: [...new Set(problems)] };
}

/** <input type="datetime-local"> の値（東京時間）→ Date。空欄は null（＝今すぐ）。 */
export function parseLocalTokyo(v: string): Date | null {
  if (!v) return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) throw new Error("bad datetime");
  const d = new Date(`${m[1]}T${m[2]}:${m[3]}:00+09:00`);
  if (Number.isNaN(d.getTime())) throw new Error("bad datetime");
  return d;
}
