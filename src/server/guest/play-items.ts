import { getPool } from "../db";
import { findEffectiveBookId } from "../pricing/repo";

export async function getPublicCastPlayItems(castId: string, shopId: string, at: Date) {
  const db = getPool();
  const bookId = await findEffectiveBookId(db, shopId, at);
  const { rows } = await db.query<{ id: string; name: string; name_zh: string | null; price_yen: number | null }>(
    `SELECT p.id, p.name, p.name_zh, COALESCE(cp.price_yen, fallback.amount_yen) AS price_yen
       FROM casts c
       JOIN shops s ON s.id = $2 AND s.corporation_id = c.corporation_id
       JOIN cast_play_items cp ON cp.cast_id = c.id AND cp.available
       JOIN play_items p ON p.id = cp.play_item_id AND p.corporation_id = c.corporation_id AND p.active
       LEFT JOIN LATERAL (
         SELECT po.amount_yen
           FROM options o JOIN price_book_options po ON po.option_id = o.id AND po.price_book_id = $3
          WHERE o.play_item_id = p.id AND o.shop_id = s.id AND o.active
          ORDER BY o.sort, o.name, o.id LIMIT 1
       ) fallback ON cp.price_yen IS NULL
      WHERE c.id = $1 AND c.status = 'active' AND c.profile_public
      ORDER BY p.sort, p.name, p.id`,
    [castId, shopId, bookId],
  );
  return rows;
}
