import { businessMinutesOf } from "@/lib/time/tokyo";

/**
 * 计价引擎（纯函数，不碰数据库）。
 *
 * 价格归属（计划书 §15.4）：コース/オプション/指名料/时间带/交通費按「勤務店」的价格簿（PriceBook 即勤務店的版本），
 * 特別指名料跟人走（castFees，全连锁一个价）。
 *
 * 单一数据源（计划书 §0-3、验收⑨）：店铺页/女孩页的展示价与下单计价都调用本文件里的同一组行构造函数，
 * 输入是同一个版本的 PriceBook。展示＝{コース, 指名, 特別指名} 这几行之和；计价＝这几行再加上
 * 时间带、オプション、延長、交通費、入会金。任何一处想「自己算」都是违规。
 *
 * 金额全部为税込整数円。人数倍率乘算后按整数円舍入；总额为负直接报错。
 */

export const ENGINE_VERSION = "pricing-2";

export const NOMINATION_CODES = ["free", "photo", "net", "main"] as const;
export type NominationCode = (typeof NOMINATION_CODES)[number];

/** 默认分类（计划书 §7.2）；§12-4 客户未拍板，定版后只改文案/数据。 */
export const NOMINATION_LABELS: Record<NominationCode, string> = {
  free: "フリー",
  photo: "写真指名",
  net: "ネット指名",
  main: "本指名",
};

/** 中文版（计划书外追加：全站中日双语）。快照行的 labelZh 用它生成。 */
export const NOMINATION_LABELS_ZH: Record<NominationCode, string> = {
  free: "自由（不指名）",
  photo: "照片指名",
  net: "网络指名",
  main: "正式指名",
};

export type DayKind = "all" | "weekday" | "weekend_holiday";

export type PriceBook = {
  id: string;
  shopId: string;
  version: number;
  effectiveFrom: Date;
  /** 店铺营业日切换时刻（判定时间带用） */
  dayCutoffHour: number;
  admissionFeeYen: number;
  partyRates?: Record<number, number>;
  extraCostNote: string | null;
  extraCostNoteZh?: string | null;
  /** nameZh 等 *Zh 字段：中文名，未录入为 null（显示时回退日文） */
  courses: { courseId: string; name: string; nameZh?: string | null; minutes: number; amountYen: number }[];
  nominations: Partial<Record<NominationCode, number>>;
  /**
   * castId → 特別指名料。特別指名料跟人走（计划书 §15.4）：不属于本店价格簿，而是全连锁 cast_special_fees
   * 在同一时刻的生效值，由 repo 装入。同一女孩在哪家店出勤都是同一个价。
   */
  castFees: Record<string, number>;
  options: { optionId: string; playItemId?: string | null; name: string; nameZh?: string | null; amountYen: number; includedFromCourseMinutes: number | null }[];
  extensions: { minutes: number; amountYen: number }[];
  surcharges: { label: string; labelZh?: string | null; dayKind: DayKind; fromMinute: number; toMinute: number; amountYen: number }[];
  areaFees: { dispatchAreaId: string; name: string; nameZh?: string | null; amountYen: number }[];
  /** 祝日（营业日 "YYYY-MM-DD"） */
  holidays: ReadonlySet<string>;
};

export type QuoteInput = {
  startAt: Date;
  courseId: string;
  nomination: NominationCode;
  /** 指名的女孩（全连锁身份）。指名时必填；フリー时可空（派单时才定人，不加特別指名料） */
  castId?: string | null;
  optionIds?: readonly string[];
  extensionMinutes?: number;
  /** 無店舗型派遣时的エリア；店舗型到店为空 */
  dispatchAreaId?: string | null;
  firstVisit?: boolean;
  pointsDiscountYen?: number;
  partySize?: number;
};

export type LineKind =
  | "course"
  | "nomination"
  | "cast_fee"
  | "time_surcharge"
  | "option"
  | "extension"
  | "area_fee"
  | "admission_fee"
  | "points_discount"
  | "coupon_discount";

