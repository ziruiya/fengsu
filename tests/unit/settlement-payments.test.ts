import { describe, expect, it } from "vitest";
import { estimateCardFee, parsePercentToBp } from "@/server/settlement/payments";
import { validRange } from "@/server/settlement/backs";

describe("卡手续费", () => {
  it("净额 × 万分比，向下取整到円；净额为负按 0", () => {
    expect(estimateCardFee(16000, 324)).toBe(518);
    expect(estimateCardFee(15999, 324)).toBe(518);
    expect(estimateCardFee(0, 324)).toBe(0);
    expect(estimateCardFee(-500, 324)).toBe(0);
    expect(estimateCardFee(10000, 0)).toBe(0);
  });
  it("百分比文本 → 万分比", () => {
    expect(parsePercentToBp("3.24")).toBe(324);
    expect(parsePercentToBp("3.2")).toBe(320);
    expect(parsePercentToBp(" 5 ")).toBe(500);
    expect(parsePercentToBp("3.24%")).toBe(324);
    expect(parsePercentToBp("０")).toBeNull();
    expect(parsePercentToBp("3.245")).toBeNull();
    expect(parsePercentToBp("-1")).toBeNull();
    expect(parsePercentToBp("")).toBeNull();
    expect(parsePercentToBp("abc")).toBeNull();
  });
});

describe("バック明细期间", () => {
  it("最长一年、起止有序、格式严格", () => {
    expect(validRange("2026-12-01", "2026-12-31")).toBe(true);
    expect(validRange("2026-12-31", "2026-12-01")).toBe(false);
    expect(validRange("2026-01-01", "2027-01-01")).toBe(true);
    expect(validRange("2026-01-01", "2027-01-02")).toBe(false);
    expect(validRange("2026-1-1", "2026-12-01")).toBe(false);
  });
});
