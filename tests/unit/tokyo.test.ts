import { describe, expect, it } from "vitest";
import {
  addDays,
  businessDateOf,
  businessMinutesOf,
  businessSlots,
  formatBusinessDateShort,
  formatBusinessHours,
  formatGuestBusinessHours,
  formatGuestDisplayHourLabel,
  formatGuestDisplayRange,
  formatGuestHourLabel,
  formatGuestHourRange,
  formatGuestHoursText,
  formatHourLabel,
  formatTokyo,
  fromBusinessMinutes,
  parseHourLabel,
  toHourLabel,
} from "@/lib/time/tokyo";

const at = (iso: string) => new Date(iso);

describe("营业日（切换时刻 6:00）", () => {
  it("JST 凌晨 3:30 属于前一营业日", () => {
    // 2026-12-13 03:30 JST = 2026-12-12 18:30Z
    expect(businessDateOf(at("2026-12-12T18:30:00Z"))).toBe("2026-12-12");
  });
  it("JST 6:00 整点切到新营业日", () => {
    expect(businessDateOf(at("2026-12-12T20:59:59Z"))).toBe("2026-12-12"); // 05:59:59 JST
    expect(businessDateOf(at("2026-12-12T21:00:00Z"))).toBe("2026-12-13"); // 06:00 JST
  });
  it("切换时刻可逐店配置", () => {
    expect(businessDateOf(at("2026-12-12T19:30:00Z"), 4)).toBe("2026-12-13"); // 04:30 JST, cutoff 4
    expect(businessDateOf(at("2026-12-12T19:30:00Z"), 5)).toBe("2026-12-12");
  });
  it("跨月跨年", () => {
    // 2027-01-01 02:00 JST → 营业日 2026-12-31
    expect(businessDateOf(at("2026-12-31T17:00:00Z"))).toBe("2026-12-31");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });
});

describe("30 小时制", () => {
  it("表记与解析互逆", () => {
    expect(parseHourLabel("27:30")).toBe(1650);
    expect(parseHourLabel("30:00")).toBe(1800);
    expect(formatHourLabel(1770)).toBe("29:30");
    expect(formatHourLabel(0)).toBe("00:00");
    for (const m of [0, 1, 359, 720, 1439, 1440, 1799, 1800]) {
      expect(parseHourLabel(formatHourLabel(m))).toBe(m);
    }
  });
  it("拒绝越界与非法输入", () => {
    expect(() => parseHourLabel("30:30")).toThrow();
    expect(() => parseHourLabel("12:60")).toThrow();
    expect(() => parseHourLabel("abc")).toThrow();
    expect(() => formatHourLabel(1801)).toThrow();
    expect(() => fromBusinessMinutes("2026-02-30", 0)).toThrow();
  });
  it("营业日 + 27:30 = 次日 JST 03:30", () => {
    const d = fromBusinessMinutes("2026-12-12", parseHourLabel("27:30"));
    expect(d.toISOString()).toBe("2026-12-12T18:30:00.000Z");
    expect(formatTokyo(d)).toBe("2026-12-13 03:30");
    expect(toHourLabel(d, "2026-12-12")).toBe("27:30");
  });
  it("businessMinutesOf 与 fromBusinessMinutes 互逆", () => {
    const d = at("2026-12-12T18:30:00Z");
    const { businessDate, minutes } = businessMinutesOf(d);
    expect(businessDate).toBe("2026-12-12");
    expect(minutes).toBe(1650);
    expect(fromBusinessMinutes(businessDate, minutes).getTime()).toBe(d.getTime());
  });
  it("营业时间文案与时间格", () => {
    expect(formatBusinessHours(720, 1770)).toBe("12:00〜29:30");
    const slots = businessSlots(720, 1770, 30);
    expect(slots[0]).toBe(720);
    expect(slots.at(-1)).toBe(1740);
    expect(slots).toHaveLength(35);
  });
  it("日期短表记带星期", () => {
    expect(formatBusinessDateShort("2026-12-12")).toBe("12/12(土)");
  });
});

