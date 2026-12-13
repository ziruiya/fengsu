import { describe, expect, it } from "vitest";
import { applyCastPrices } from "@/server/pricing/cast-prices";
import { basePrice, PricingError, quote, type PriceBook } from "@/server/pricing/engine";
import { fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";

const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));

const book: PriceBook = {
  id: "book-1",
  shopId: "shop-1",
  version: 3,
  effectiveFrom: new Date("2026-01-01T00:00:00Z"),
  dayCutoffHour: 6,
  admissionFeeYen: 1000,
  extraCostNote: null,
  courses: [
    { courseId: "c60", name: "60分", minutes: 60, amountYen: 15000 },
    { courseId: "c120", name: "120分", minutes: 120, amountYen: 27000 },
  ],
  nominations: { free: -1000, photo: 1000, net: 500, main: 2000 },
  castFees: { star: 3000 },
  options: [
    { optionId: "cos", name: "コスプレ", amountYen: 1000, includedFromCourseMinutes: null },
    { optionId: "aroma", name: "アロマ", amountYen: 2000, includedFromCourseMinutes: 120 },
  ],
  extensions: [{ minutes: 30, amountYen: 8000 }],
  surcharges: [
    { label: "深夜", dayKind: "all", fromMinute: parseHourLabel("24:00"), toMinute: parseHourLabel("29:30"), amountYen: 2000 },
    { label: "土日祝", dayKind: "weekend_holiday", fromMinute: 0, toMinute: 1800, amountYen: 1000 },
    { label: "平日昼", dayKind: "weekday", fromMinute: parseHourLabel("12:00"), toMinute: parseHourLabel("15:00"), amountYen: 500 },
  ],
  areaFees: [{ dispatchAreaId: "far", name: "遠方", amountYen: 2000 }],
  holidays: new Set(["2026-12-23"]),
};

// 2026-12-14 = 月曜, 2026-12-12 = 土曜, 2026-12-23 = 祝日（fixture）
const MON_16 = at("2026-12-14", "16:00");

