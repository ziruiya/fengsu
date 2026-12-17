import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import { DEFAULT_CONTRACT_RULES } from "@/server/seed";
import * as k from "@/server/booking/kernel";
import { approveShift, requestShift } from "@/server/shifts";
import { loadUserById } from "@/server/users";
import { closePool, withTransaction } from "@/server/db";
import type { SessionUser } from "@/server/authz";
import type { ShopScope } from "@/server/admin/ledger";
import {
  createPhoneOrder,
  dispatchBooking,
  previewQuote,
  recordPayment,
  startBookingService,
} from "@/server/admin/operations";
import { getCardFeeBp, getPaymentSummary, setCardFeeBp } from "@/server/settlement/payments";
import { exportBacksCsv, listCastBackSummary, recomputePendingBacks } from "@/server/settlement/backs";
import { correctBackAccrual, listBackReviews, transitionBackReview } from "@/server/settlement/back-reviews";
import { addCastContract, getCastBackStatement } from "@/server/settlement/statement";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 收款方式汇总・卡手续费・按女孩バック明细（src/server/settlement/）。
 * 只用种子范围之后的营业日，自己排班。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const ALL_READBACK = { time: true, course: true, total: true, cancelPolicy: true };

d("收款汇总与バック明细", () => {
  let s: SeedResult;
  let pool: Pool;
  let dayNo = 40;
  const nextDate = () => addDays(s.startDate, dayNo++);
  const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));
  const system: k.Actor = { id: null, role: "system", source: "system" };
  const users: Record<string, SessionUser> = {};
  const scopes: Record<string, ShopScope> = {};
  let course60: Record<string, string> = {};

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
  const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
    (await pool.query(text, params)).rows as T[];

  async function scheduleShift(shop: string, castId: string, date: string, from: string, to: string) {
    await tx(system, async (c) => {
      const r = await requestShift(c, {
        castId,
        shopId: s.shopIds[shop],
        startsAt: at(date, from),
        endsAt: at(date, to),
        enteredBy: s.userIds[`${shop}.manager`],
      });
      await approveShift(c, r.shiftId, s.userIds[`${shop}.manager`]);
    });
  }

  /** 电话入单 → 派遣 → 开始 → 完成（完成时数据库自动计提） */
  async function completedOrder(shop: string, castId: string, date: string, from: string) {
    const u = users[`${shop}.staff`];
    const dr = {
      castId,
      startsAt: at(date, from),
      courseId: course60[shop],
      nomination: "main" as const,
      optionIds: [],
      extensionMinutes: 0,
      dispatchAreaId: null,
      firstVisit: false,
    };
    const q = await previewQuote(pool, s.shopIds[shop], dr);
    const r = await createPhoneOrder(u, scopes[shop], {
      venue: { kind: "hotel", name: "架空ホテル" },
      ...dr,
      channel: "phone",
      phone: "07011110000",
      customerName: null,
      note: null,
      readback: ALL_READBACK,
      expectedTotalYen: q.totalYen,
    });
    await dispatchBooking(u, scopes[shop], r.bookingId);
    await startBookingService(u, scopes[shop], r.bookingId);
    await tx({ id: u.id, role: "staff", source: "phone" }, (c) =>
      k.complete(c, r.bookingId, new Date(dr.startsAt.getTime() + 60 * 60_000)),
    );
    return { bookingId: r.bookingId, totalYen: r.totalYen };
  }

  beforeAll(async () => {
    s = await resetTestDatabase();
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 10, options: "-c TimeZone=Asia/Tokyo" });
    for (const login of ["komaki.staff", "komaki.manager", "nagoya.staff", "nagoya.manager", "gifu.staff", "gifu.manager", "hq", "finance"]) {
      users[login] = (await loadUserById(s.userIds[login]))!;
    }
    const shops = await sql<{ id: string; slug: string; corporation_id: string; day_cutoff_hour: number }>(
      "SELECT id, slug, corporation_id, day_cutoff_hour FROM shops",
    );
    for (const sh of shops) scopes[sh.slug] = { id: sh.id, corporationId: sh.corporation_id, dayCutoffHour: sh.day_cutoff_hour };
    const rows = await sql<{ slug: string; id: string }>(
      `SELECT DISTINCT ON (s.slug) s.slug, c.id FROM courses c JOIN shops s ON s.id = c.shop_id ORDER BY s.slug, c.minutes`,
    );
    course60 = Object.fromEntries(rows.map((r) => [r.slug, r.id]));
    await sql("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
    // 复核按月归集，各场景分隔在不同月份。用店铺配置放宽测试预约窗口。
    await sql("UPDATE booking_shop_settings SET advance_booking_days = 365 WHERE shop_id = $1", [s.shopIds.nagoya]);
  });

  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("按收款方式汇总（勤務店营业日），卡手续费按店估算、向下取整", async () => {
    const date = nextDate();
    await scheduleShift("nagoya", s.castIds.saki, date, "14:00", "26:00");
    await scheduleShift("nagoya", s.castIds.mei, date, "14:00", "26:00");
    const a = await completedOrder("nagoya", s.castIds.saki, date, "15:00");
    const b = await completedOrder("nagoya", s.castIds.mei, date, "15:00");
    const u = users["nagoya.staff"];
    await recordPayment(u, scopes.nagoya, a.bookingId, { kind: "receive", method: "cash", amountYen: a.totalYen, note: null });
    await recordPayment(u, scopes.nagoya, b.bookingId, { kind: "receive", method: "card", amountYen: b.totalYen, note: null });
    await recordPayment(u, scopes.nagoya, b.bookingId, { kind: "refund", method: "card", amountYen: 1000, note: "テスト返金" });

    // 未设定：费率 0
    let p = (await getPaymentSummary(u, scopes.nagoya, date))!;
    const card = p.methods.find((m) => m.method === "card")!;
    expect(p.methods.find((m) => m.method === "cash")).toMatchObject({ receivedYen: a.totalYen, netYen: a.totalYen, count: 1 });
    expect(card).toMatchObject({ receivedYen: b.totalYen, refundedYen: 1000, netYen: b.totalYen - 1000, count: 1 });
    expect(p.totalNetYen).toBe(a.totalYen + b.totalYen - 1000);
    expect(p.cardFeeYen).toBe(0);

    // 店员不能设；店长可以（单店全局）
    await expect(withTransaction((c) => setCardFeeBp(c, u, scopes.nagoya, 324))).rejects.toThrow("forbidden");
    await expect(withTransaction((c) => setCardFeeBp(c, users["komaki.staff"], scopes.nagoya, 324))).rejects.toThrow("forbidden");
    await expect(withTransaction((c) => setCardFeeBp(c, users["nagoya.manager"], scopes.nagoya, 2001))).rejects.toThrow(RangeError);
    await withTransaction((c) => setCardFeeBp(c, users["nagoya.manager"], scopes.nagoya, 324));
    expect(await getCardFeeBp(s.shopIds.nagoya)).toBe(324);
    expect(await getCardFeeBp(s.shopIds.komaki)).toBe(0); // 按店隔离
    const audit = await sql<{ detail: { from: number; to: number } }>(
      "SELECT detail FROM audit_logs WHERE action = 'payment_settings.card_fee' AND shop_id = $1",
      [s.shopIds.nagoya],
    );
    expect(audit.at(-1)?.detail).toEqual({ from: 0, to: 324 });

    p = (await getPaymentSummary(u, scopes.nagoya, date))!;
    expect(p.cardFeeYen).toBe(Math.floor(((b.totalYen - 1000) * 324) / 10000));
    expect(p.netAfterFeeYen).toBe(p.totalNetYen - p.cardFeeYen);

    // 本站（小牧）汇总不含名古屋这笔；他法人范围 → null
    const komaki = (await getPaymentSummary(users["komaki.manager"], scopes.komaki, date))!;
    expect(komaki.totalNetYen).toBe(0);
    expect(await getPaymentSummary(users["komaki.manager"], { ...scopes.nagoya, corporationId: "00000000-0000-0000-0000-000000000000" }, date)).toBeNull();
  });

  it("バック明细：只汇总本站分录（演示店不出现）；汇总与计提一致；CSV 只给经理并留痕", async () => {
    const date = nextDate();
    await scheduleShift("komaki", s.castIds.hinata, date, "14:00", "26:00");
    const a = await completedOrder("komaki", s.castIds.hinata, date, "15:00");
    const b = await completedOrder("komaki", s.castIds.hinata, date, "17:00");

    expect(await listCastBackSummary(users["komaki.manager"], s.shopIds.komaki, date, date)).toMatchObject([{ castId: s.castIds.hinata, bookings: 2 }]);
    expect(await listCastBackSummary(users["komaki.staff"], s.shopIds.komaki, date, date)).toMatchObject([{ castId: s.castIds.hinata, bookings: 2 }]);
    // 角色单店全局：原演示店账号也能看本站汇总；但以演示店为范围时本站分录不出现
    expect(await listCastBackSummary(users["nagoya.staff"], s.shopIds.komaki, date, date)).toMatchObject([{ castId: s.castIds.hinata, bookings: 2 }]);
    expect(await listCastBackSummary(users.hq, s.shopIds.nagoya, date, date)).toEqual([]);
    expect(await listCastBackSummary(users.hq, s.shopIds.komaki, date, "bad")).toBeNull();
    expect(await listCastBackSummary(users.hq, s.shopIds.komaki, date, addDays(date, 400))).toBeNull();

    const rows = (await listCastBackSummary(users.hq, s.shopIds.komaki, date, date))!;
    const h = rows.find((r) => r.castId === s.castIds.hinata)!;
    const st = await sql<{ back: string }>(
      "SELECT sum(back_yen)::bigint AS back FROM booking_settlements WHERE booking_id = ANY($1)",
      [[a.bookingId, b.bookingId]],
    );
    expect(h).toMatchObject({ bookings: 2, revenueYen: a.totalYen + b.totalYen, pending: 0 });
    expect(h.backYen).toBe(Number(st[0].back));
    expect(h.backYen).toBeGreaterThan(0);

    expect(await exportBacksCsv(users.hq, s.shopIds.komaki, date, date, "ja")).toBeNull();
    // CSV 转义与公式注入防护：以 = 开头的艺名加 ' 前缀并整体引号转义
    await sql(`UPDATE casts SET stage_name = '=HYPERLINK("x")' WHERE id = $1`, [s.castIds.hinata]);
    const csv = (await exportBacksCsv(users.finance, s.shopIds.komaki, date, date, "ja"))!;
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(`${s.castIds.hinata},`);
    expect(csv.split("\r\n")[1]).toBe("cast_id,stage_name,bookings,revenue_yen,back_yen,pending");
    const logs = await sql("SELECT 1 FROM audit_logs WHERE action = 'report.backs.export' AND actor_user_id = $1", [s.userIds.finance]);
    expect(logs).toHaveLength(1);
  });

  it("合同补登后重算：未计算的计提冲正后按本人合同重新计提，历史保留", async () => {
    const date = nextDate();
    const [{ id: castId }] = await sql<{ id: string }>(
      `INSERT INTO casts (corporation_id, legal_name, home_shop_id, stage_name, age, height_cm, profile_public, sort)
       VALUES ($1, '架空 実名テスト', $2, 'テスト新人', 21, 158, false, 99) RETURNING id`,
      [s.corporationId, s.shopIds.gifu],
    );
    await scheduleShift("gifu", castId, date, "14:00", "26:00");
    const o = await completedOrder("gifu", castId, date, "15:00");

    let row = (await listCastBackSummary(users.finance, s.shopIds.gifu, date, date))!.find((r) => r.castId === castId)!;
    expect(row).toMatchObject({ bookings: 1, backYen: 0, pending: 1 });

    // 合同还没登：重算不动
    expect(await withTransaction((c) => recomputePendingBacks(c, users.hq, s.shopIds.gifu, date, date))).toBe(0);
    // 店长无权
    await expect(withTransaction((c) => recomputePendingBacks(c, users["gifu.manager"], s.shopIds.gifu, date, date))).rejects.toThrow("forbidden");

    const [{ id: contractId }] = await sql<{ id: string }>(
      `INSERT INTO cast_contracts (cast_id, version, effective_from, note) VALUES ($1, 1, $2, '後日登録') RETURNING id`,
      [castId, at(addDays(date, -1), "10:00")],
    );
    for (const r of DEFAULT_CONTRACT_RULES) {
      await sql(`INSERT INTO cast_contract_rules (contract_id, line_kind, rate_bp, fixed_yen) VALUES ($1, $2, $3, $4)`, [
        contractId,
        r.lineKind,
        r.rateBp,
        r.fixedYen ?? 0,
      ]);
    }
    expect(await withTransaction((c) => recomputePendingBacks(c, users.hq, s.shopIds.gifu, date, date))).toBe(1);
    expect(await withTransaction((c) => recomputePendingBacks(c, users.hq, s.shopIds.gifu, date, date))).toBe(0); // 幂等

    row = (await listCastBackSummary(users.finance, s.shopIds.gifu, date, date))!.find((r) => r.castId === castId)!;
    expect(row.bookings).toBe(1);
    expect(row.revenueYen).toBe(o.totalYen);
    expect(row.pending).toBe(0);
    expect(row.backYen).toBeGreaterThan(0);
    const entries = await sql<{ entry_kind: string }>(
      "SELECT entry_kind FROM booking_settlements WHERE booking_id = $1 ORDER BY id",
      [o.bookingId],
    );
    expect(entries.map((e) => e.entry_kind)).toEqual(["accrual", "reversal", "accrual"]);
    const audit = await sql("SELECT 1 FROM audit_logs WHERE action = 'settlement.back_recompute'");
    expect(audit).toHaveLength(1);
  });
  async function reviewFixture(offset: number) {
    const date = addDays(s.startDate, 120 + offset * 40);
    const castId = s.castIds.saki;
    await scheduleShift("nagoya", castId, date, "14:00", "26:00");
    const booking = await completedOrder("nagoya", castId, date, "15:00");
    const [review] = await listBackReviews(users.hq, castId, date, date, "ja", s.shopIds.nagoya);
    const entry = review.entries.find((line) => line.bookingId === booking.bookingId)!;
    return { date, castId, booking, review, entry };
  }

  it("未复核不能锁定；复核记录操作人和时间后可锁定，女孩本人状态同步", async () => {
    const { date, castId, review } = await reviewFixture(0);
    const cast = (await loadUserById(s.userIds["cast.saki"]))!;
    const statement = () => getCastBackStatement(cast, castId, date, date);
    const step = (next: "review" | "lock") =>
      withTransaction((c) => transitionBackReview(c, users.hq, review.id, review.revision, next, s.shopIds.nagoya));
    expect(await statement()).toMatchObject([{ reviewStatus: "pending" }]);
    await expect(step("lock")).rejects.toThrow("invalid review state");
    await expect(sql(
      "UPDATE back_reviews SET reviewed_by = $2, reviewed_at = now(), locked_by = $2, locked_at = now() WHERE id = $1",
      [review.id, users.hq.id],
    )).rejects.toThrow("back review must be reviewed before locking");
    await step("review");
    const [reviewed] = await listBackReviews(users.hq, castId, date, date, "ja", s.shopIds.nagoya);
    expect(reviewed).toMatchObject({ status: "reviewed", reviewedBy: users.hq.displayName, reviewedAt: expect.any(Date) });
    expect(await statement()).toMatchObject([{ reviewStatus: "reviewed" }]);
    await step("lock");
    expect(await statement()).toMatchObject([{ reviewStatus: "settled" }]);
    await expect(step("review")).rejects.toThrow("invalid review state");
    expect(await sql(
      "SELECT action, actor_user_id FROM audit_logs WHERE target_type = 'back_review' AND target_id = $1 ORDER BY id",
      [review.id],
    )).toEqual([
      { action: "settlement.back_review", actor_user_id: users.hq.id },
      { action: "settlement.back_lock", actor_user_id: users.hq.id },
    ]);
  });

  it("已锁定单更正追加等额反向分录和更正分录，原分录与原复核单保留", async () => {
    const { date, castId, booking, review, entry } = await reviewFixture(1);
    const original = await sql("SELECT * FROM booking_settlements WHERE id = $1", [entry.settlementId]);
    await withTransaction((c) => transitionBackReview(c, users.hq, review.id, review.revision, "review", s.shopIds.nagoya));
    await withTransaction((c) => transitionBackReview(c, users.hq, review.id, review.revision, "lock", s.shopIds.nagoya));
    const amount = entry.backYen! + 300;
    await withTransaction((c) => correctBackAccrual(c, users.hq, entry.settlementId, amount, "架空テスト訂正", s.shopIds.nagoya));
    expect(await sql("SELECT * FROM booking_settlements WHERE id = $1", [entry.settlementId])).toEqual(original);
    const [correction, locked] = await listBackReviews(users.hq, castId, date, date, "ja", s.shopIds.nagoya);
    expect(locked).toMatchObject({ id: review.id, status: "settled" });
    expect(correction).toMatchObject({
      status: "pending",
      entries: [
        { entryKind: "reversal", reversesId: entry.settlementId, backYen: -entry.backYen!, contract: entry.contract, note: "架空テスト訂正" },
        { entryKind: "accrual", backYen: amount, contract: entry.contract, note: "架空テスト訂正" },
      ],
    });
    expect(correction.entries[1].lines.reduce((total, line) => total + line.backYen, 0)).toBe(amount);
    expect(await sql(
      "SELECT sum(revenue_yen)::int AS revenue, sum(back_yen)::int AS back FROM booking_settlements WHERE booking_id = $1",
      [booking.bookingId],
    )).toEqual([{ revenue: booking.totalYen, back: amount }]);
    expect(await sql("SELECT detail FROM audit_logs WHERE action = 'settlement.back_correct' AND target_id = $1", [review.id]))
      .toMatchObject([{ detail: { reason: "架空テスト訂正", fromYen: entry.backYen, toYen: amount } }]);
    await expect(withTransaction((c) => correctBackAccrual(c, users.hq, entry.settlementId, amount + 3, "重複", s.shopIds.nagoya)))
      .rejects.toThrow("invalid correction source");
  });

  it("管理端明细只看本站分录（未传本站 fail-closed），店员/店长/财务均不能复核或更正", async () => {
    const { date, castId, review, entry } = await reviewFixture(2);
    const staff = users["nagoya.staff"];
    expect(await getCastBackStatement(staff, castId, date, date, "ja", s.shopIds.nagoya)).toMatchObject([{ bookingId: entry.bookingId }]);
    // 以小牧为本站时，名古屋分录不可见；管理端未传本站 id 一律 null
    expect(await getCastBackStatement(users["komaki.manager"], castId, date, date, "ja", s.shopIds.komaki)).toBeNull();
    expect(await getCastBackStatement(users["komaki.manager"], castId, date, date)).toBeNull();
    expect(await listBackReviews(staff, castId, date, date, "ja", s.shopIds.nagoya)).toEqual([]);
    for (const user of [staff, users["nagoya.manager"], users.finance]) {
      await expect(withTransaction((c) => transitionBackReview(c, user, review.id, review.revision, "review", s.shopIds.nagoya)))
        .rejects.toThrow("forbidden");
      await expect(withTransaction((c) => correctBackAccrual(c, user, entry.settlementId, 100, "テスト", s.shopIds.nagoya)))
        .rejects.toThrow("forbidden");
    }
  });

  it("逐单实收与退款匹配计提，合同回溯登记后仍显示原版本与计算快照", async () => {
    const { date, castId, booking, review, entry } = await reviewFixture(3);
    const u = users["nagoya.staff"];
    await recordPayment(u, scopes.nagoya, booking.bookingId, { kind: "receive", method: "cash", amountYen: booking.totalYen, note: null });
    const [received] = await listBackReviews(users.hq, castId, date, date, "ja", s.shopIds.nagoya);
    await withTransaction((c) => transitionBackReview(c, users.hq, review.id, received.revision, "review", s.shopIds.nagoya));
    await recordPayment(u, scopes.nagoya, booking.bookingId, { kind: "refund", method: "cash", amountYen: 1000, note: "テスト返金" });
    const newContract = await withTransaction((c) => addCastContract(c, castId, at(date, "14:00"), [{ lineKind: "course", rateBp: 1000 }]));
    const [after] = await listBackReviews(users.hq, castId, date, date, "ja", s.shopIds.nagoya);
    expect(after.id).toBe(review.id);
    expect(after.entries).toHaveLength(1);
    expect(after.entries[0]).toMatchObject({
      bookingId: booking.bookingId,
      settlementId: entry.settlementId,
      revenueYen: booking.totalYen,
      backYen: entry.backYen,
      contract: { version: 1 },
      payments: [
        { kind: "receive", method: "cash", amountYen: booking.totalYen },
        { kind: "refund", method: "cash", amountYen: 1000 },
      ],
    });
    expect(after.entries[0].contract?.id).not.toBe(newContract);
    expect(after.entries[0].contract).toEqual(entry.contract);
    expect(after.entries[0].lines.reduce((total, line) => total + line.backYen, 0)).toBe(entry.backYen);
    expect(after.status).toBe("pending");
    expect(after.revision).toBeGreaterThan(received.revision);
    await expect(withTransaction((c) => transitionBackReview(c, users.hq, review.id, received.revision, "lock", s.shopIds.nagoya)))
      .rejects.toThrow("invalid review state");
  });

  it("更正已复核未锁定的计提后，必须按最新版本重新复核", async () => {
    const { date, castId, review, entry } = await reviewFixture(4);
    await withTransaction((c) => transitionBackReview(c, users.hq, review.id, review.revision, "review", s.shopIds.nagoya));
    await withTransaction((c) => correctBackAccrual(c, users.hq, entry.settlementId, entry.backYen! + 300, "架空テスト訂正", s.shopIds.nagoya));
    const [after] = await listBackReviews(users.hq, castId, date, date, "ja", s.shopIds.nagoya);
    expect(after).toMatchObject({ id: review.id, status: "pending", reviewedAt: null });
    expect(after.entries).toHaveLength(3);
    await expect(withTransaction((c) => transitionBackReview(c, users.hq, after.id, after.revision, "lock", s.shopIds.nagoya)))
      .rejects.toThrow("invalid review state");
    await withTransaction((c) => transitionBackReview(c, users.hq, after.id, after.revision, "review", s.shopIds.nagoya));
    await withTransaction((c) => transitionBackReview(c, users.hq, after.id, after.revision, "lock", s.shopIds.nagoya));
    expect((await listBackReviews(users.hq, castId, date, date, "ja", s.shopIds.nagoya))[0].status).toBe("settled");
  });

});