/** labelZh：中文名（引擎总会填；本字段加入前的旧快照没有，显示时回退 label） */
export type QuoteLine = { kind: LineKind; label: string; labelZh?: string; refId: string | null; amountYen: number };

export type Quote = {
  priceBookId: string;
  priceBookVersion: number;
  engineVersion: string;
  courseMinutes: number;
  partySize: number;
  partyMultiplierBp: number;
  lines: QuoteLine[];
  totalYen: number;
};

export type PricingErrorCode =
  | "COURSE_NOT_PRICED"
  | "NOMINATION_NOT_PRICED"
  | "CAST_REQUIRED"
  | "OPTION_NOT_PRICED"
  | "DUPLICATE_OPTION"
  | "EXTENSION_NOT_PRICED"
  | "AREA_NOT_PRICED"
  | "NEGATIVE_TOTAL"
  | "NO_PRICE_BOOK"
  | "PARTY_SIZE_NOT_PRICED"
  | "COUPON_UNAVAILABLE"
  | "COUPON_NOT_STACKABLE";

export class PricingError extends Error {
  constructor(
    readonly code: PricingErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PricingError";
  }
}

const sum = (lines: QuoteLine[]) => lines.reduce((a, l) => a + l.amountYen, 0);

function findCourse(book: PriceBook, courseId: string) {
  const c = book.courses.find((x) => x.courseId === courseId);
  if (!c) throw new PricingError("COURSE_NOT_PRICED", `course ${courseId} has no price in v${book.version}`);
  return c;
}

/** 基本部分：コース＋指名料＋特別指名料。展示价只由这几行构成。 */
export function baseLines(
  book: PriceBook,
  input: Pick<QuoteInput, "courseId" | "nomination" | "castId">,
): QuoteLine[] {
  const course = findCourse(book, input.courseId);
  const lines: QuoteLine[] = [
    { kind: "course", label: course.name, labelZh: course.nameZh ?? course.name, refId: course.courseId, amountYen: course.amountYen },
  ];

  const nominationFee = book.nominations[input.nomination];
  if (nominationFee === undefined) {
    throw new PricingError("NOMINATION_NOT_PRICED", `nomination ${input.nomination} has no price in v${book.version}`);
  }
  if (input.nomination !== "free" && !input.castId) {
    throw new PricingError("CAST_REQUIRED", "a nominated booking needs castId");
  }
  if (nominationFee !== 0) {
    lines.push({
      kind: "nomination",
      label: NOMINATION_LABELS[input.nomination],
      labelZh: NOMINATION_LABELS_ZH[input.nomination],
      refId: input.nomination,
      amountYen: nominationFee,
    });
  }
  if (input.nomination !== "free" && input.castId) {
    const castFee = book.castFees[input.castId] ?? 0;
    if (castFee > 0) {
      lines.push({ kind: "cast_fee", label: "特別指名料", labelZh: "特别指名费", refId: input.castId, amountYen: castFee });
    }
  }
  return lines;
}

/** 展示用基本价（女孩页/店铺页的料金表）——与 quote() 共用 baseLines。 */
export function basePrice(book: PriceBook, input: Pick<QuoteInput, "courseId" | "nomination" | "castId">): number {
  return sum(baseLines(book, input));
}

