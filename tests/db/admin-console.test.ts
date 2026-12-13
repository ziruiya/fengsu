import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import * as k from "@/server/booking/kernel";
import { createPriceQuote } from "@/server/pricing/repo";
import { approveShift, requestShift } from "@/server/dispatch/shifts";
import { loadUserById } from "@/server/users";
import { closePool } from "@/server/db";
import type { SessionUser } from "@/server/authz";
import {
  getBookingDetail,
  getLedger,
  getLedgerFeed,
  listMissedCallAlerts,
  ackMissedCallAlert,
  revealPhone,
  type ShopScope,
} from "@/server/admin/ledger";
import {
  AdminError,
  claimBooking,
  confirmBooking,
  createPhoneOrder,
  adminErrorCode,
  dispatchBooking,
  logCallAttempt,
  recordPayment,
  releaseClaim,
  rescheduleBooking,
  startBookingService,
  terminateBooking,
  previewQuote,
} from "@/server/admin/operations";
import { getDailyReport, getDispatchBoard } from "@/server/admin/reports";
import { adminErrorText, adminMessages } from "@/i18n/messages/admin";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 管理端（docs/admin-console.md）：台账、电话确认、号码遮盖与查看留痕、店铺隔离（验收⑧）、
 * 电话入单、改期失败原单保留（验收⑦）、精算流水、漏拨提醒。
 * 只用种子范围之后的营业日，自己排班。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

const ALL_READBACK = { time: true, course: true, total: true, cancelPolicy: true };