describe("计价引擎 quote", () => {
  it("フリー：コース＋フリー割引，不加特別指名料", () => {
    const q = quote(book, { startAt: MON_16, courseId: "c60", nomination: "free", castId: "star" });
    expect(q.totalYen).toBe(14000);
    expect(q.lines.map((l) => l.kind)).toEqual(["course", "nomination"]);
    expect(q.priceBookVersion).toBe(3);
  });

  it("本指名：コース＋指名料＋特別指名料", () => {
    const q = quote(book, { startAt: MON_16, courseId: "c60", nomination: "main", castId: "star" });
    expect(q.totalYen).toBe(15000 + 2000 + 3000);
    expect(q.lines.find((l) => l.kind === "cast_fee")?.amountYen).toBe(3000);
  });

  it("个别价格优先，空缺回落店铺价格，0 円也是有效上写", () => {
    const castBook = applyCastPrices(book, { courses: { c60: 17000 }, nominations: { main: 0, photo: 1200 } });
    const input = { startAt: MON_16, courseId: "c60", nomination: "photo" as const, castId: "star" };
    expect(quote(castBook, input).lines.map(({ kind, amountYen }) => [kind, amountYen])).toEqual([
      ["course", 17000], ["nomination", 1200], ["cast_fee", 3000],
    ]);
    expect(quote(castBook, { ...input, courseId: "c120", nomination: "net" }).totalYen).toBe(27000 + 500 + 3000);
    expect(quote(castBook, { ...input, nomination: "main" }).totalYen).toBe(17000 + 3000);
    expect(quote(book, input).totalYen).toBe(15000 + 1000 + 3000);
  });

  it("只保留可接的关联选项，并按个别价格、门店价格顺序报价", () => {
    const linkedBook = {
      ...book,
      options: [
        { ...book.options[0], playItemId: "costume" },
        { ...book.options[1], playItemId: "aromatherapy" },
        { ...book.options[0], optionId: "legacy" },
      ],
    };
    const forCast = (playItems: Record<string, number | null>) =>
      applyCastPrices(linkedBook, { courses: {}, nominations: {}, playItems });
    const input = { startAt: MON_16, courseId: "c120", nomination: "free" as const, optionIds: ["aroma"] };
    const optionAmount = (prices: PriceBook) => quote(prices, input).lines.find((line) => line.kind === "option")?.amountYen;

    expect(forCast({}).options.map((option) => option.optionId)).toEqual(["legacy"]);
    expect(applyCastPrices(linkedBook).options.map((option) => option.optionId)).toEqual(["legacy"]);
    expect(() => quote(forCast({}), input)).toThrow(expect.objectContaining({ code: "OPTION_NOT_PRICED" }));
    expect(forCast({ aromatherapy: null }).options[0].amountYen).toBe(2000);
    expect(optionAmount(forCast({ aromatherapy: null }))).toBe(0);
    expect(optionAmount(forCast({ aromatherapy: 800 }))).toBe(800);
    expect(optionAmount(forCast({ aromatherapy: 0 }))).toBe(0);
  });

  it("指名无女孩 → CAST_REQUIRED", () => {
    expect(() => quote(book, { startAt: MON_16, courseId: "c60", nomination: "net" })).toThrow(
      expect.objectContaining({ code: "CAST_REQUIRED" }),
    );
  });

  it("未定价コース/オプション/延長/エリア 都拒绝，不静默按 0 円", () => {
    const base = { startAt: MON_16, courseId: "c60", nomination: "free" as const };
    for (const [input, code] of [
      [{ ...base, courseId: "nope" }, "COURSE_NOT_PRICED"],
      [{ ...base, optionIds: ["nope"] }, "OPTION_NOT_PRICED"],
      [{ ...base, optionIds: ["cos", "cos"] }, "DUPLICATE_OPTION"],
      [{ ...base, extensionMinutes: 15 }, "EXTENSION_NOT_PRICED"],
      [{ ...base, dispatchAreaId: "nope" }, "AREA_NOT_PRICED"],
    ] as const) {
      expect(() => quote(book, input)).toThrow(PricingError);
      expect(() => quote(book, input)).toThrow(expect.objectContaining({ code }));
    }
  });

  it("オプション：コース连动包含（120 分以上アロマ無料）", () => {
    const short = quote(book, { startAt: MON_16, courseId: "c60", nomination: "free", optionIds: ["aroma", "cos"] });
    const long = quote(book, { startAt: MON_16, courseId: "c120", nomination: "free", optionIds: ["aroma", "cos"] });
    expect(short.totalYen).toBe(14000 + 2000 + 1000);
    expect(long.totalYen).toBe(26000 + 0 + 1000);
    expect(long.lines.find((l) => l.refId === "aroma")?.label).toContain("コース込み");
  });

  it("延長・交通費・入会金（初回申报时）", () => {
    const q = quote(book, {
      startAt: MON_16,
      courseId: "c60",
      nomination: "free",
      extensionMinutes: 30,
      dispatchAreaId: "far",
      firstVisit: true,
    });
    expect(q.totalYen).toBe(14000 + 8000 + 2000 + 1000);
  });

  it("时间带：按营业日 30 小时制判定（翌 3:00 = 27:00 属深夜，且仍按前一营业日判平日）", () => {
    const q = quote(book, { startAt: at("2026-12-14", "27:00"), courseId: "c60", nomination: "free" });
    expect(q.lines.filter((l) => l.kind === "time_surcharge").map((l) => l.label)).toEqual(["深夜"]);
    expect(q.totalYen).toBe(14000 + 2000);
  });

  it("时间带：平日 / 土日 / 祝日", () => {
    const labels = (d: Date) =>
      quote(book, { startAt: d, courseId: "c60", nomination: "free" })
        .lines.filter((l) => l.kind === "time_surcharge")
        .map((l) => l.label);
    expect(labels(at("2026-12-14", "13:00"))).toEqual(["平日昼"]);
    expect(labels(at("2026-12-12", "13:00"))).toEqual(["土日祝"]);
    expect(labels(at("2026-12-23", "13:00"))).toEqual(["土日祝"]);
    // 土曜营业日的 25:00（日历上已是周日凌晨）仍按土曜营业日
    expect(labels(at("2026-12-12", "25:00"))).toEqual(["深夜", "土日祝"]);
    // [from, to) 右开：15:00 起不再是平日昼
    expect(labels(at("2026-12-14", "15:00"))).toEqual([]);
  });

  it("フリー割引大于コース价 → NEGATIVE_TOTAL", () => {
    const cheap: PriceBook = { ...book, courses: [{ courseId: "c0", name: "0", minutes: 10, amountYen: 500 }] };
    expect(() => quote(cheap, { startAt: MON_16, courseId: "c0", nomination: "free" })).toThrow(
      expect.objectContaining({ code: "NEGATIVE_TOTAL" }),
    );
  });

  it("可并用券先抵扣，积分行排在券后，合计包含两项抵扣", () => {
    const q = quote(book, { startAt: MON_16, courseId: "c60", nomination: "free", pointsDiscountYen: 300 },
      [{ id: "coupon-1", title: "割引券", discountYen: 1000, stackable: true }]);
    expect(q.lines.map(({ kind, amountYen }) => [kind, amountYen])).toEqual([
      ["course", 15000], ["nomination", -1000], ["coupon_discount", -1000], ["points_discount", -300],
    ]);
    expect(q.totalYen).toBe(12700);
  });

  it("积分抵扣额为 0 円时不生成抵扣行", () => {
    const q = quote(book, { startAt: MON_16, courseId: "c60", nomination: "free", pointsDiscountYen: 0 });
    expect(q.lines.map((line) => line.kind)).toEqual(["course", "nomination"]);
    expect(q.totalYen).toBe(14000);
  });

  it("展示用 basePrice 与 quote 的基本部分一致（同一组行构造）", () => {
    for (const c of book.courses) {
      for (const nomination of ["free", "photo", "net", "main"] as const) {
        const input = { courseId: c.courseId, nomination, castId: "star" };
        expect(basePrice(book, input)).toBe(quote(book, { ...input, startAt: at("2026-12-14", "16:00") }).totalYen);
      }
    }
  });
});
