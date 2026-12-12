import { query, getPool } from "../db";
import { fromBusinessMinutes, addDays } from "@/lib/time/tokyo";
import { loadEffectivePriceBook } from "../pricing/repo";
import { NOMINATION_CODES, NOMINATION_LABELS, type NominationCode, type PriceBook } from "../pricing/engine";
import { getCastFreeRanges, type FreeRange } from "../dispatch/availability";
import type { ShopScope } from "./ledger";

/**
 * 电话/现场入单与改期画面用的选项：本店当前生效价格簿里的コース/指名/オプション/延長/エリア，
 * 以及该营业日在本店有已生效班次的女孩（含応援）和她们在本店的空档（全连锁一本账算出）。
 */
export type OrderCatalog = {
  book: PriceBook;
  nominations: { code: NominationCode; label: string; amountYen: number }[];
  casts: { castId: string; stageName: string; isOuen: boolean; shifts: { from: Date; to: Date }[]; free: FreeRange[] }[];
};

export async function getOrderCatalog(shop: ShopScope, businessDate: string): Promise<OrderCatalog | null> {
  const book = await loadEffectivePriceBook(getPool(), shop.id, new Date());
  if (!book) return null;
  const dayFrom = fromBusinessMinutes(businessDate, shop.dayCutoffHour * 60);
  const dayTo = fromBusinessMinutes(addDays(businessDate, 1), shop.dayCutoffHour * 60);
  const rows = await query<{ cast_id: string; stage_name: string; is_ouen: boolean; lo: Date; hi: Date }>(
    `SELECT sh.cast_id, c.stage_name, sh.is_ouen, lower(sh.period) AS lo, upper(sh.period) AS hi
       FROM shifts sh JOIN casts c ON c.id = sh.cast_id
      WHERE sh.shop_id = $1 AND sh.status = 'confirmed' AND sh.period && tstzrange($2, $3) AND c.status = 'active'
      ORDER BY c.sort, c.stage_name, lower(sh.period)`,
    [shop.id, dayFrom, dayTo],
  );
  const byCast = new Map<string, OrderCatalog["casts"][number]>();
  for (const r of rows) {
    const c = byCast.get(r.cast_id) ?? { castId: r.cast_id, stageName: r.stage_name, isOuen: r.is_ouen, shifts: [], free: [] };
    c.shifts.push({ from: r.lo, to: r.hi });
    byCast.set(r.cast_id, c);
  }
  const casts = [...byCast.values()];
  await Promise.all(
    casts.map(async (c) => {
      c.free = await getCastFreeRanges(c.castId, shop.id, dayFrom, dayTo);
    }),
  );
  return {
    book,
    nominations: NOMINATION_CODES.filter((code) => book.nominations[code] !== undefined).map((code) => ({
      code,
      label: NOMINATION_LABELS[code],
      amountYen: book.nominations[code] as number,
    })),
    casts,
  };
}
