/**
 * 东京时区与 30 小时制工具。
 *
 * 约定：
 * - 全系统以 Asia/Tokyo 为准。日本自 1951 年起无夏令时，因此固定 UTC+9 换算是精确的；
 *   测试里另用 Intl 的 Asia/Tokyo 交叉验证。
 * - 「营业日」(businessDate) 以店铺的切换时刻 cutoffHour（默认 6）为界：
 *   JST 2026-12-13 03:30 属于营业日 2026-12-12，30 小时制表记为 27:30。
 * - 「营业分钟」(businessMinutes) = 自营业日 0:00（JST）起算的分钟数，可超过 1440，上限 30h = 1800。
 * - 数据库里存的永远是 timestamptz（绝对时刻），30 小时制只用于输入与显示。
 */

import type { Locale } from "@/i18n/config";

export const TOKYO_TZ = "Asia/Tokyo";
const OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_BUSINESS_MINUTES = 30 * 60;
export const DEFAULT_CUTOFF_HOUR = 6;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HM_RE = /^(\d{1,2}):(\d{2})$/;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** "YYYY-MM-DD" → 该日 JST 0:00 的 epoch 毫秒 */
function jstMidnightMs(date: string): number {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`invalid date: ${date}`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d) - OFFSET_MS;
  // 拒绝 2026-02-30 这类会被 Date.UTC 悄悄进位的日期
  if (formatDateUtcShifted(ms + OFFSET_MS) !== date) throw new Error(`invalid date: ${date}`);
  return ms;
}