function isWeekendOrHoliday(businessDate: string, holidays: ReadonlySet<string>): boolean {
  if (holidays.has(businessDate)) return true;
  const dow = new Date(`${businessDate}T00:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6;
}

export function surchargeLines(book: PriceBook, startAt: Date): QuoteLine[] {
  const { businessDate, minutes } = businessMinutesOf(startAt, book.dayCutoffHour);
  const weekendHoliday = isWeekendOrHoliday(businessDate, book.holidays);
  return book.surcharges
    .filter(
      (s) =>
        minutes >= s.fromMinute &&
        minutes < s.toMinute &&
        (s.dayKind === "all" || (s.dayKind === "weekend_holiday") === weekendHoliday),
    )
    .filter((s) => s.amountYen > 0)
    .map((s) => ({
      kind: "time_surcharge" as const,
      label: s.label,
      labelZh: s.labelZh ?? s.label,
      refId: null,
      amountYen: s.amountYen,
    }));
}

/** 下单计价：服务端用它重算价并写快照（客人端传来的金额一律不信）。 */
export type AppliedCoupon = { id: string; title: string; discountYen: number; stackable: boolean };

export function quote(book: PriceBook, input: QuoteInput, coupons: readonly AppliedCoupon[] = []): Quote {
  const course = findCourse(book, input.courseId);
  const lines: QuoteLine[] = [...baseLines(book, input), ...surchargeLines(book, input.startAt)];

  const partySize = input.partySize ?? 1;
  const partyMultiplierBp = partySize === 1 ? 10_000 : book.partyRates?.[partySize];
  if (!Number.isInteger(partySize) || partyMultiplierBp === undefined) {
    throw new PricingError("PARTY_SIZE_NOT_PRICED", "party size is not priced");
  }
  lines[0].amountYen = Math.round(course.amountYen * partyMultiplierBp / 10_000);

  const optionIds = input.optionIds ?? [];
  if (new Set(optionIds).size !== optionIds.length) {
    throw new PricingError("DUPLICATE_OPTION", "option selected twice");
  }
  for (const id of optionIds) {
    const o = book.options.find((x) => x.optionId === id);
    if (!o) throw new PricingError("OPTION_NOT_PRICED", `option ${id} has no price in v${book.version}`);
    const included = o.includedFromCourseMinutes !== null && course.minutes >= o.includedFromCourseMinutes;
    lines.push({
      kind: "option",
      label: included ? `${o.name}（コース込み）` : o.name,
      labelZh: included ? `${o.nameZh ?? o.name}（含在套餐内）` : (o.nameZh ?? o.name),
      refId: o.optionId,
      amountYen: included ? 0 : o.amountYen,
    });
  }

  const ext = input.extensionMinutes ?? 0;
  if (ext > 0) {
    const e = book.extensions.find((x) => x.minutes === ext);
    if (!e) throw new PricingError("EXTENSION_NOT_PRICED", `extension ${ext}min has no price in v${book.version}`);
    lines.push({ kind: "extension", label: `延長${ext}分`, labelZh: `延长${ext}分钟`, refId: null, amountYen: e.amountYen });
  }

  if (input.dispatchAreaId) {
    const a = book.areaFees.find((x) => x.dispatchAreaId === input.dispatchAreaId);
    if (!a) throw new PricingError("AREA_NOT_PRICED", `area ${input.dispatchAreaId} has no fee in v${book.version}`);
    lines.push({ kind: "area_fee", label: `交通費（${a.name}）`, labelZh: `交通费（${a.nameZh ?? a.name}）`, refId: a.dispatchAreaId, amountYen: a.amountYen });
  }

  if (input.firstVisit && book.admissionFeeYen > 0) {
    lines.push({ kind: "admission_fee", label: "入会金", labelZh: "入会费", refId: null, amountYen: book.admissionFeeYen });
  }

  const discount = input.pointsDiscountYen ?? 0;
  if (coupons.some((c) => !c.stackable) && (coupons.length > 1 || discount > 0)) {
    throw new PricingError("COUPON_NOT_STACKABLE", "coupon cannot be combined");
  }
  for (const coupon of coupons) {
    lines.push({ kind: "coupon_discount", label: coupon.title, refId: coupon.id, amountYen: -coupon.discountYen });
  }
  if (discount > 0) {
    lines.push({ kind: "points_discount", label: "ポイント利用", labelZh: "积分抵扣", refId: null, amountYen: -discount });
  }

  const totalYen = sum(lines);
  if (totalYen < 0) throw new PricingError("NEGATIVE_TOTAL", `total is negative (${totalYen})`);

  return {
    priceBookId: book.id,
    priceBookVersion: book.version,
    engineVersion: ENGINE_VERSION,
    courseMinutes: course.minutes,
    partySize,
    partyMultiplierBp,
    lines,
    totalYen,
  };
}
