import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SeedResult } from "@/server/seed";
import { assertDemoTarget, generateDemo, type DemoStats } from "@/server/demo/generate";
import { closePool } from "@/server/db";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/** 演示数据生成器：只追加、不碰种子女孩；走正式约束（不重叠、完成即计提、收款只在完成后）。 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

describe("演示数据的目标库防呆", () => {
  it("测试库、e2e 库、生产库与生产环境一律拒绝", () => {
    expect(() => assertDemoTarget("postgres://x@h:5432/fengsu_test", {})).toThrow(/test/);
    expect(() => assertDemoTarget("postgres://x@h:5432/fengsu_e2e", {})).toThrow(/e2e/);
    expect(() => assertDemoTarget("postgres://x@h:5432/fengsu_prod", {})).toThrow(/prod/);
    expect(() => assertDemoTarget("postgres://x@h:5432/fengsu_dev", { NODE_ENV: "production" })).toThrow(/production/);
    expect(() => assertDemoTarget(undefined, {})).toThrow();
    expect(() => assertDemoTarget("postgres://x@h:5432/fengsu_dev", {})).not.toThrow();
  });
});

d("演示数据生成器", () => {
  let s: SeedResult;
  let pool: Pool;
  let stats: DemoStats;
  const one = async <T,>(sql: string, p: unknown[] = []) => (await pool.query(sql, p)).rows[0] as T;

  beforeAll(async () => {
    s = await resetTestDatabase();
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 2, options: "-c TimeZone=Asia/Tokyo" });
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      stats = await generateDemo(c, s, { castsPerShop: 4, daysBack: 4, daysAhead: 3, seed: 7 });
      await c.query("COMMIT");
    } finally {
      c.release();
    }
  });

  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("只追加：种子女孩没有被挂上任何演示预约，种子账号原样", async () => {
    expect(stats.casts).toBe(12);
    expect(stats.bookings).toBeGreaterThan(20);
    const seedIds = Object.values(s.castIds);
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM bookings WHERE cast_id = ANY($1)`, [seedIds])).n).toBe(0);
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE login_id LIKE 'demo.cast.%'`)).n).toBe(12);
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE login_id = ANY($1)`, [Object.keys(s.userIds)])).n).toBe(
      Object.keys(s.userIds).length,
    );
  });

  it("中日字段齐全，演示班次都有本店店长确认且只在所属店", async () => {
    const r = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM casts WHERE sort >= 100 AND (catch_copy_zh IS NULL OR shop_comment_zh IS NULL)`,
    );
    expect(r.n).toBe(0);
    expect(stats.shifts).toBeGreaterThan(0);
    const bad = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM shifts sh JOIN casts c ON c.id = sh.cast_id
        WHERE c.sort >= 100 AND (sh.host_approved_by IS NULL OR sh.shop_id <> c.home_shop_id)`,
    );
    expect(bad.n).toBe(0);
  });

  it("约束照常：同人不重叠、完成单都有计提、收款只挂在完成单上、状态守卫已恢复", async () => {
    const overlap = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM bookings a JOIN bookings b ON a.cast_id = b.cast_id AND a.id < b.id AND a.occupied && b.occupied
        WHERE booking_status_occupies(a.status) AND booking_status_occupies(b.status)`,
    );
    expect(overlap.n).toBe(0);
    const completed = stats.byStatus.completed ?? 0;
    expect(completed).toBeGreaterThan(0);
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM booking_settlements WHERE entry_kind = 'accrual'`)).n).toBe(completed);
    const stray = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM booking_payments p JOIN bookings b ON b.id = p.booking_id WHERE b.status <> 'completed'`,
    );
    expect(stray.n).toBe(0);
    expect((await one<{ e: string }>(`SELECT tgenabled AS e FROM pg_trigger WHERE tgname = 'bookings_status_guard'`)).e).toBe("O");
    // 历史单的 updated_at 已回填为当时，不会全挤进台账的「本日終了」
    const stale = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM bookings WHERE status = 'completed' AND updated_at <> actual_end_at`,
    );
    expect(stale.n).toBe(0);
  });
});
