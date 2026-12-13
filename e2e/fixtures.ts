import { Pool, type PoolClient } from "pg";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";

/**
 * E2E 专用场景数据：在种子之上，于「种子起始营业日 + 7」（种子班表之外、管理端入单可选的最后一天）
 * 给各用例排互不相交的班次，避免用例之间互相占位。
 */
export const E2E_DAY_OFFSET = 7;

export type E2EState = SeedResult & {
  day: string; // 场景营业日
  ouenDay: string; // §15.6⑤ 用（种子第 6 天，aoi 小牧 12–17 / 名古屋 19–25）
};

export const STATE_FILE = "e2e/.state.json";

export function dbUrl(): string {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL (or TEST_DATABASE_URL) is not set");
  if (!/(e2e|test)/i.test(new URL(url).pathname)) {
    throw new Error("E2E_DATABASE_URL must point to a database whose name contains 'e2e' or 'test'");
  }
  return url;
}

export const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));

/** 各用例的班次（勤務店×女孩×时段）。応援班次由所属店店长一并确认。 */
export const SCENARIO_SHIFTS: { shop: string; cast: string; from: string; to: string; purpose: string }[] = [
  { shop: "komaki", cast: "hinata", from: "12:00", to: "20:00", purpose: "④ 未确认不可派遣 / ⑨ 价格同源" },
  { shop: "komaki", cast: "sakura", from: "12:00", to: "20:00", purpose: "① 网页与电话抢同一区间" },
  { shop: "komaki", cast: "aoi", from: "14:00", to: "18:00", purpose: "§11② 15:30 / §15.6② 17:00 / §15.6④ 14:00（各留 15 分前后缓冲）" },
  { shop: "nagoya", cast: "aoi", from: "20:00", to: "24:00", purpose: "§15.6 ①③ 跨店（応援段）" },
  { shop: "nagoya", cast: "mei", from: "12:00", to: "24:00", purpose: "⑥ 派出后禁约" },
  { shop: "nagoya", cast: "nana", from: "12:00", to: "20:00", purpose: "⑦ 改期失败原单保留 / ⑨" },
  { shop: "gifu", cast: "yui", from: "12:00", to: "20:00", purpose: "⑤ 未接通两种期限切れ / ⑨" },
];

export async function applyScenario(pool: Pool, s: SeedResult): Promise<E2EState> {
  const day = addDays(s.startDate, E2E_DAY_OFFSET);
  const c: PoolClient = await pool.connect();
  try {
    await c.query("BEGIN");
    // 网页仮予約在店员值班时段外不受理；E2E 在任意时刻运行，故把值班时段设为全营业日
    await c.query("UPDATE booking_shop_settings SET staffed_from_minute = 360, staffed_to_minute = 1800");
    for (const sh of SCENARIO_SHIFTS) {
      const home = s.homeShopOf[sh.cast];
      const ouen = home !== sh.shop;
      await c.query(
        `INSERT INTO shifts (shop_id, cast_id, period, status, entered_by, host_approved_by, host_approved_at,
                             home_approved_by, home_approved_at, cast_response, cast_responded_at)
         VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, $6, now(),
                 $7, CASE WHEN $7::uuid IS NULL THEN NULL ELSE now() END,
                 CASE WHEN $8 THEN 'acknowledged' END, CASE WHEN $8 THEN now() END)`,
        [
          s.shopIds[sh.shop],
          s.castIds[sh.cast],
          at(day, sh.from),
          at(day, sh.to),
          s.userIds[`cast.${sh.cast}`],
          s.userIds[`${sh.shop}.manager`],
          ouen ? s.userIds[`${home}.manager`] : null,
          ouen,
        ],
      );
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
  return { ...s, day, ouenDay: addDays(s.startDate, 6) };
}