/** 已加上 +9h 的毫秒 → "YYYY-MM-DD"（按 UTC 读取字段） */
function formatDateUtcShifted(shiftedMs: number): string {
  const d = new Date(shiftedMs);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** 日历日加减 */
export function addDays(date: string, days: number): string {
  return formatDateUtcShifted(jstMidnightMs(date) + OFFSET_MS + days * DAY_MS);
}

/** 某时刻在东京的日历日期 "YYYY-MM-DD" */
export function tokyoCalendarDate(instant: Date): string {
  return formatDateUtcShifted(instant.getTime() + OFFSET_MS);
}

/** 某时刻在东京的 "YYYY-MM-DD HH:mm"（24 小时制，日历日） */
export function formatTokyo(instant: Date): string {
  const d = new Date(instant.getTime() + OFFSET_MS);
  return `${formatDateUtcShifted(d.getTime())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** 某时刻属于哪个营业日 */
export function businessDateOf(instant: Date, cutoffHour = DEFAULT_CUTOFF_HOUR): string {
  return tokyoCalendarDate(new Date(instant.getTime() - cutoffHour * 60 * 60 * 1000));
}

/** 某时刻相对营业日 0:00 的分钟数（营业日由 cutoffHour 决定，结果落在 [cutoff*60, cutoff*60+1440)） */
export function businessMinutesOf(instant: Date, cutoffHour = DEFAULT_CUTOFF_HOUR): {
  businessDate: string;
  minutes: number;
} {
  const businessDate = businessDateOf(instant, cutoffHour);
  const minutes = Math.floor((instant.getTime() - jstMidnightMs(businessDate)) / 60000);
  return { businessDate, minutes };
}

/** 营业日 + 营业分钟 → 绝对时刻 */
export function fromBusinessMinutes(businessDate: string, minutes: number): Date {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_BUSINESS_MINUTES) {
    throw new Error(`business minutes out of range (0..${MAX_BUSINESS_MINUTES}): ${minutes}`);
  }
  return new Date(jstMidnightMs(businessDate) + minutes * 60000);
}

/** "27:30" → 1650。接受 0:00〜30:00。 */
export function parseHourLabel(label: string): number {
  const m = HM_RE.exec(label.trim());
  if (!m) throw new Error(`invalid time label: ${label}`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min >= 60) throw new Error(`invalid time label: ${label}`);
  const total = h * 60 + min;
  if (total > MAX_BUSINESS_MINUTES) throw new Error(`time label beyond 30:00: ${label}`);
  return total;
}

/** 1650 → "27:30" */
export function formatHourLabel(minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_BUSINESS_MINUTES) {
    throw new Error(`business minutes out of range: ${minutes}`);
  }
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** 绝对时刻 → 相对给定营业日的 30 小时制表记（如 2026-12-13 03:30 JST 相对 12-12 → "27:30"） */
export function toHourLabel(instant: Date, businessDate: string): string {
  const minutes = Math.round((instant.getTime() - jstMidnightMs(businessDate)) / 60000);
  return formatHourLabel(minutes);
}

/** 营业时间区间文案：720,1770 → "12:00〜29:30" */
export function formatBusinessHours(openMinute: number, closeMinute: number): string {
  return `${formatHourLabel(openMinute)}〜${formatHourLabel(closeMinute)}`;
}

/**
 * 客人端表示専用の時刻整形：30時間制の24時以降（例 25:00 / 28:00）を「翌1:00 / 翌4:00」表記にする。
 * データ層（DB の 30 時間制）・管理端/女孩端の内部表記は変更せず、客人端の表示層でのみ使う。
 * 班次・営業時間・時間表格子・予約時刻など、客人に出る時刻はすべてこの一族を通す。
 */
/** 客人端表示専用：営業分 → 時刻（例 720 → "12:00"、1500 → "翌1:00"、1680 → "翌4:00"） */
export function formatGuestHourLabel(minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_BUSINESS_MINUTES) {
    throw new Error(`business minutes out of range: ${minutes}`);
  }
  return minutes >= 24 * 60 ? `翌${Math.floor((minutes - 24 * 60) / 60)}:${pad(minutes % 60)}` : formatHourLabel(minutes);
}

/** 客人端表示専用：営業分の区間 → 班次/営業時間文案（例 720,1680 → "12:00〜翌4:00"、1500,1680 → "翌1:00〜翌4:00"） */
export function formatGuestHourRange(fromMinute: number, toMinute: number): string {
  return `${formatGuestHourLabel(fromMinute)}〜${formatGuestHourLabel(toMinute)}`;
}

/** 文字列の片側（"28:00" / "翌4:00" / "12:00"）を客人端表記へ。変換できない・範囲外は原文のまま */
function guestSideText(prefix: string | undefined, hourText: string, minuteText: string): string {
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (minute >= 60 || hour * 60 + minute > MAX_BUSINESS_MINUTES) return `${prefix ?? ""}${hourText}:${minuteText}`;
  if (prefix) return `翌${hourText}:${minuteText}`;
  return hour >= 24 ? `翌${hour - 24}:${minuteText}` : `${hourText}:${minuteText}`;
}

/**
 * 客人端表示専用の文字列版："10:00〜28:00" → "10:00〜翌4:00"、"25:00〜28:00" → "翌1:00〜翌4:00"。
 * 開始・終了の両側を独立に整形する（片側だけ既に「翌」でももう片側は変換する）。冪等。
 * 区間として読めない文字列はそのまま返す。
 */
export function formatGuestHoursText(hours: string): string {
  const text = typeof hours === "string" ? hours : String(hours);
  const range = /^(\s*)(翌)?(\d{1,2}):(\d{2})(\s*〜\s*)(翌)?(\d{1,2}):(\d{2})(\s*)$/.exec(text);
  if (range) {
    return `${range[1]}${guestSideText(range[2], range[3], range[4])}${range[5]}${guestSideText(range[6], range[7], range[8])}${range[9]}`;
  }
  const single = /^(\s*)(翌)?(\d{1,2}):(\d{2})(\s*)$/.exec(text);
  if (single) return `${single[1]}${guestSideText(single[2], single[3], single[4])}${single[5]}`;
  return text;
}

/** 客人端表示専用：営業分から直接「翌」表記の営業時間文案を作る（例 600,1680 → "10:00〜翌4:00"） */
export function formatGuestBusinessHours(openMinute: number, closeMinute: number): string {
  return formatGuestHourRange(openMinute, closeMinute);
}

/** 营业日内的时间格（开始分钟列表），[open, close) 以 slot 为步长 */
export function businessSlots(openMinute: number, closeMinute: number, slotMinutes: number): number[] {
  if (slotMinutes <= 0) throw new Error("slotMinutes must be positive");
  const out: number[] = [];
  for (let m = openMinute; m + slotMinutes <= closeMinute; m += slotMinutes) out.push(m);
  return out;
}

const WEEKDAYS = {
  ja: ["日", "月", "火", "水", "木", "金", "土"],
} as const;

/** "2026-12-12" → "12/12(土)" */
export function formatBusinessDateShort(date: string, locale: Locale = "ja"): string {
  void locale; // 全站日语单语言：恒为日语格式（保留参数兼容既有调用方）
  const ms = jstMidnightMs(date) + OFFSET_MS;
  const d = new Date(ms);
  const w = WEEKDAYS.ja[d.getUTCDay()];
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${w})`;
}

/** 显示用：能用 30 小时制表记就用，超出范围（异常数据）则退回东京日历时刻，绝不抛错 */
export function displayHourLabel(instant: Date, businessDate: string): string {
  const minutes = Math.round((instant.getTime() - jstMidnightMs(businessDate)) / 60000);
  return minutes >= 0 && minutes <= MAX_BUSINESS_MINUTES ? formatHourLabel(minutes) : formatTokyo(instant);
}

/** 客人端表示専用：絶対時刻 → 相対営業日の「翌」表記（例 翌日04:00 JST 相対前営業日 → "翌4:00"）。範囲外は displayHourLabel と同じく東京暦時刻へ退回 */
export function formatGuestDisplayHourLabel(instant: Date, businessDate: string): string {
  const minutes = Math.round((instant.getTime() - jstMidnightMs(businessDate)) / 60000);
  return minutes >= 0 && minutes <= MAX_BUSINESS_MINUTES ? formatGuestHourLabel(minutes) : formatTokyo(instant);
}

/** 客人端表示専用：絶対時刻の区間 → 班次文案（例 "12:00〜翌4:00" / "翌1:00〜翌4:00"） */
export function formatGuestDisplayRange(from: Date, to: Date, businessDate: string): string {
  return `${formatGuestDisplayHourLabel(from, businessDate)}〜${formatGuestDisplayHourLabel(to, businessDate)}`;
}
