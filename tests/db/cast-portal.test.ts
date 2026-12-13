import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import * as k from "@/server/booking/kernel";
import { createPriceQuote } from "@/server/pricing/repo";
import { approveShift, decideShiftCancel, listOpenFollowups } from "@/server/dispatch/shifts";
import { getCastFreeRanges } from "@/server/dispatch/availability";
import {
  declineMyTask,
  getMyAlertState,
  getPauseState,
  listMyNotices,
  listMySchedule,
  listMyTasks,
  pauseAccepting,
  requestMyShift,
  requestMyShiftCancel,
  respondMyOuen,
  resumeAccepting,
  withdrawMyShift,
  type CastViewer,
} from "@/server/cast/portal";
import { loadUserById } from "@/server/users";
import { closePool } from "@/server/db";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 女孩端（计划书 §5.3 / §9 / §15.2）：本人隔离、暂停接单拦截所有渠道、辞退生成店员待办、
 * 出勤申请走双店长确认、任务不含客人个人信息。女孩「あおい」所属小牧、可去名古屋応援。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("女孩端", () => {
  let s: SeedResult;
  let pool: Pool;
  let dayNo = 10;
  const nextDate = () => addDays(s.startDate, dayNo++);
  const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));
  const manager = (shop: string) => s.userIds[`${shop}.manager`];
  const staff = (shop: string) => s.userIds[`${shop}.staff`];
  const system: k.Actor = { id: null, role: "system", source: "system" };
  let aoi: CastViewer;
  let hinata: CastViewer;
  let course60: Record<string, string> = {};

  async function tx<T>(fn: (c: PoolClient) => Promise<T>, actor: k.Actor = system): Promise<T> {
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

  /** 本人申请 → 店长确认（応援时两店） */
  async function confirmedShift(viewer: CastViewer, shop: string, date: string, from: string, to: string) {
    const r = await tx((c) => requestMyShift(c, viewer, { shopId: s.shopIds[shop], businessDate: date, start: from, end: to }));
    await tx((c) => approveShift(c, r.shiftId, manager(shop)));
    if (r.isOuen) await tx((c) => approveShift(c, r.shiftId, manager("komaki")));
    return r.shiftId;
  }

  async function phoneOrder(shop: string, castId: string, date: string, from: string) {
    return tx(
      async (c) => {
        const startsAt = at(date, from);
        const q = await createPriceQuote(c, s.shopIds[shop], { startAt: startsAt, courseId: course60[shop], nomination: "main", castId });
        return k.createConfirmed(c, staff(shop), {
          shopId: s.shopIds[shop],
          castId,
          startsAt,
          endsAt: new Date(startsAt.getTime() + q.courseMinutes * 60_000),
          channel: "phone",
          phone: "08011112222",
          customerName: "テスト客",
          priceQuoteId: q.id,
        });
      },
      { id: staff(shop), role: "staff", source: "phone" },
    );
  }

  async function webHold(shop: string, castId: string, date: string, from: string) {
    return tx(
      async (c) => {
        const startsAt = at(date, from);
        const q = await createPriceQuote(c, s.shopIds[shop], { startAt: startsAt, courseId: course60[shop], nomination: "main", castId });
        return k.createHold(c, {
          shopId: s.shopIds[shop],
          castId,
          startsAt,
          endsAt: new Date(startsAt.getTime() + q.courseMinutes * 60_000),
          channel: "web",
          phone: "09000000000",
          priceQuoteId: q.id,
        });
      },
      { id: null, role: "guest", source: "web" },
    );
  }

  beforeAll(async () => {
    s = await resetTestDatabase(new Date());
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 10, options: "-c TimeZone=Asia/Tokyo" });
    await sql("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
    const rows = await sql<{ slug: string; id: string }>(
      "SELECT s.slug, c.id FROM courses c JOIN shops s ON s.id = c.shop_id WHERE c.minutes = 60",
    );
    course60 = Object.fromEntries(rows.map((r) => [r.slug, r.id]));
    aoi = (await loadUserById(s.userIds["cast.aoi"])) as CastViewer;
    hinata = (await loadUserById(s.userIds["cast.hinata"])) as CastViewer;
    expect(aoi.castId).toBe(s.castIds.aoi);
    expect(hinata.castId).toBe(s.castIds.hinata);
  });
  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  describe("出勤申请", () => {
    it("所属店以外＝応援申请：两店店长都确认才生效，本人可确认/异议；他人的班次一律当作不存在", async () => {
      const date = nextDate();
      const r = await tx((c) => requestMyShift(c, aoi, { shopId: s.shopIds.nagoya, businessDate: date, start: "20:00", end: "26:00" }));
      expect(r.isOuen).toBe(true);
      let [mine] = (await listMySchedule(aoi.castId, at(date, "0:00"), at(date, "30:00"))).filter((x) => x.shiftId === r.shiftId);
      expect(mine).toMatchObject({ status: "requested", isOuen: true, hostApproved: false, homeApproved: false, castResponse: "pending" });

      await tx((c) => approveShift(c, r.shiftId, manager("nagoya")));
      [mine] = (await listMySchedule(aoi.castId, at(date, "0:00"), at(date, "30:00"))).filter((x) => x.shiftId === r.shiftId);
      expect(mine).toMatchObject({ status: "requested", hostApproved: true, homeApproved: false });
      await tx((c) => approveShift(c, r.shiftId, manager("komaki")));

      // 他人（ひなた）不能撤回、回应她的班次
      await expect(tx((c) => withdrawMyShift(c, hinata, r.shiftId))).rejects.toMatchObject({ code: "not_own_shift" });
      await expect(tx((c) => respondMyOuen(c, hinata, r.shiftId, "objected", "x"))).rejects.toMatchObject({ code: "not_own_shift" });

      await tx((c) => respondMyOuen(c, aoi, r.shiftId, "objected", "移動が不安"));
      [mine] = (await listMySchedule(aoi.castId, at(date, "0:00"), at(date, "30:00"))).filter((x) => x.shiftId === r.shiftId);
      expect(mine).toMatchObject({ status: "confirmed", castResponse: "objected", castResponseNote: "移動が不安" });

      // 生效通知进お知らせ
      const notices = await listMyNotices(aoi.castId, new Date(Date.now() - 60_000));
      expect(notices.some((n) => n.kind === "shift" && n.event === "confirmed")).toBe(true);
    });

    it("营业时间外、非 30 分格、已过的时刻、他法人外的店 → 拒绝；跨店移动缓冲由数据库拒绝", async () => {
      const date = nextDate();
      const req = (shopId: string, start: string, end: string, businessDate = date) =>
        tx((c) => requestMyShift(c, aoi, { shopId, businessDate, start, end }));
      await expect(req(s.shopIds.komaki, "09:00", "12:00")).rejects.toMatchObject({ code: "outside_hours" });
      await expect(req(s.shopIds.komaki, "12:15", "15:00")).rejects.toMatchObject({ code: "not_on_grid" });
      await expect(req(s.shopIds.komaki, "12:00", "15:00", addDays(s.startDate, -2))).rejects.toMatchObject({ code: "in_past" });
      await expect(req("00000000-0000-0000-0000-000000000000", "12:00", "15:00")).rejects.toMatchObject({ code: "unknown_shop" });

      await req(s.shopIds.komaki, "12:00", "17:00");
      // 小牧 17:00 结束 → 名古屋 17:30 开始：缓冲 60 分不足
      await expect(req(s.shopIds.nagoya, "17:30", "22:00")).rejects.toMatchObject({ code: "travel_buffer_violated" });
      await expect(req(s.shopIds.komaki, "16:00", "20:00")).rejects.toMatchObject({ code: "shift_overlap" });
    });

    it("已生效班次的取消由本人申请、店长审批（応援需两店）", async () => {
      const date = nextDate();
      const shiftId = await confirmedShift(aoi, "nagoya", date, "19:00", "24:00");
      const r = await tx((c) => requestMyShiftCancel(c, aoi, shiftId, "体調不良"));
      expect(r.status).toBe("pending");
      let [mine] = (await listMySchedule(aoi.castId, at(date, "0:00"), at(date, "30:00"))).filter((x) => x.shiftId === shiftId);
      expect(mine).toMatchObject({ status: "confirmed", cancelPending: true });
      await expect(tx((c) => requestMyShiftCancel(c, hinata, shiftId, "x"))).rejects.toMatchObject({ code: "not_own_shift" });
      expect(await tx((c) => decideShiftCancel(c, r.requestId, manager("nagoya"), true))).toBe("pending");
      expect(await tx((c) => decideShiftCancel(c, r.requestId, manager("komaki"), true))).toBe("approved");
      [mine] = (await listMySchedule(aoi.castId, at(date, "0:00"), at(date, "30:00"))).filter((x) => x.shiftId === shiftId);
      expect(mine).toMatchObject({ status: "cancelled", cancelPending: false });
    });
  });

  describe("暂停接单", () => {
    it("暂停中网页/电话都不能新建、时间表空档为空、已有预约不受影响；恢复后可约", async () => {
      const date = nextDate();
      await confirmedShift(aoi, "komaki", date, "12:00", "20:00");
      const existing = await phoneOrder("komaki", aoi.castId, date, "13:00");

      await tx((c) => pauseAccepting(c, aoi, null));
      await tx((c) => pauseAccepting(c, aoi, null)); // 重复提交无害
      expect((await getPauseState(aoi.castId)).paused).toBe(true);
      expect(await sql("SELECT 1 FROM cast_booking_pauses WHERE cast_id = $1 AND ended_at IS NULL", [aoi.castId])).toHaveLength(1);

      await expect(webHold("komaki", aoi.castId, date, "16:00")).rejects.toMatchObject({ code: "cast_paused" });
      await expect(phoneOrder("komaki", aoi.castId, date, "16:00")).rejects.toMatchObject({ code: "cast_paused" });
      expect(await getCastFreeRanges(aoi.castId, s.shopIds.komaki, at(date, "12:00"), at(date, "20:00"))).toEqual([]);
      const [b] = await sql<{ status: string }>("SELECT status FROM bookings WHERE id = $1", [existing.bookingId]);
      expect(b.status).toBe("confirmed");
      expect((await getPauseState(hinata.castId)).paused).toBe(false); // 只停她本人

      await tx((c) => resumeAccepting(c, aoi));
      expect((await getPauseState(aoi.castId)).paused).toBe(false);
      expect((await getCastFreeRanges(aoi.castId, s.shopIds.komaki, at(date, "12:00"), at(date, "20:00"))).length).toBeGreaterThan(0);
      await expect(webHold("komaki", aoi.castId, date, "16:00")).resolves.toMatchObject({ bookingNo: expect.any(Number) });
    });

    it("自动恢复时刻到了即视为恢复，下一次暂停能重新开始", async () => {
      await tx((c) => pauseAccepting(c, aoi, new Date(Date.now() + 3600_000)));
      const st = await getPauseState(aoi.castId);
      expect(st.paused && st.resumeAt).toBeTruthy();
      await tx((c) => resumeAccepting(c, aoi));
      // 模拟到点：直接造一条已过期的未收尾记录
      await sql(
        `INSERT INTO cast_booking_pauses (cast_id, started_at, resume_at, created_by)
         VALUES ($1, now() - interval '2 hours', now() - interval '1 hour', $2)`,
        [aoi.castId, aoi.id],
      );
      expect((await getPauseState(aoi.castId)).paused).toBe(false);
      await tx((c) => pauseAccepting(c, aoi, null));
      expect((await getPauseState(aoi.castId)).paused).toBe(true);
      await expect(tx((c) => pauseAccepting(c, aoi, new Date(Date.now() - 1000)))).resolves.toBeUndefined(); // 已在暂停中：原样
      await tx((c) => resumeAccepting(c, aoi));
      await expect(tx((c) => pauseAccepting(c, aoi, new Date(Date.now() - 1000)))).rejects.toMatchObject({ code: "bad_resume_time" });
    });
  });

  describe("当班任务", () => {
    it("跨店列出本人当日任务：仮予約不出；不含电话/姓名；他人的单看不到", async () => {
      const date = nextDate();
      await confirmedShift(aoi, "komaki", date, "12:00", "17:00");
      await confirmedShift(aoi, "nagoya", date, "19:00", "25:00");
      const a = await phoneOrder("komaki", aoi.castId, date, "13:00");
      const b = await phoneOrder("nagoya", aoi.castId, date, "20:00");
      await webHold("nagoya", aoi.castId, date, "23:00");

      const tasks = await listMyTasks(aoi.castId, date);
      expect(tasks.map((t) => t.bookingId)).toEqual([a.bookingId, b.bookingId]);
      expect(tasks.map((t) => [t.shopName, t.isOuen])).toEqual([
        ["テスト小牧店", false],
        ["テスト名古屋店", true],
      ]);
      expect(tasks[0].lines.map((l) => l.kind)).toContain("course");
      const json = JSON.stringify(tasks);
      for (const leak of ["08011112222", "1112222", "テスト客", "phone", "customer"]) expect(json).not.toContain(leak);
      expect(await listMyTasks(hinata.castId, date)).toEqual([]);
    });

    it("辞退：勤務店生成待办，订单状态不动；他人的单/已结束的单/重复辞退被拒", async () => {
      const date = nextDate();
      await confirmedShift(aoi, "nagoya", date, "19:00", "25:00");
      const bk = await phoneOrder("nagoya", aoi.castId, date, "20:00");

      await expect(tx((c) => declineMyTask(c, hinata, bk.bookingId, "safety", null))).rejects.toMatchObject({ code: "not_own_booking" });
      await tx((c) => declineMyTask(c, aoi, bk.bookingId, "safety", "前回トラブルのあったお客様"));
      await expect(tx((c) => declineMyTask(c, aoi, bk.bookingId, "other", null))).rejects.toMatchObject({ code: "already_declined" });

      const followups = (await listOpenFollowups(pool, s.shopIds.nagoya)).filter((f) => f.bookingId === bk.bookingId);
      expect(followups.map((f) => f.reason)).toEqual(["cast_declined"]);
      expect((await listOpenFollowups(pool, s.shopIds.komaki)).some((f) => f.bookingId === bk.bookingId)).toBe(false);
      const [row] = await sql<{ status: string }>("SELECT status FROM bookings WHERE id = $1", [bk.bookingId]);
      expect(row.status).toBe("confirmed");
      const [task] = (await listMyTasks(aoi.castId, date)).filter((t) => t.bookingId === bk.bookingId);
      expect(task.declined?.reasonKind).toBe("safety");

      const done = await phoneOrder("nagoya", aoi.castId, date, "23:00");
      await tx(
        async (c) => {
          await k.dispatch(c, done.bookingId, staff("nagoya"));
          await k.startService(c, done.bookingId);
          await k.complete(c, done.bookingId, at(date, "24:00"));
        },
        { id: staff("nagoya"), role: "staff", source: "phone" },
      );
      await expect(tx((c) => declineMyTask(c, aoi, done.bookingId, "health", null))).rejects.toMatchObject({ code: "not_declinable" });
    });

    it("应用内提醒：只回本人的确定任务与待回答的応援（无客人信息）；辞退的、别人的不出现", async () => {
      const date = nextDate();
      const now = at(date, "10:00");
      const ouen = await tx((c) => requestMyShift(c, aoi, { shopId: s.shopIds.nagoya, businessDate: date, start: "19:00", end: "25:00" }));
      let st = await getMyAlertState(aoi.castId, now);
      expect(st.ouenPending.map((x) => x.shiftId)).toContain(ouen.shiftId);

      await tx((c) => approveShift(c, ouen.shiftId, manager("nagoya")));
      await tx((c) => approveShift(c, ouen.shiftId, manager("komaki")));
      await tx((c) => respondMyOuen(c, aoi, ouen.shiftId, "acknowledged", null));
      const kept = await phoneOrder("nagoya", aoi.castId, date, "20:00");
      const declined = await phoneOrder("nagoya", aoi.castId, date, "22:00");
      await tx((c) => declineMyTask(c, aoi, declined.bookingId, "health", null));

      st = await getMyAlertState(aoi.castId, now);
      expect(st.ouenPending.map((x) => x.shiftId)).not.toContain(ouen.shiftId);
      const ids = st.tasks.map((x) => x.bookingId);
      expect(ids).toContain(kept.bookingId);
      expect(ids).not.toContain(declined.bookingId);
      expect(Object.keys(st.tasks[0]).sort()).toEqual(["bookingId", "startsAt"]);
      expect((await getMyAlertState(hinata.castId, now)).tasks.map((x) => x.bookingId)).not.toContain(kept.bookingId);
    });
  });
});
