import { describe, expect, it } from "vitest";
import { parseShiftInput } from "@/server/cast/shift-input";

/** 名古屋店 12:00〜29:30 を想定。now = 2026-12-12 15:00 JST（营业日 12/12） */
const shop = { openMinute: 12 * 60, closeMinute: 29 * 60 + 30 };
const now = new Date("2026-12-12T06:00:00Z");
const today = "2026-12-12";
const p = (businessDate: string, start: string, end: string) => parseShiftInput({ businessDate, start, end }, shop, now, today);

describe("女孩端出勤申请输入", () => {
  it("30 小时制跨午夜：12/12 的 21:00〜27:00 = 12/12 21:00〜12/13 03:00 JST", () => {
    const r = p("2026-12-12", "21:00", "27:00");
    expect(r).toEqual({ ok: true, startsAt: new Date("2026-12-12T12:00:00Z"), endsAt: new Date("2026-12-12T18:00:00Z") });
  });

  it.each([
    ["2026-02-30", "18:00", "22:00", "bad_date"],
    ["2026-12-13", "18:0", "22:00", "bad_time"],
    ["2026-12-13", "18:15", "22:00", "not_on_grid"],
    ["2026-12-13", "22:00", "18:00", "end_before_start"],
    ["2026-12-13", "18:00", "18:30", "too_short"],
    ["2026-12-13", "11:00", "15:00", "outside_hours"],
    ["2026-12-13", "26:00", "30:00", "outside_hours"],
    ["2026-12-12", "12:00", "16:00", "in_past"],
    ["2027-01-13", "18:00", "22:00", "too_far"],
  ])("%s %s〜%s → %s", (date, start, end, error) => {
    expect(p(date, start, end)).toEqual({ ok: false, error });
  });
});