describe("与 Intl Asia/Tokyo 交叉验证", () => {
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  it("一整年内每 7 小时抽样一致", () => {
    const start = Date.UTC(2026, 0, 1);
    for (let t = start; t < start + 366 * 86400000; t += 7 * 3600000) {
      const d = new Date(t);
      expect(formatTokyo(d)).toBe(fmt.format(d).replace("T", " "));
    }
  });
});

describe("guest hours text (F2)", () => {
  it("converts 28:00 closing to next-day notation", () => {
    expect(formatGuestHoursText("10:00〜28:00")).toBe("10:00〜翌4:00");
    expect(formatGuestBusinessHours(600, 1680)).toBe("10:00〜翌4:00");
  });
  it("is idempotent", () => {
    const once = formatGuestHoursText("10:00〜28:00");
    expect(formatGuestHoursText(once)).toBe(once);
    expect(formatGuestHoursText("10:00〜翌4:00")).toBe("10:00〜翌4:00");
  });
  it("leaves closing before 24:00 unchanged", () => {
    expect(formatGuestHoursText("10:00〜23:00")).toBe("10:00〜23:00");
    expect(formatGuestBusinessHours(600, 1380)).toBe("10:00〜23:00");
  });
  it("keeps raw formatter in 30-hour notation for admin/internal use", () => {
    expect(formatBusinessHours(600, 1680)).toBe("10:00〜28:00");
  });
});

describe("guest shift ranges (班次时间面)", () => {
  it("converts an end at/after 24:00 (cross-midnight shift)", () => {
    expect(formatGuestHourRange(720, 1680)).toBe("12:00〜翌4:00");
    expect(formatGuestHourRange(900, 1680)).toBe("15:00〜翌4:00");
    expect(formatGuestHourRange(1200, 1440)).toBe("20:00〜翌0:00");
    expect(formatGuestHoursText("12:00〜28:00")).toBe("12:00〜翌4:00");
  });
  it("converts a start at/after 24:00, and both sides", () => {
    expect(formatGuestHourLabel(1500)).toBe("翌1:00");
    expect(formatGuestHourLabel(1530)).toBe("翌1:30");
    expect(formatGuestHourRange(1500, 1680)).toBe("翌1:00〜翌4:00");
    expect(formatGuestHoursText("25:00〜28:00")).toBe("翌1:00〜翌4:00");
    expect(formatGuestHoursText("28:00")).toBe("翌4:00");
  });
  it("leaves pre-24:00 ranges unchanged and is idempotent", () => {
    expect(formatGuestHourRange(720, 1380)).toBe("12:00〜23:00");
    const once = formatGuestHoursText("25:00〜28:00");
    expect(formatGuestHoursText(once)).toBe(once);
    expect(formatGuestHoursText("翌1:00〜翌4:00")).toBe("翌1:00〜翌4:00");
    // 片側だけ既に「翌」でも、もう片側の30時間制は変換する
    expect(formatGuestHoursText("25:00〜翌4:00")).toBe("翌1:00〜翌4:00");
    expect(formatGuestHoursText("翌1:00〜28:00")).toBe("翌1:00〜翌4:00");
  });
  it("formats instants relative to the business date", () => {
    // 营业日 2026-12-12：12:00 JST = 03:00Z、翌4:00（12/13 04:00 JST）= 12/12 19:00Z
    expect(formatGuestDisplayRange(at("2026-12-12T03:00:00Z"), at("2026-12-12T19:00:00Z"), "2026-12-12")).toBe("12:00〜翌4:00");
    // 开始已过24时：翌1:00（12/13 01:00 JST）= 12/12 16:00Z
    expect(formatGuestDisplayRange(at("2026-12-12T16:00:00Z"), at("2026-12-12T19:00:00Z"), "2026-12-12")).toBe("翌1:00〜翌4:00");
    expect(formatGuestDisplayHourLabel(at("2026-12-12T16:30:00Z"), "2026-12-12")).toBe("翌1:30");
    expect(formatGuestDisplayHourLabel(at("2026-12-12T03:00:00Z"), "2026-12-12")).toBe("12:00");
  });
  it("rejects out-of-range minutes like the raw formatter", () => {
    expect(() => formatGuestHourLabel(1801)).toThrow();
    expect(() => formatGuestHourLabel(-1)).toThrow();
  });
});
