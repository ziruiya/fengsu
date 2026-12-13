import type { NominationCode, PriceBook } from "./engine";
import type { Queryable } from "./repo";

export type CastPriceOverrides = {
  playItems?: Record<string, number | null>;
  courses: Record<string, number>;
  nominations: Partial<Record<NominationCode, number>>;
};

/** 個別価格を反映し、選択したキャストが対応可能なプレイ項目に絞る。 */
export function applyCastPrices(book: PriceBook, overrides?: CastPriceOverrides): PriceBook {
  return {
    ...book,
    options: book.options.flatMap((option) => {
      if (!option.playItemId) return [option];
      const price = overrides?.playItems?.[option.playItemId];
      if (price === undefined) return [];
      return [price === null ? option : { ...option, amountYen: price, includedFromCourseMinutes: null }];
    }),
    courses: !overrides ? book.courses : book.courses.map((course) => ({
      ...course,
      amountYen: overrides.courses[course.courseId] ?? course.amountYen,
    })),
    nominations: !overrides ? book.nominations : Object.fromEntries(
      Object.entries(book.nominations).map(([code, amount]) => [code, overrides.nominations[code as NominationCode] ?? amount]),
    ),
  };
}

export async function loadCastPriceOverrides(db: Queryable, shopId: string, castIds: string[]) {
  const result = new Map<string, CastPriceOverrides>();
  if (!castIds.length) return result;
  const { rows } = await db.query<{ cast_id: string; course_id: string | null; code: NominationCode | null; play_item_id: string | null; amount_yen: number | null }>(
    `SELECT p.cast_id, p.course_id, NULL AS code, NULL::uuid AS play_item_id, p.amount_yen
       FROM cast_course_prices p JOIN courses co ON co.id = p.course_id AND co.shop_id = $1
       JOIN casts c ON c.id = p.cast_id JOIN shops s ON s.id = $1 AND s.corporation_id = c.corporation_id
      WHERE p.cast_id = ANY($2)
      UNION ALL
     SELECT f.cast_id, NULL, f.code, NULL, f.amount_yen
       FROM cast_nomination_fees f
       JOIN casts c ON c.id = f.cast_id JOIN shops s ON s.id = $1 AND s.corporation_id = c.corporation_id
      WHERE f.cast_id = ANY($2)
      UNION ALL
     SELECT cp.cast_id, NULL, NULL, cp.play_item_id, cp.price_yen
       FROM cast_play_items cp
       JOIN casts c ON c.id = cp.cast_id
       JOIN shops s ON s.id = $1 AND s.corporation_id = c.corporation_id
       JOIN play_items p ON p.id = cp.play_item_id AND p.corporation_id = c.corporation_id
      WHERE cp.cast_id = ANY($2) AND cp.available AND p.active`,
    [shopId, castIds],
  );
  for (const row of rows) {
    const overrides = result.get(row.cast_id) ?? { courses: {}, nominations: {}, playItems: {} };
    if (row.course_id && row.amount_yen !== null) overrides.courses[row.course_id] = row.amount_yen;
    if (row.code && row.amount_yen !== null) overrides.nominations[row.code] = row.amount_yen;
    if (row.play_item_id) (overrides.playItems ??= {})[row.play_item_id] = row.amount_yen;
    result.set(row.cast_id, overrides);
  }
  return result;
}
