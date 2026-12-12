import { addDays, fromBusinessMinutes, MAX_BUSINESS_MINUTES, parseHourLabel } from "@/lib/time/tokyo";

/**
 * 女孩端出勤申请的输入校验（纯函数，便于单测）。
 * 时间用勤務店的营业日 + 30 小时制表记（如 12/12 的 "27:00" = 12/13 03:00）。
 * 规则：30 分钟一格（计划书 §1.1 / §6.1）、落在勤務店营业时间内、开始在未来、最远 MAX_DAYS_AHEAD 天。
 * 重叠、跨店移动缓冲、请假中等不变量由数据库守卫判定（FS060/FS062/23P01），这里不重复。
 */

export const SHIFT_STEP_MINUTES = 30;
export const MAX_DAYS_AHEAD = 31;
export const MIN_SHIFT_MINUTES = 60;

export type ShiftInputError =
  | "bad_date"
  | "bad_time"
  | "not_on_grid"
  | "end_before_start"
  | "too_short"
  | "outside_hours"
  | "in_past"
  | "too_far";

export type ShiftShopHours = { openMinute: number; closeMinute: number };

export function parseShiftInput(
  input: { businessDate: string; start: string; end: string },
  shop: ShiftShopHours,
  now: Date,
  todayBusinessDate: string,
): { ok: true; startsAt: Date; endsAt: Date } | { ok: false; error: ShiftInputError } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.businessDate)) return { ok: false, error: "bad_date" };
  try {
    addDays(input.businessDate, 0); // 2026-02-30 之类会抛错
  } catch {
    return { ok: false, error: "bad_date" };
  }
  let start: number;
  let end: number;
  try {
    start = parseHourLabel(input.start);
    end = parseHourLabel(input.end);
  } catch {
    return { ok: false, error: "bad_time" };
  }
  if (start % SHIFT_STEP_MINUTES !== 0 || end % SHIFT_STEP_MINUTES !== 0) return { ok: false, error: "not_on_grid" };
  if (end <= start) return { ok: false, error: "end_before_start" };
  if (end - start < MIN_SHIFT_MINUTES) return { ok: false, error: "too_short" };
  if (start < shop.openMinute || end > Math.min(shop.closeMinute, MAX_BUSINESS_MINUTES)) {
    return { ok: false, error: "outside_hours" };
  }
  if (input.businessDate > addDays(todayBusinessDate, MAX_DAYS_AHEAD)) return { ok: false, error: "too_far" };
  const startsAt = fromBusinessMinutes(input.businessDate, start);
  const endsAt = fromBusinessMinutes(input.businessDate, end);
  if (startsAt.getTime() <= now.getTime()) return { ok: false, error: "in_past" };
  return { ok: true, startsAt, endsAt };
}
