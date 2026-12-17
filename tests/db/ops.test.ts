import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import * as k from "@/server/booking/kernel";
import { createPriceQuote } from "@/server/pricing/repo";
import { approveShift, requestShift } from "@/server/shifts";
import { loadUserById } from "@/server/users";
import { closePool } from "@/server/db";
import type { SessionUser } from "@/server/authz";
import { lookupBooking } from "@/server/guest/booking";
import {
  getLastRetentionRun,
  getRetentionPolicy,
  RetentionError,
  runRetention,
  updateRetentionPolicy,
} from "@/server/ops/retention";
import { AUDIT_PAGE_SIZE, getAuditFilterOptions, searchAuditLogs } from "@/server/ops/audit";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 运维与数据治理（docs/operations.md）：保存期限到期的客人信息匿名化、过期记录清理、
 * 保存期限设置（仅本部、留痕）、审计日志查询（仅本部、只看本法人）。全部虚构数据。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("运维与数据治理", () => {
  let s: SeedResult;
  let pool: Pool;
  let dayNo = 12;
  const u: Record<string, SessionUser> = {};
  let course60: Record<string, string> = {};
  const system: k.Actor = { id: null, role: "system", source: "system" };
  const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));
  const DAY = 86_400_000;
  const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
    (await pool.query(text, params)).rows as T[];

  async function tx<T>(actor: k.Actor, fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await k.setActor(c, actor);
      const r = await fn(c);
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }

  /** 虚构客人的网上仮予約（种子之后的营业日，自己排班） */
  async function hold(phone: string, name: string) {
    const date = addDays(s.startDate, dayNo++);
    await tx(system, async (c) => {
      const r = await requestShift(c, {
        castId: s.castIds.hinata,
        shopId: s.shopIds.komaki,
        startsAt: at(date, "12:00"),
        endsAt: at(date, "20:00"),
        enteredBy: s.userIds["cast.hinata"],
      });
      await approveShift(c, r.shiftId, s.userIds["komaki.manager"]);
    });
    return tx({ id: null, role: "guest", source: "web" }, async (c) => {
      const startsAt = at(date, "14:00");
      const q = await createPriceQuote(c, s.shopIds.komaki, {
        startAt: startsAt,
        courseId: course60.komaki,
        nomination: "main",
        castId: s.castIds.hinata,
      });
      return k.createHold(c, {
        shopId: s.shopIds.komaki,
        castId: s.castIds.hinata,
        startsAt,
        endsAt: new Date(startsAt.getTime() + q.courseMinutes * 60_000),
        channel: "web",
        phone,
        customerName: name,
        note: `${name}です。駐車場ありますか`,
        priceQuoteId: q.id,
      });
    });
  }

  beforeAll(async () => {
    s = await resetTestDatabase(new Date());
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 4, options: "-c TimeZone=Asia/Tokyo" });
    await sql("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
    const rows = await sql<{ slug: string; id: string }>(
      "SELECT s.slug, c.id FROM courses c JOIN shops s ON s.id = c.shop_id WHERE c.minutes = 60",
    );
    course60 = Object.fromEntries(rows.map((r) => [r.slug, r.id]));
    for (const key of ["hq", "finance", "komaki.manager", "komaki.staff"]) u[key] = (await loadUserById(s.userIds[key]))!;
  });
  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("到期的已结束订单：电话/姓名/备注抹掉、凭证作废、自由备注清空；订单与价格保留；进行中的订单不动", async () => {
    const done = await hold("09011112222", "テスト花子");
    const active = await hold("08033334444", "テスト次郎");
    await tx({ id: s.userIds["komaki.staff"], role: "staff", source: "phone" }, async (c) => {
      await k.claim(c, done.bookingId, s.userIds["komaki.staff"]);
      await k.logCall(c, done.bookingId, s.userIds["komaki.staff"], "customer_declined", null, "テスト花子さん、090-1111-2222 に折り返し");
      await k.terminate(c, done.bookingId, "cancelled_by_customer", "客都合");
    });
    const [before] = await sql<{ booking_no: number; guest_pin: string; price_quote_id: string; status: string }>(
      `SELECT booking_no, guest_pin, price_quote_id, status FROM bookings WHERE id = $1`,
      [done.bookingId],
    );
    const cred = { kind: "ref" as const, bookingNo: before.booking_no, pin: before.guest_pin, last4: "2222", clientKey: null };
    expect((await lookupBooking(cred)).ok).toBe(true);

    // 默认 365 天：364 天后还不动，366 天后匿名化
    expect((await runRetention(new Date(Date.now() + 364 * DAY))).bookings_anonymized).toBe(0);
    const r = await runRetention(new Date(Date.now() + 400 * DAY));
    expect(r.bookings_anonymized).toBe(1);

    const [after] = await sql<Record<string, unknown>>(`SELECT * FROM bookings WHERE id = $1`, [done.bookingId]);
    expect(after).toMatchObject({
      customer_phone: "0000000000",
      customer_phone_last4: "0000",
      customer_name: null,
      customer_note: null,
      status: before.status,
      price_quote_id: before.price_quote_id,
    });
    expect(after.pii_anonymized_at).not.toBeNull();
    expect((await lookupBooking(cred)).ok).toBe(false);
    expect((await lookupBooking({ kind: "token", token: done.guestToken! })).ok).toBe(false);
    const [attempt] = await sql<{ note: string | null; result: string }>(
      `SELECT note, result FROM booking_call_attempts WHERE booking_id = $1`,
      [done.bookingId],
    );
    expect(attempt).toEqual({ note: null, result: "customer_declined" });
    // 状态迁移的审计（booking_events）照旧保留
    expect((await sql(`SELECT 1 FROM booking_events WHERE booking_id = $1`, [done.bookingId])).length).toBeGreaterThan(0);

    const [still] = await sql<{ customer_phone: string; pii_anonymized_at: Date | null }>(
      `SELECT customer_phone, pii_anonymized_at FROM bookings WHERE id = $1`,
      [active.bookingId],
    );
    expect(still).toEqual({ customer_phone: "08033334444", pii_anonymized_at: null });

    // 再跑一次不重复处理；结果写审计且不含个人信息
    expect((await runRetention(new Date(Date.now() + 401 * DAY))).bookings_anonymized).toBe(0);
    const last = (await getLastRetentionRun(u.hq))!;
    expect(last.result.bookings_anonymized).toBe(0);
    const runs = await sql<{ detail: object }>(`SELECT detail FROM audit_logs WHERE action = 'retention.run'`);
    expect(JSON.stringify(runs)).not.toMatch(/0901111|テスト花子/);
  });

  it("过期的技术记录清理：查询失败记录、限流记录、过期会话", async () => {
    await sql(`INSERT INTO guest_lookup_failures (booking_no, at) VALUES (1, now() - interval '40 days'), (2, now())`);
    await sql(`INSERT INTO rate_limit_hits (bucket, key, at) VALUES ('login', '\\x00', now() - interval '3 days'), ('login', '\\x01', now())`);
    await sql(
      `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('\\x0a', $1, now() - interval '2 days'), ('\\x0b', $1, now() + interval '1 day')`,
      [s.userIds.hq],
    );
    const r = await runRetention();
    expect(r).toMatchObject({ lookup_failures_deleted: 1, rate_limit_hits_deleted: 1, sessions_deleted: 1 });
    expect((await sql(`SELECT 1 FROM guest_lookup_failures WHERE booking_no = 2`)).length).toBe(1);
    expect((await sql(`SELECT 1 FROM sessions WHERE token_hash = '\\x0b'`)).length).toBe(1);
  });

  it("保存期限设置：本部可改并留痕，财务只读，店长看不到；范围外拒绝", async () => {
    expect(await getRetentionPolicy(u["komaki.manager"])).toBeNull();
    expect(await getRetentionPolicy(u.finance)).toMatchObject({ guestPiiDays: 365, auditLogDays: 1095, lookupFailureDays: 30, updatedAt: null });
    await expect(updateRetentionPolicy(u.finance, { guestPiiDays: 180, auditLogDays: 1095, lookupFailureDays: 30 })).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(updateRetentionPolicy(u.hq, { guestPiiDays: 10, auditLogDays: 1095, lookupFailureDays: 30 })).rejects.toBeInstanceOf(
      RetentionError,
    );
    await updateRetentionPolicy(u.hq, { guestPiiDays: 90, auditLogDays: 730, lookupFailureDays: 14 });
    expect(await getRetentionPolicy(u.hq)).toMatchObject({ guestPiiDays: 90, auditLogDays: 730, lookupFailureDays: 14 });
    const [log] = await sql<{ actor_user_id: string; detail: { before: { guest_pii_days: number }; after: { guest_pii_days: number } } }>(
      `SELECT actor_user_id, detail FROM audit_logs WHERE action = 'retention.policy_update'`,
    );
    expect(log.actor_user_id).toBe(s.userIds.hq);
    expect(log.detail.before.guest_pii_days).toBe(365);
    expect(log.detail.after.guest_pii_days).toBe(90);

    // 缩短到 90 天后，100 天前结束的订单当天就会被处理
    const b = await hold("09055556666", "テスト三郎");
    await tx(system, (c) => k.terminate(c, b.bookingId, "cancelled_by_store", "テスト"));
    expect((await runRetention(new Date(Date.now() + 120 * DAY))).bookings_anonymized).toBe(1);
  });

  it("超期审计日志按设置删除", async () => {
    await sql(`INSERT INTO audit_logs (actor_user_id, action, at) VALUES ($1, 'test.old', now() - interval '800 days'), ($1, 'test.recent', now())`, [
      s.userIds.hq,
    ]);
    const r = await runRetention();
    expect(r.audit_logs_deleted).toBe(1);
    expect((await sql(`SELECT action FROM audit_logs WHERE action LIKE 'test.%'`)).map((x) => x.action)).toEqual(["test.recent"]);
  });

  it("审计日志查询：只给本部；只看本站+法人级记录（演示店不出现）；按操作前缀、操作者筛选；翻页", async () => {
    const today = addDays(s.startDate, 0);
    const range = { from: addDays(today, -1), to: addDays(today, 1), siteShopId: s.shopIds.komaki };
    expect(await searchAuditLogs(u.finance, range)).toBeNull();
    expect(await searchAuditLogs(u["komaki.manager"], range)).toBeNull();
    expect(await getAuditFilterOptions(u.finance)).toBeNull();
    expect(await searchAuditLogs(u.hq, { from: range.to, to: range.from, siteShopId: s.shopIds.komaki })).toBeNull();

    await sql(
      `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id)
       SELECT $1, $2, 'booking.phone_reveal', 'booking', gen_random_uuid()::text FROM generate_series(1, $3)`,
      [s.userIds["komaki.staff"], s.shopIds.komaki, AUDIT_PAGE_SIZE + 5],
    );
    const p1 = (await searchAuditLogs(u.hq, { ...range, action: "booking." }))!;
    expect(p1.rows).toHaveLength(AUDIT_PAGE_SIZE);
    expect(p1.rows.every((r) => r.action === "booking.phone_reveal" && r.shopName === "小牧店")).toBe(true);
    expect(p1.nextBeforeId).not.toBeNull();
    const p2 = (await searchAuditLogs(u.hq, { ...range, action: "booking.", beforeId: p1.nextBeforeId! }))!;
    expect(p2.rows).toHaveLength(5);
    expect(p2.nextBeforeId).toBeNull();

    const byActor = (await searchAuditLogs(u.hq, { ...range, actorUserId: s.userIds.hq }))!;
    expect(byActor.rows.map((r) => r.action)).toContain("retention.policy_update");
    expect(byActor.rows.every((r) => r.actorUserId === s.userIds.hq)).toBe(true);
    // 演示店（岐阜）的审计记录不进本站管理端
    await sql(
      `INSERT INTO audit_logs (actor_user_id, shop_id, action) VALUES ($1, $2, 'booking.phone_reveal')`,
      [s.userIds["gifu.staff"], s.shopIds.gifu],
    );
    const siteOnly = (await searchAuditLogs(u.hq, { ...range, action: "booking." }))!;
    expect(siteOnly.rows.every((r) => r.shopId === s.shopIds.komaki)).toBe(true);
    const options = (await getAuditFilterOptions(u.hq))!;
    expect(options).not.toHaveProperty("shops");
    // LIKE 的通配符按字面处理
    expect((await searchAuditLogs(u.hq, { ...range, action: "%" }))!.rows).toHaveLength(0);
    const sys = (await searchAuditLogs(u.hq, { ...range, action: "retention.run" }))!;
    expect(sys.rows.length).toBeGreaterThan(0);
    expect(sys.rows[0].actorName).toBeNull();
  });
});
