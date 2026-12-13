/**
 * 时间表格子判定（纯函数，计划书 §1.1 / §6）。数据由 src/server/guest/timetable.ts 装入；
 * 最终能否下单仍以预约内核 booking_create_hold 的事务内重验为准——这里只决定客人端显示什么。
 *
 * 一格的开始时刻 start、服务时长 minutes（最短コース）：
 *   - [start, start+minutes) 须完整落在「本店空档」里（cast_free_ranges：本店已生效班次 − 她在全连锁的占用 − 请假）；
 *   - [start−准备缓冲, 结束+整理缓冲) 不得碰到她在任何店的占用（缓冲可以伸出班次，但不能压到别的单）；
 *   - 开始前至少留「最小准备时间」（所有渠道都适用，内核 FS015）。
 * 以上都满足、且网页接单条件也满足 → ○；只差网页条件（店员不在班、停网约、留不出回拨窗口）→ TEL；否则 -。
 */

export type Range = { from: Date; to: Date };
export type SlotMark = "open" | "tel" | "none";

export type WebWindow = {
  now: Date;
  advanceUntil?: Date;
  minPrepMinutes: number;
  holdMinutes: number;
  minCallbackWindowMinutes: number;
  /** 当前店员值班结束时刻；null = 此刻不收网页仮予約（停网约或店员不在班） */
  staffedTo: Date | null;
};

export type SlotInput = {
  free: readonly Range[];
  busy: readonly Range[];
  preBufferMinutes: number;
  postBufferMinutes: number;
  web: WebWindow;
};

const MIN = 60_000;
const plus = (d: Date, minutes: number) => new Date(d.getTime() + minutes * MIN);
const overlaps = (a: Range, b: Range) => a.from < b.to && b.from < a.to;

/** 网页能否为这个开始时刻建仮予約（与内核 booking_create_hold 的 web 分支同口径） */
export function webAccepts(start: Date, web: WebWindow): boolean {
  if (web.advanceUntil && start >= web.advanceUntil) return false;
  if (!web.staffedTo) return false;
  const deadline = Math.min(
    plus(web.now, web.holdMinutes).getTime(),
    plus(start, -web.minPrepMinutes).getTime(),
    web.staffedTo.getTime(),
  );
  return deadline - web.now.getTime() >= web.minCallbackWindowMinutes * MIN;
}

/** 某开始时刻、某服务时长的判定 */
export function markFor(start: Date, minutes: number, input: SlotInput): SlotMark {
  const { web } = input;
  if (web.advanceUntil && start >= web.advanceUntil) return "none";
  if (start.getTime() < plus(web.now, web.minPrepMinutes).getTime()) return "none";
  const end = plus(start, minutes);
  if (!input.free.some((f) => f.from <= start && end <= f.to)) return "none";
  const occupied = { from: plus(start, -input.preBufferMinutes), to: plus(end, input.postBufferMinutes) };
  if (input.busy.some((b) => overlaps(b, occupied))) return "none";
  return webAccepts(start, web) ? "open" : "tel";
}

/** 店铺级符号（CH 实证口径）：◎＝可约 4 人以上／○＝2–3 人／△＝1 人／TEL＝只能电话／-＝无 */
export type ShopMark = "many" | "some" | "few" | "tel" | "none";
export function shopMark(marks: readonly SlotMark[]): ShopMark {
  const open = marks.filter((m) => m === "open").length;
  if (open >= 4) return "many";
  if (open >= 2) return "some";
  if (open === 1) return "few";
  return marks.includes("tel") ? "tel" : "none";
}

export const SHOP_MARK_LABEL: Record<ShopMark, string> = { many: "◎", some: "○", few: "△", tel: "TEL", none: "-" };
export const SLOT_MARK_LABEL: Record<SlotMark, string> = { open: "○", tel: "TEL", none: "-" };
