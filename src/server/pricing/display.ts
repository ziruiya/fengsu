import { getPool } from "../db";
import { basePrice, NOMINATION_CODES, NOMINATION_LABELS, NOMINATION_LABELS_ZH, type NominationCode, type PriceBook } from "./engine";
import type { Locale } from "@/i18n/config";
import { l10n } from "@/i18n/content";
import { loadEffectivePriceBook } from "./repo";

/**
 * 展示用料金数据。所有金额都由 engine 的 basePrice / 价格簿原值得出，不另行计算——
 * 与下单计价（engine.quote）同源同版本（验收⑨）。
 */

export type PriceListView = {
  version: number;
  priceBookId: string;
  /** コース：フリー时的基本价（含フリー割引） */
  courses: { courseId: string; name: string; minutes: number; amountYen: number }[];
  nominations: { code: NominationCode; label: string; amountYen: number }[];
  options: { name: string; amountYen: number; includedFromCourseMinutes: number | null }[];
  extensions: { minutes: number; amountYen: number }[];
  surcharges: { label: string; dayKind: PriceBook["surcharges"][number]["dayKind"]; fromMinute: number; toMinute: number; amountYen: number }[];
  areaFees: { name: string; amountYen: number }[];
  admissionFeeYen: number;
  extraCostNote: string | null;
};

/** locale：コース・オプション・エリア・時間帯名と注記を按语言取（中文为空回退日文） */
export function toPriceListView(book: PriceBook, locale: Locale = "ja"): PriceListView {
  const nomLabels = locale === "zh" ? NOMINATION_LABELS_ZH : NOMINATION_LABELS;
  return {
    version: book.version,
    priceBookId: book.id,
    courses: book.courses.map((c) => ({
      courseId: c.courseId,
      name: l10n(c.name, c.nameZh, locale),
      minutes: c.minutes,
      amountYen: basePrice(book, { courseId: c.courseId, nomination: "free" }),
    })),
    nominations: NOMINATION_CODES.filter((code) => code !== "free" && book.nominations[code] !== undefined).map(
      (code) => ({ code, label: nomLabels[code], amountYen: book.nominations[code]! }),
    ),
    options: book.options.map((o) => ({
      name: l10n(o.name, o.nameZh, locale),
      amountYen: o.amountYen,
      includedFromCourseMinutes: o.includedFromCourseMinutes,
    })),
    extensions: book.extensions,
    surcharges: book.surcharges.map((x) => ({ ...x, label: l10n(x.label, x.labelZh, locale) })),
    areaFees: book.areaFees.map((a) => ({ name: l10n(a.name, a.nameZh, locale), amountYen: a.amountYen })),
    admissionFeeYen: book.admissionFeeYen,
    extraCostNote: l10n(book.extraCostNote, book.extraCostNoteZh, locale),
  };
}

export type CastPriceTableView = {
  version: number;
  priceBookId: string;
  /** 该女孩的指名种类（不含フリー） */
  nominations: { code: NominationCode; label: string }[];
  rows: { courseId: string; name: string; minutes: number; byNomination: Partial<Record<NominationCode, number>> }[];
};

/** 女孩页：逐コース×指名种类的总额（コース＋指名料＋特別指名料），用 engine.basePrice 计算。 */
export function toCastPriceTable(book: PriceBook, castId: string, locale: Locale = "ja"): CastPriceTableView {
  const nomLabels = locale === "zh" ? NOMINATION_LABELS_ZH : NOMINATION_LABELS;
  const codes = NOMINATION_CODES.filter((c) => c !== "free" && book.nominations[c] !== undefined);
  return {
    version: book.version,
    priceBookId: book.id,
    nominations: codes.map((code) => ({ code, label: nomLabels[code] })),
    rows: book.courses.map((c) => ({
      courseId: c.courseId,
      name: l10n(c.name, c.nameZh, locale),
      minutes: c.minutes,
      byNomination: Object.fromEntries(
        codes.map((code) => [code, basePrice(book, { courseId: c.courseId, nomination: code, castId })]),
      ),
    })),
  };
}

export async function getShopPriceList(shopId: string, at: Date, locale: Locale = "ja"): Promise<PriceListView | null> {
  const book = await loadEffectivePriceBook(getPool(), shopId, at);
  return book ? toPriceListView(book, locale) : null;
}

/** 女孩在某店出勤时的料金表：价格跟勤務店走，特別指名料跟人走。 */
export async function getCastPriceTable(
  shopId: string,
  castId: string,
  at: Date,
  locale: Locale = "ja",
): Promise<CastPriceTableView | null> {
  const book = await loadEffectivePriceBook(getPool(), shopId, at, castId);
  return book ? toCastPriceTable(book, castId, locale) : null;
}
