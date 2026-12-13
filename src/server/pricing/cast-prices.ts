import type { NominationCode, PriceBook } from "./engine";
import type { Queryable } from "./repo";

export type CastPriceOverrides = {
  courses: Record<string, number>;
  nominations: Partial<Record<NominationCode, number>>;
};

/** 只替换价格簿已提供的项目，保留可预约项目与价格簿版本。 */
export function applyCastPrices(book: PriceBook, overrides?: CastPriceOverrides): PriceBook {
  if (!overrides) return book;
  return {
    ...book,
    courses: book.courses.map((course) => ({
      ...course,
      amountYen: overrides.courses[course.courseId] ?? course.amountYen,
    })),
    nominations: Object.fromEntries(
      Object.entries(book.nominations).map(([code, amount]) => [code, overrides.nominations[code as NominationCode] ?? amount]),
    ),
  };
}

export async function loadCastPriceOverrides(db: Queryable, shopId: string, castIds: string[]) {
  const result = new Map<string, CastPriceOverrides>();
  if (!castIds.length) return result;
  const { rows } = await db.query<{ cast_id: string; course_id: string | null; code: NominationCode | null; amount_yen: number }>(
    `SELECT p.cast_id, p.course_id, NULL AS code, p.amount_yen
       FROM cast_course_prices p JOIN courses co ON co.id = p.course_id AND co.shop_id = $1
       JOIN casts c ON c.id = p.cast_id JOIN shops s ON s.id = $1 AND s.corporation_id = c.corporation_id
      WHERE p.cast_id = ANY($2)
      UNION ALL
     SELECT f.cast_id, NULL, f.code, f.amount_yen
       FROM cast_nomination_fees f
       JOIN casts c ON c.id = f.cast_id JOIN shops s ON s.id = $1 AND s.corporation_id = c.corporation_id
      WHERE f.cast_id = ANY($2)`,
    [shopId, castIds],
  );
  for (const row of rows) {
    const overrides = result.get(row.cast_id) ?? { courses: {}, nominations: {} };
    if (row.course_id) overrides.courses[row.course_id] = row.amount_yen;
    if (row.code) overrides.nominations[row.code] = row.amount_yen;
    result.set(row.cast_id, overrides);
  }
  return result;
}
