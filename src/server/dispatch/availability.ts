import { query } from "../db";

export type FreeRange = { from: Date; to: Date };

/**
 * 某女孩在某店、某区间内没被占用的出勤时间（全连锁一本账，见 0006 cast_free_ranges）：
 * 本店已生效班次 − 她在所有店的占用区间（含缓冲） − 请假停工。
 * 给客人端时间表/管理端看板用；能否真正下单以内核事务内的重验为准。
 */
export async function getCastFreeRanges(castId: string, shopId: string, from: Date, to: Date): Promise<FreeRange[]> {
  const rows = await query<{ lo: Date; hi: Date }>(
    `SELECT lower(r) AS lo, upper(r) AS hi
       FROM unnest(cast_free_ranges($1, $2, tstzrange($3, $4, '[)'))) AS r
      ORDER BY lower(r)`,
    [castId, shopId, from, to],
  );
  return rows.map((r) => ({ from: r.lo, to: r.hi }));
}
