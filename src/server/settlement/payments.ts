import type { PoolClient } from "pg";
import { query } from "../db";
import { canAccessSiteShop, type SessionUser } from "../authz";

/**
 * 收款方式汇总与卡手续费（一期：店铺承担，日报里估算）。见 db/migrations/0014_payment_settings.sql。
 * 归属口径与基础日报一致：按预约开始时刻所在的勤務店营业日（30 小时制，店铺 day_cutoff_hour 切日）。
 */

export const PAYMENT_METHODS = ["cash", "card", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

type ShopScope = { id: string; corporationId: string; dayCutoffHour: number };

export type MethodRow = { method: PaymentMethod; receivedYen: number; refundedYen: number; netYen: number; count: number };

export type PaymentSummary = {
  businessDate: string;
  methods: MethodRow[];
  totalNetYen: number;
  cardFeeBp: number;
  /** 卡净额 × 费率，向下取整到円（店铺承担的估算成本） */
  cardFeeYen: number;
  /** 全部净收款 − 卡手续费估算 */
  netAfterFeeYen: number;
};

/** 手续费估算（纯函数）：净额为负（退款多于收款）时按 0 计 */
export function estimateCardFee(cardNetYen: number, feeBp: number): number {
  return cardNetYen <= 0 ? 0 : Math.floor((cardNetYen * feeBp) / 10000);
}

export async function getCardFeeBp(shopId: string): Promise<number> {
  const rows = await query<{ card_fee_bp: number }>(`SELECT card_fee_bp FROM shop_payment_settings WHERE shop_id = $1`, [shopId]);
  return rows[0]?.card_fee_bp ?? 0;
}

/** 某营业日按收款方式汇总（本店 = 勤務店）。无权访问返回 null。 */
export async function getPaymentSummary(viewer: SessionUser, shop: ShopScope, businessDate: string): Promise<PaymentSummary | null> {
  if (!canAccessSiteShop(viewer, shop) || !/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) return null;
  const rows = await query<{ method: PaymentMethod; received: string; refunded: string; cnt: number }>(
    `SELECT p.method,
            coalesce(sum(p.amount_yen) FILTER (WHERE p.kind = 'receive'), 0) AS received,
            coalesce(sum(p.amount_yen) FILTER (WHERE p.kind = 'refund'), 0)  AS refunded,
            count(*) FILTER (WHERE p.kind = 'receive')::int AS cnt
       FROM booking_payments p
       JOIN bookings b ON b.id = p.booking_id
      WHERE p.shop_id = $1 AND b.shop_id = $1
        AND b.starts_at >= ($2::date + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'
        AND b.starts_at <  ($2::date + 1 + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'
      GROUP BY p.method`,
    [shop.id, businessDate, shop.dayCutoffHour],
  );
  const methods: MethodRow[] = PAYMENT_METHODS.map((m) => {
    const r = rows.find((x) => x.method === m);
    const receivedYen = Number(r?.received ?? 0);
    const refundedYen = Number(r?.refunded ?? 0);
    return { method: m, receivedYen, refundedYen, netYen: receivedYen - refundedYen, count: r?.cnt ?? 0 };
  });
  const totalNetYen = methods.reduce((a, m) => a + m.netYen, 0);
  const cardFeeBp = await getCardFeeBp(shop.id);
  const cardFeeYen = estimateCardFee(methods.find((m) => m.method === "card")!.netYen, cardFeeBp);
  return { businessDate, methods, totalNetYen, cardFeeBp, cardFeeYen, netAfterFeeYen: totalNetYen - cardFeeYen };
}

/** 设卡手续费率（万分比）。权限：本店店长或总部。留痕。 */
export async function setCardFeeBp(c: PoolClient, viewer: SessionUser, shop: ShopScope, bp: number): Promise<void> {
  if (!canAccessSiteShop(viewer, shop, ["manager", "hq"])) throw new Error("forbidden");
  if (!Number.isInteger(bp) || bp < 0 || bp > 2000) throw new RangeError("card fee out of range");
  const { rows } = await c.query<{ card_fee_bp: number }>(`SELECT card_fee_bp FROM shop_payment_settings WHERE shop_id = $1`, [shop.id]);
  await c.query(
    `INSERT INTO shop_payment_settings (shop_id, card_fee_bp, updated_by, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (shop_id) DO UPDATE SET card_fee_bp = EXCLUDED.card_fee_bp, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [shop.id, bp, viewer.id],
  );
  await c.query(
    `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
     VALUES ($1, $2::uuid, 'payment_settings.card_fee', 'shop', $2::text, $3)`,
    [viewer.id, shop.id, JSON.stringify({ from: rows[0]?.card_fee_bp ?? 0, to: bp })],
  );
}

/** "3.24" → 324（%→万分比）；最多两位小数 */
export function parsePercentToBp(raw: string): number | null {
  const s = raw.trim().replace(/[％%]/g, "");
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return null;
  const [i, f = ""] = s.split(".");
  return Number(i) * 100 + Number(f.padEnd(2, "0"));
}
