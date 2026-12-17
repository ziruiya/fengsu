/**
 * 最安コースの決定（情报条／情报表／/info の三处同源）。
 * 最低金額が同額で並んだ場合は、分鐘数の長い方を「最安」として表示する
 * （例：60分 10,000円 と期間限定 70分 10,000円 が並ぶ価格簿では 70分 を出す）。
 */
export type CheapestCourseLike = { amountYen: number; minutes: number };

export function cheapestCourse<T extends CheapestCourseLike>(courses: readonly T[]): T | null {
  let best: T | null = null;
  for (const course of courses) {
    if (
      best === null ||
      course.amountYen < best.amountYen ||
      (course.amountYen === best.amountYen && course.minutes > best.minutes)
    ) {
      best = course;
    }
  }
  return best;
}
