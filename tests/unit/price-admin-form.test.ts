import { describe, expect, it } from "vitest";
import { parseDraftForm, parseLocalTokyo } from "@/app/admin/shops/[shopId]/prices/form";
import { completenessProblems, validateDraftInput, type EditorData } from "@/server/pricing/admin";
import { flashText, problemText } from "@/i18n/messages/prices";

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("价格维护表单解析", () => {
  it("勾选的才出售；全角数字/逗号/円 可输入；空行忽略；指名空栏＝不接受", () => {
    const { input, problems } = parseDraftForm(
      form([
        ["note", " 値上げ "],
        ["admission", "１，０００"],
        ["c_sell_A", "on"],
        ["c_amt_A", "15,000円"],
        ["c_amt_B", "9999"], // 未勾选 → 不出售
        ["n_free", "-1000"],
        ["n_main", "2000"],
        ["n_photo", ""],
        ["o_sell_X", "on"],
        ["o_amt_X", "2000"],
        ["o_inc_X", "120"],
        ["e_min", "30"],
        ["e_amt", "8000"],
        ["e_min", ""],
        ["e_amt", ""],
        ["s_label", "深夜"],
        ["s_day", "all"],
        ["s_from", "24:00"],
        ["s_to", "29:30"],
        ["s_amt", "2000"],
        ["s_label", ""],
        ["s_day", "all"],
        ["s_from", ""],
        ["s_to", ""],
        ["s_amt", ""],
        ["a_sell_Z", "on"],
        ["a_amt_Z", "0"],
      ]),
    );
    expect(problems).toEqual([]);
    expect(input).toEqual({
      note: "値上げ",
      admissionFeeYen: 1000,
      extraCostNote: null,
      courses: [{ courseId: "A", amountYen: 15000 }],
      nominations: [
        { code: "free", amountYen: -1000 },
        { code: "main", amountYen: 2000 },
      ],
      options: [{ optionId: "X", amountYen: 2000, includedFromCourseMinutes: 120 }],
      extensions: [{ minutes: 30, amountYen: 8000 }],
      surcharges: [{ label: "深夜", dayKind: "all", fromMinute: 1440, toMinute: 1770, amountYen: 2000 }],
      areas: [{ areaId: "Z", amountYen: 0 }],
    });
    expect(validateDraftInput(input)).toEqual([]);
  });

  it("非数字与坏时刻报问题", () => {
    const { problems } = parseDraftForm(
      form([
        ["c_sell_A", "on"],
        ["c_amt_A", "abc"],
        ["s_label", "x"],
        ["s_day", "all"],
        ["s_from", "31:00"],
        ["s_to", "32:00"],
        ["s_amt", "1"],
      ]),
    );
    expect(problems).toEqual(expect.arrayContaining(["invalid.number", "invalid.surcharge_range"]));
  });

  it("datetime-local 按东京时间解释", () => {
    expect(parseLocalTokyo("2026-12-13T00:30")?.toISOString()).toBe("2026-12-12T15:30:00.000Z");
    expect(parseLocalTokyo("")).toBeNull();
    expect(() => parseLocalTokyo("2026-12-13")).toThrow();
  });
});

describe("校验与完整性", () => {
  it("フリー可为负数，其他指名不可；延長分钟重复拒绝", () => {
    const base = {
      note: null,
      admissionFeeYen: 0,
      extraCostNote: null,
      courses: [],
      options: [],
      surcharges: [],
      areas: [],
    };
    expect(
      validateDraftInput({ ...base, nominations: [{ code: "free", amountYen: -500 }], extensions: [] }),
    ).toEqual([]);
    expect(
      validateDraftInput({
        ...base,
        nominations: [{ code: "net", amountYen: -500 }],
        extensions: [
          { minutes: 30, amountYen: 1 },
          { minutes: 30, amountYen: 2 },
        ],
      }),
    ).toEqual(expect.arrayContaining(["invalid.nomination_amount", "invalid.duplicate_extension"]));
  });

  it("在售コース未定价、フリー未定价不能发布；停用コース不要求", () => {
    const data = {
      courses: [
        { courseId: "a", name: "60分", minutes: 60, active: true, amountYen: 1000 },
        { courseId: "b", name: "90分", minutes: 90, active: true, amountYen: null },
        { courseId: "c", name: "旧", minutes: 30, active: false, amountYen: null },
      ],
      nominations: { free: null, photo: null, net: null, main: 1000 },
    } as unknown as EditorData;
    const p = completenessProblems(data);
    expect(p).toEqual(["incomplete.course:b", "incomplete.free_nomination"]);
    const names = new Map([["b", "90分"]]);
    expect(problemText("ja", p[0], names)).toContain("90分");
    expect(problemText("zh", p[0], names)).toContain("未定价");
    expect(flashText("zh", "err", "INCOMPLETE|incomplete.course:b,incomplete.free_nomination", names)).toBe(
      "无法发布：套餐「90分」未定价、不指名未定价",
    );
    expect(flashText("ja", "ok", "published|3|2026-12-13 10:00")).toBe("v3 を発行しました（適用開始 2026-12-13 10:00）。");
  });
});