d("管理端", () => {
  let s: SeedResult;
  let pool: Pool;
  let dayNo = 10;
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

  async function scheduleShift(shop: string, cast: string, date: string, from: string, to: string) {
    await tx(system, async (c) => {
      const r = await requestShift(c, {
        castId: s.castIds[cast],
        shopId: s.shopIds[shop],
        startsAt: at(date, from),
        endsAt: at(date, to),
        enteredBy: s.userIds[`cast.${cast}`],
      });
      await approveShift(c, r.shiftId, s.userIds[`${shop}.manager`]);
      if (r.isOuen) await approveShift(c, r.shiftId, s.userIds[`${s.homeShopOf[cast]}.manager`]);
    });
  }

  async function webHold(shop: string, cast: string, date: string, from: string, phone = "09012345678") {
    return tx({ id: null, role: "guest", source: "web" }, async (c) => {
      const startsAt = at(date, from);
      const q = await createPriceQuote(c, s.shopIds[shop], {
        startAt: startsAt,
        courseId: course60[shop],
        nomination: "main",
        castId: s.castIds[cast],
      });
      return k.createHold(c, {
        shopId: s.shopIds[shop],
        castId: s.castIds[cast],
        startsAt,
        endsAt: new Date(startsAt.getTime() + q.courseMinutes * 60_000),
        channel: "web",
        phone,
        priceQuoteId: q.id,
      });
    });
  }

  const draft = (shop: string, cast: string, date: string, from: string) => ({
    castId: s.castIds[cast],
    startsAt: at(date, from),
    courseId: course60[shop],
    nomination: "main" as const,
    optionIds: [],
    extensionMinutes: 0,
    dispatchAreaId: null,
    firstVisit: false,
  });

  async function expectAdminError(p: Promise<unknown>, code: string, inner?: string) {
    const e = await p.then(
      () => null,
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(AdminError);
    const detail = (e as AdminError).detail as { code: string; error?: string };
    expect(detail.code).toBe(code);
    if (inner) expect(detail.error).toBe(inner);
    return e as AdminError;
  }

  beforeAll(async () => {
    s = await resetTestDatabase();
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 10, options: "-c TimeZone=Asia/Tokyo" });
    for (const login of ["komaki.staff", "komaki.manager", "nagoya.staff", "nagoya.manager", "gifu.staff", "hq"]) {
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
    // 测试不依赖「现在是否在店员值班时段」
    await sql("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
  });

  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("网页仮予約进入本店台账「電話確認待ち」，电话只给遮盖值", async () => {
    const date = nextDate();
    await scheduleShift("komaki", "hinata", date, "18:00", "26:00");
    const h = await webHold("komaki", "hinata", date, "20:00", "09011112222");
    const cols = (await getLedger(users["komaki.staff"], scopes.komaki, date))!;
    const row = cols.awaiting.find((r) => r.id === h.bookingId)!;
    expect(row).toBeTruthy();
    expect(row.phoneMasked).toBe("090-****-2222");
    expect(JSON.stringify(cols)).not.toContain("09011112222");
    expect(row.callDeadlineAt).toBeInstanceOf(Date);
    // 中文画面：摘要用快照行的中文名，分隔符用「、」
    const zh = (await getLedger(users["komaki.staff"], scopes.komaki, date, "zh"))!;
    const zhRow = zh.awaiting.find((r) => r.id === h.bookingId)!;
    expect(zhRow.summary).toContain("套餐");
    expect(zhRow.summary).not.toMatch(/[ぁ-んァ-ヶ・]/);
    expect(row.summary).toContain("コース");
  });

  it("验收⑧：别店账号拿不到本店的单（详情、号码、操作全部当作不存在）", async () => {
    const date = nextDate();
    await scheduleShift("komaki", "mio", date, "18:00", "26:00");
    const h = await webHold("komaki", "mio", date, "20:00");
    // 名古屋店员用名古屋的店铺范围查小牧的单
    expect(await getBookingDetail(users["nagoya.staff"], scopes.nagoya, h.bookingId)).toBeNull();
    expect(await revealPhone(users["nagoya.staff"], scopes.nagoya, h.bookingId)).toBeNull();
    await expectAdminError(claimBooking(users["nagoya.staff"], scopes.nagoya, h.bookingId), "not_found");
    // 冒用小牧的店铺范围也不行（没有小牧的角色）
    expect(await getBookingDetail(users["nagoya.staff"], scopes.komaki, h.bookingId)).toBeNull();
    expect(await getLedger(users["nagoya.staff"], scopes.komaki, date)).toBeNull();
    await expectAdminError(claimBooking(users["nagoya.staff"], scopes.komaki, h.bookingId), "forbidden");
    // 本部可以看，但不能在台账上代操作
    expect(await getBookingDetail(users.hq, scopes.komaki, h.bookingId)).not.toBeNull();
    await expectAdminError(claimBooking(users.hq, scopes.komaki, h.bookingId), "forbidden");
  });

  it("応援女孩在受入店的单只出现在受入店台账，所属店看不到", async () => {
    const date = nextDate();
    await scheduleShift("nagoya", "aoi", date, "18:00", "26:00"); // あおい所属小牧 → 名古屋応援
    const h = await webHold("nagoya", "aoi", date, "20:00");
    const nagoya = (await getLedger(users["nagoya.staff"], scopes.nagoya, date))!;
    expect(nagoya.awaiting.find((r) => r.id === h.bookingId)?.isOuen).toBe(true);
    const komaki = (await getLedger(users["komaki.manager"], scopes.komaki, date))!;
    expect(Object.values(komaki).flat().some((r) => r.id === h.bookingId)).toBe(false);
    expect(await getBookingDetail(users["komaki.manager"], scopes.komaki, h.bookingId)).toBeNull();
  });

  it("显示完整号码：只对本店的单，且每次都写审计", async () => {
    const date = nextDate();
    await scheduleShift("gifu", "rin", date, "18:00", "26:00");
    const h = await webHold("gifu", "rin", date, "20:00", "08055556666");
    expect(await revealPhone(users["gifu.staff"], scopes.gifu, h.bookingId)).toBe("08055556666");
    expect(await revealPhone(users["gifu.staff"], scopes.gifu, h.bookingId)).toBe("08055556666");
    const logs = await sql<{ actor_user_id: string; shop_id: string }>(
      `SELECT actor_user_id, shop_id FROM audit_logs WHERE action = 'booking.phone_reveal' AND target_id = $1`,
      [h.bookingId],
    );
    expect(logs).toHaveLength(2);
    expect(logs[0]).toEqual({ actor_user_id: s.userIds["gifu.staff"], shop_id: s.shopIds.gifu });
    const detail = (await getBookingDetail(users["gifu.staff"], scopes.gifu, h.bookingId))!;
    expect(detail.phoneReveals).toHaveLength(2);
  });

  it("电话确认：未接通不能确认；接通后复述四项才确认；拨打会自动认领", async () => {
    const date = nextDate();
    await scheduleShift("komaki", "sakura", date, "18:00", "26:00");
    const h = await webHold("komaki", "sakura", date, "21:00");
    const u = users["komaki.staff"];
    await logCallAttempt(u, scopes.komaki, h.bookingId, { result: "no_answer", nextContactAt: null, note: null });
    let b = (await getBookingDetail(u, scopes.komaki, h.bookingId))!;
    expect(b.status).toBe("calling");
    expect(b.claimedBy).toBe(u.id);
    await expectAdminError(confirmBooking(u, scopes.komaki, h.bookingId, ALL_READBACK), "invalid");
    await logCallAttempt(u, scopes.komaki, h.bookingId, { result: "connected", nextContactAt: null, note: null });
    await expectAdminError(
      confirmBooking(u, scopes.komaki, h.bookingId, { ...ALL_READBACK, cancelPolicy: false }),
      "booking",
      "readback_required",
    );
    await confirmBooking(u, scopes.komaki, h.bookingId, ALL_READBACK);
    b = (await getBookingDetail(u, scopes.komaki, h.bookingId))!;
    expect(b.status).toBe("confirmed");
    expect(b.confirmedByName).toBeTruthy();
    expect(b.attempts.map((a) => a.result)).toEqual(["no_answer", "connected", "connected"]);
    // 审计：认领与确认都记了店员与来源
    const ev = await sql<{ to_status: string; actor_id: string; source: string }>(
      `SELECT to_status, actor_id, source FROM booking_events WHERE booking_id = $1 AND kind = 'status' ORDER BY id`,
      [h.bookingId],
    );
    expect(ev.slice(1)).toEqual([
      { to_status: "calling", actor_id: u.id, source: "phone" },
      { to_status: "confirmed", actor_id: u.id, source: "phone" },
    ]);
  });

  it("放弃认领：只有认领人或店长能放弃，回到待拨队列", async () => {
    const date = nextDate();
    await scheduleShift("komaki", "hinata", date, "18:00", "26:00");
    const h = await webHold("komaki", "hinata", date, "20:00");
    await claimBooking(users["komaki.staff"], scopes.komaki, h.bookingId);
    // 本店另一位店员（这里用店长账号以外无第二店员，故先验店长可放弃）
    await releaseClaim(users["komaki.manager"], scopes.komaki, h.bookingId);
    const b = (await getBookingDetail(users["komaki.staff"], scopes.komaki, h.bookingId))!;
    expect(b.status).toBe("hold_awaiting_call");
    expect(b.claimedBy).toBeNull();
  });

  it("验收④：未确认的单不能派遣", async () => {
    const date = nextDate();
    await scheduleShift("gifu", "yui", date, "18:00", "26:00");
    const h = await webHold("gifu", "yui", date, "20:00");
    await expectAdminError(dispatchBooking(users["gifu.staff"], scopes.gifu, h.bookingId), "booking", "illegal_transition");
  });

  it("电话入单：服务端重算价，与店员看到的总额不一致则不登记；一致则直接予約確定", async () => {
    const date = nextDate();
    await scheduleShift("nagoya", "nana", date, "18:00", "26:00");
    const dr = draft("nagoya", "nana", date, "19:00");
    const q = await previewQuote(pool, s.shopIds.nagoya, dr);
    const base = {
      ...dr, channel: "phone" as const, phone: "07012345678", customerName: "テスト", note: null,
      readback: ALL_READBACK, venue: { kind: "hotel" as const, name: "架空ホテル" },
    };
    await expect(createPhoneOrder(users["nagoya.staff"], scopes.nagoya, {
      ...base, venue: null, expectedTotalYen: q.totalYen,
    })).rejects.toMatchObject({ detail: { code: "invalid", reason: "chooseVenue" } });
    await expectAdminError(createPhoneOrder(users["nagoya.staff"], scopes.nagoya, { ...base, expectedTotalYen: q.totalYen - 1 }), "invalid");
    await expectAdminError(
      createPhoneOrder(users["nagoya.staff"], scopes.nagoya, { ...base, expectedTotalYen: q.totalYen, readback: { ...ALL_READBACK, total: false } }),
      "invalid",
    );
    const r = await createPhoneOrder(users["nagoya.staff"], scopes.nagoya, { ...base, expectedTotalYen: q.totalYen });
    expect(r.totalYen).toBe(q.totalYen);
    const b = (await getBookingDetail(users["nagoya.staff"], scopes.nagoya, r.bookingId))!;
    expect(b.status).toBe("confirmed");
    expect(b.channel).toBe("phone");
    expect(b).toMatchObject({ venueKind: "hotel", venueName: base.venue.name, venueAddress: null });
    // 同一时段再入一单 → slot_taken（与网页共用排他约束）
    await expectAdminError(
      createPhoneOrder(users["nagoya.staff"], scopes.nagoya, { ...base, expectedTotalYen: q.totalYen }),
      "booking",
      "slot_taken",
    );
  });

  it("验收⑦：改期冲突时原单的时段、价格、状态都不变", async () => {
    const date = nextDate();
    await scheduleShift("komaki", "mio", date, "18:00", "26:00");
    const a = await webHold("komaki", "mio", date, "19:00");
    const b = await webHold("komaki", "mio", date, "22:00");
    const before = (await getBookingDetail(users["komaki.staff"], scopes.komaki, a.bookingId))!;
    const dr = draft("komaki", "mio", date, "22:00");
    const q = await previewQuote(pool, s.shopIds.komaki, dr);
    await expectAdminError(
      rescheduleBooking(users["komaki.staff"], scopes.komaki, a.bookingId, { ...dr, expectedTotalYen: q.totalYen, customerConsented: true }),
      "booking",
      "slot_taken",
    );
    const after = (await getBookingDetail(users["komaki.staff"], scopes.komaki, a.bookingId))!;
    expect(after.startsAt).toEqual(before.startsAt);
    expect(after.quote.id).toBe(before.quote.id);
    expect(after.status).toBe(before.status);
    // 没有客人同意也不行
    const free = draft("komaki", "mio", date, "24:00");
    const q2 = await previewQuote(pool, s.shopIds.komaki, free);
    await expectAdminError(
      rescheduleBooking(users["komaki.staff"], scopes.komaki, a.bookingId, { ...free, expectedTotalYen: q2.totalYen, customerConsented: false }),
      "booking",
      "consent_required",
    );
    await rescheduleBooking(users["komaki.staff"], scopes.komaki, a.bookingId, { ...free, expectedTotalYen: q2.totalYen, customerConsented: true });
    expect((await getBookingDetail(users["komaki.staff"], scopes.komaki, a.bookingId))!.startsAt).toEqual(free.startsAt);
    expect(b.bookingId).toBeTruthy();
  });

  it("终止分支：店铺取消须写理由；番号不備只用于未确认单", async () => {
    const date = nextDate();
    await scheduleShift("gifu", "kaede", date, "18:00", "26:00");
    const h = await webHold("gifu", "kaede", date, "20:00");
    await expectAdminError(terminateBooking(users["gifu.staff"], scopes.gifu, h.bookingId, "cancelled_by_store", null), "invalid");
    await terminateBooking(users["gifu.staff"], scopes.gifu, h.bookingId, "invalid_number", null);
    expect((await getBookingDetail(users["gifu.staff"], scopes.gifu, h.bookingId))!.status).toBe("invalid_number");
  });

  it("精算：对応中之前不能收款；退款不能超过已收；流水只追加；状态由汇总推导", async () => {
    const date = nextDate();
    await scheduleShift("nagoya", "mei", date, "18:00", "26:00");
    const dr = draft("nagoya", "mei", date, "20:00");
    const q = await previewQuote(pool, s.shopIds.nagoya, dr);
    const u = users["nagoya.staff"];
    const r = await createPhoneOrder(u, scopes.nagoya, {
      venue: { kind: "hotel", name: "架空ホテル" },
      ...dr,
      channel: "walk_in",
      phone: "07099998888",
      customerName: null,
      note: null,
      readback: ALL_READBACK,
      expectedTotalYen: q.totalYen,
    });
    const pay = { kind: "receive" as const, method: "cash" as const, amountYen: 1000, note: null };
    await expectAdminError(recordPayment(u, scopes.nagoya, r.bookingId, pay), "payment", "not_payable");
    await dispatchBooking(u, scopes.nagoya, r.bookingId);
    await startBookingService(u, scopes.nagoya, r.bookingId);

    await recordPayment(u, scopes.nagoya, r.bookingId, pay);
    let b = (await getBookingDetail(u, scopes.nagoya, r.bookingId))!;
    expect(b.paymentState).toBe("partial");
    // 超额收款没有理由不行
    await expectAdminError(recordPayment(u, scopes.nagoya, r.bookingId, { ...pay, amountYen: q.totalYen }), "invalid");
    await recordPayment(u, scopes.nagoya, r.bookingId, { ...pay, amountYen: q.totalYen - 1000 });
    b = (await getBookingDetail(u, scopes.nagoya, r.bookingId))!;
    expect(b.paymentState).toBe("paid");
    expect(b.netReceivedYen).toBe(q.totalYen);
    // 退款：须写理由、不能超过已收
    await expectAdminError(recordPayment(u, scopes.nagoya, r.bookingId, { ...pay, kind: "refund" }), "invalid");
    await expectAdminError(
      recordPayment(u, scopes.nagoya, r.bookingId, { ...pay, kind: "refund", amountYen: q.totalYen + 1, note: "テスト" }),
      "payment",
      "refund_exceeds",
    );
    await recordPayment(u, scopes.nagoya, r.bookingId, { ...pay, kind: "refund", amountYen: 500, note: "延長取消" });
    expect((await getBookingDetail(u, scopes.nagoya, r.bookingId))!.paymentState).toBe("partial");
    // 只追加
    await expect(pool.query("UPDATE booking_payments SET amount_yen = 1 WHERE booking_id = $1", [r.bookingId])).rejects.toMatchObject({
      code: "FS080",
    });
    await expect(pool.query("DELETE FROM booking_payments WHERE booking_id = $1", [r.bookingId])).rejects.toMatchObject({ code: "FS080" });
    // 别店不能给这张单记账
    await expectAdminError(recordPayment(users["komaki.staff"], scopes.komaki, r.bookingId, pay), "not_found");
  });

  it("漏拨提醒：店员没拨就到期 → 店长看到提醒，确认后消失；店员看不到提醒列表", async () => {
    const date = nextDate();
    await scheduleShift("komaki", "sakura", date, "18:00", "26:00");
    const h = await webHold("komaki", "sakura", date, "19:00");
    await tx(system, async (c) => {
      await c.query("ALTER TABLE bookings DISABLE TRIGGER bookings_status_guard");
      await c.query("UPDATE bookings SET hold_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1", [h.bookingId]);
      await c.query("ALTER TABLE bookings ENABLE TRIGGER bookings_status_guard");
      await k.expireDue(c);
    });
    const alerts = (await listMissedCallAlerts(users["komaki.manager"], scopes.komaki))!;
    expect(alerts.map((a) => a.bookingId)).toContain(h.bookingId);
    expect(await listMissedCallAlerts(users["komaki.staff"], scopes.komaki)).toBeNull();
    await tx(system, (c) => ackMissedCallAlert(c, s.shopIds.komaki, h.bookingId, s.userIds["komaki.manager"], null));
    expect((await listMissedCallAlerts(users["komaki.manager"], scopes.komaki))!.map((a) => a.bookingId)).not.toContain(h.bookingId);
  });

  it("新单提醒的轮询摘要：只有增量的预约号/艺名/渠道与计数，不含电话", async () => {
    const date = nextDate();
    await scheduleShift("gifu", "yui", date, "18:00", "26:00");
    const first = (await getLedgerFeed(users["gifu.staff"], scopes.gifu, null))!;
    expect(first.newHolds).toEqual([]);
    const h = await webHold("gifu", "yui", date, "21:00", "09077776666");
    const feed = (await getLedgerFeed(users["gifu.staff"], scopes.gifu, first.cursor))!;
    expect(feed.newHolds.map((x) => x.bookingNo)).toEqual([h.bookingNo]);
    expect(feed.cursor).toBeGreaterThan(first.cursor);
    expect(JSON.stringify(feed)).not.toContain("7776666");
    expect(await getLedgerFeed(users["komaki.staff"], scopes.gifu, null)).toBeNull();
  });


  it("日报：営収记勤務店（含応援女孩），未收/返金/终止分支分开计数，所属店看不到受入店的金额", async () => {
    const date = nextDate();
    await scheduleShift("nagoya", "aoi", date, "14:00", "20:00"); // 応援
    await scheduleShift("nagoya", "saki", date, "14:00", "26:00");
    const u = users["nagoya.staff"];
    const order = async (cast: string, from: string) => {
      const dr = draft("nagoya", cast, date, from);
      const q = await previewQuote(pool, s.shopIds.nagoya, dr);
      const r = await createPhoneOrder(u, scopes.nagoya, {
        venue: { kind: "hotel", name: "架空ホテル" },
        ...dr,
        channel: "phone",
        phone: "07011110000",
        customerName: null,
        note: null,
        readback: ALL_READBACK,
        expectedTotalYen: q.totalYen,
      });
      return { ...r, startsAt: dr.startsAt };
    };
    const finish = async (r: { bookingId: string; startsAt: Date }) => {
      await dispatchBooking(u, scopes.nagoya, r.bookingId);
      await startBookingService(u, scopes.nagoya, r.bookingId);
      await tx({ id: u.id, role: "staff", source: "phone" }, (c) => k.complete(c, r.bookingId, new Date(r.startsAt.getTime() + 60 * 60_000)));
    };
    const a = await order("aoi", "15:00");
    const b = await order("saki", "15:00");
    const c = await order("saki", "18:00");
    const w = await webHold("nagoya", "saki", date, "22:00");
    await finish(a);
    await finish(b);
    await recordPayment(u, scopes.nagoya, a.bookingId, { kind: "receive", method: "cash", amountYen: a.totalYen, note: null });
    await terminateBooking(u, scopes.nagoya, c.bookingId, "cancelled_by_customer", null);
    await terminateBooking(u, scopes.nagoya, w.bookingId, "invalid_number", null);

    const r = (await getDailyReport(u, scopes.nagoya, date))!;
    expect(r.completed).toBe(2);
    expect(r.revenueYen).toBe(a.totalYen + b.totalYen);
    expect(r.receivedYen).toBe(a.totalYen);
    expect(r.unpaidYen).toBe(b.totalYen);
    expect(r.unpaidBookings).toBe(1);
    expect(r.ouenIn).toBe(1);
    expect(r.byCast.find((x) => x.castId === s.castIds.aoi)?.isOuen).toBe(true);
    expect(r.terminals).toEqual({ cancelled_by_customer: 1, invalid_number: 1 });
    expect(r.channels).toEqual({ web: 1, phone: 3, walk_in: 0 });
    expect(Object.values(r.byLineKind).reduce((x, y) => x + (y ?? 0), 0)).toBe(r.revenueYen);
    expect(r.backYen).toBeNull(); // 店员看不到バック合计
    const mr = (await getDailyReport(users["nagoya.manager"], scopes.nagoya, date))!;
    expect(mr.backYen).not.toBeNull();
    // 所属店（小牧）的日报里没有这笔营收
    const komaki = (await getDailyReport(users["komaki.manager"], scopes.komaki, date))!;
    expect(komaki.revenueYen).toBe(0);
    expect(await getDailyReport(users["komaki.manager"], scopes.nagoya, date)).toBeNull();
  });

  it("派单看板：只列本店的確定/派遣中/対応中，并给出同一女孩在本店的下一单", async () => {
    const date = nextDate();
    await scheduleShift("gifu", "kaede", date, "14:00", "26:00");
    const u = users["gifu.staff"];
    const mk = async (from: string) => {
      const dr = draft("gifu", "kaede", date, from);
      const q = await previewQuote(pool, s.shopIds.gifu, dr);
      return createPhoneOrder(u, scopes.gifu, {
        venue: { kind: "hotel", name: "架空ホテル" },
        ...dr,
        channel: "phone",
        phone: "07022223333",
        customerName: null,
        note: null,
        readback: ALL_READBACK,
        expectedTotalYen: q.totalYen,
      });
    };
    const first = await mk("15:00");
    const second = await mk("19:00");
    await dispatchBooking(u, scopes.gifu, first.bookingId);
    const board = (await getDispatchBoard(u, scopes.gifu, date))!;
    const row = board.find((x) => x.id === first.bookingId)!;
    expect(row.status).toBe("dispatched");
    expect(row.nextBooking?.id).toBe(second.bookingId);
    expect(board.some((x) => x.id === second.bookingId)).toBe(true);
    expect(await getDispatchBoard(users["nagoya.staff"], scopes.gifu, date)).toBeNull();
  });

  it("错误文案：每种管理端错误都有日语提示", () => {
    expect(adminErrorCode(new AdminError({ code: "booking", error: "slot_taken" }))).toBe("booking.slot_taken");
    expect(adminErrorCode(new AdminError({ code: "payment", error: "refund_exceeds" }))).toBe("payment.refund_exceeds");
    expect(adminErrorCode(new AdminError({ code: "invalid", reason: "readback" }))).toBe("invalid.readback");
    for (const locale of ["ja", "zh"] as const) {
      const t = adminMessages[locale];
      expect(adminErrorText(t, "booking.slot_taken")).toBe(t.err.booking.slot_taken);
      expect(adminErrorText(t, "payment.refund_exceeds")).toBe(t.err.payment.refund_exceeds);
      expect(adminErrorText(t, "invalid.readback")).toBe(t.err.invalid.readback);
      // URL 里伪造的码不会原样显示
      expect(adminErrorText(t, "invalid.<script>")).toBe(t.err.unknown);
      expect(adminErrorText(t, "anything")).toBe(t.err.unknown);
      // 审核画面用到的投稿错误码都有文案
      for (const code of ["not_found", "not_pending", "not_withdrawable", "invalid_profile", "stage_name_taken", "reason_required"]) {
        expect(adminErrorText(t, `content.${code}`)).not.toBe(t.err.unknown);
      }
    }
  });
});
