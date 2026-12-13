import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import { generateDemo } from "@/server/demo/generate";
import { closePool } from "@/server/db";
import { loadUserById } from "@/server/users";
import { getLedger, TERMINAL_STATUSES, type ShopScope } from "@/server/admin/ledger";
import type { SessionUser } from "@/server/authz";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 台账「精算待ち」的增量登记（0017 booking_unsettled）：
 * 触发器在完成、收款（含返金）、换报价时都跟着变；getLedger 的结果与旧口径（每次现算收款状态）逐行一致。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const DAY = `($2::date + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'`;
const NEXT = `($2::date + 1 + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'`;
/** 旧口径（0017 之前 getLedger 的 WHERE），作对照 */
const REFERENCE = `
  SELECT b.id FROM bookings b JOIN booking_payment_summary ps ON ps.booking_id = b.id
   LEFT JOIN booking_call_tasks t ON t.booking_id = b.id
   WHERE b.shop_id = $1 AND (
         b.status IN ('hold_awaiting_call', 'calling', 'dispatched', 'in_service')
      OR (b.status = 'confirmed')
      OR (b.status = 'completed' AND (ps.state <> 'paid' OR b.updated_at >= ${DAY}))
      OR (b.status::text = ANY($4::text[]) AND b.updated_at >= ${DAY} AND b.updated_at < ${NEXT}))
   ORDER BY coalesce(t.deadline_at, b.starts_at), b.starts_at, b.booking_no`;

d("台账精算待ち的增量登记", () => {
  let s: SeedResult;
  let pool: Pool;
  let hq: SessionUser;
  const scopes: ShopScope[] = [];
  const sql = async <T = Record<string, unknown>>(text: string, p: unknown[] = []) => (await pool.query(text, p)).rows as T[];
  const isUnsettled = async (id: string) => (await sql(`SELECT 1 FROM booking_unsettled WHERE booking_id = $1`, [id])).length === 1;
  const pay = (id: string, kind: "receive" | "refund", yen: number) =>
    sql(
      `INSERT INTO booking_payments (booking_id, shop_id, kind, method, amount_yen, note, recorded_by)
       SELECT id, shop_id, $2, 'cash', $3, CASE WHEN $2 = 'refund' THEN 'テスト' END, $4 FROM bookings WHERE id = $1`,
      [id, kind, yen, s.userIds.hq],
    );

  beforeAll(async () => {
    s = await resetTestDatabase();
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 2, options: "-c TimeZone=Asia/Tokyo" });
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await generateDemo(c, s, { castsPerShop: 4, daysBack: 6, daysAhead: 2, seed: 11, historyBlocks: 2 });
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    hq = (await loadUserById(s.userIds.hq))!;
    for (const r of await sql<{ id: string; corporation_id: string; day_cutoff_hour: number }>(
      `SELECT id, corporation_id, day_cutoff_hour FROM shops ORDER BY slug`,
    )) {
      scopes.push({ id: r.id, corporationId: r.corporation_id, dayCutoffHour: r.day_cutoff_hour });
    }
  });

  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("登记表 = 对応完了且收款状态≠paid（含 unpaid/partial/over/refunded）", async () => {
    const [{ n }] = await sql<{ n: number }>(
      `SELECT count(*)::int AS n FROM (
         (SELECT b.id FROM bookings b JOIN booking_payment_summary ps ON ps.booking_id = b.id
           WHERE b.status = 'completed' AND ps.state <> 'paid'
          EXCEPT SELECT booking_id FROM booking_unsettled)
         UNION ALL
         (SELECT booking_id FROM booking_unsettled
          EXCEPT SELECT b.id FROM bookings b JOIN booking_payment_summary ps ON ps.booking_id = b.id
           WHERE b.status = 'completed' AND ps.state <> 'paid')) x`,
    );
    expect(n).toBe(0);
    expect((await sql(`SELECT 1 FROM booking_unsettled`)).length).toBeGreaterThan(0);
  });

  it("触发器：收清移出、返金（含全额返金）与过收移回、改报价后按新总额重判", async () => {
    const [b] = await sql<{ id: string; total: number }>(
      `SELECT b.id, q.total_yen AS total FROM booking_unsettled u JOIN bookings b ON b.id = u.booking_id
         JOIN booking_payment_summary ps ON ps.booking_id = b.id JOIN price_quotes q ON q.id = b.price_quote_id
        WHERE ps.state = 'unpaid' LIMIT 1`,
    );
    await pay(b.id, "receive", b.total - 1000);
    expect(await isUnsettled(b.id)).toBe(true); // partial
    await pay(b.id, "receive", 1000);
    expect(await isUnsettled(b.id)).toBe(false); // paid
    await pay(b.id, "refund", 500);
    expect(await isUnsettled(b.id)).toBe(true); // partial（返金）
    await pay(b.id, "receive", 1500);
    expect(await isUnsettled(b.id)).toBe(true); // over
    await pay(b.id, "refund", b.total + 1000);
    expect(await isUnsettled(b.id)).toBe(true); // refunded（全额返金）

    // 改报价：同一单换成总额等于已收净额的报价 → paid → 移出
    const [paid] = await sql<{ id: string; q: string; shop: string; total: number }>(
      `SELECT b.id, b.price_quote_id AS q, b.shop_id AS shop, q.total_yen AS total FROM bookings b
         JOIN booking_payment_summary ps ON ps.booking_id = b.id JOIN price_quotes q ON q.id = b.price_quote_id
        WHERE b.status = 'completed' AND ps.state = 'paid' LIMIT 1`,
    );
    const [nq] = await sql<{ id: string }>(
      `INSERT INTO price_quotes
         SELECT (jsonb_populate_record(NULL::price_quotes, to_jsonb(q) || jsonb_build_object('id', gen_random_uuid(), 'total_yen', q.total_yen + 2000))).*
           FROM price_quotes q WHERE q.id = $1 RETURNING id`,
      [paid.q],
    );
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT fs_set_actor(NULL, 'system', 'system')");
      await c.query(`UPDATE bookings SET price_quote_id = $2 WHERE id = $1`, [paid.id, nq.id]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    expect(await isUnsettled(paid.id)).toBe(true); // 总额变大 → partial
    await pay(paid.id, "receive", 2000);
    expect(await isUnsettled(paid.id)).toBe(false);
  });

  it("getLedger 与旧口径逐行一致（各店 × 今天/昨天/一周前/未来）", async () => {
    const today = (await sql<{ d: string }>(`SELECT to_char(now() AT TIME ZONE 'Asia/Tokyo' - interval '6 hours', 'YYYY-MM-DD') AS d`))[0].d;
    for (const scope of scopes) {
      for (const date of [today, addDays(today, -1), addDays(today, -7), addDays(today, 1)]) {
        const want = (await sql<{ id: string }>(REFERENCE, [scope.id, date, scope.dayCutoffHour, TERMINAL_STATUSES])).map((r) => r.id);
        const cols = (await getLedger(hq, scope, date))!;
        const got = new Set(Object.values(cols).flat().map((r) => r.id));
        expect(got.size).toBe(want.length);
        for (const id of want) expect(got.has(id)).toBe(true);
      }
    }
  });
});
