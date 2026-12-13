import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import * as k from "@/server/booking/kernel";
import { createPriceQuote } from "@/server/pricing/repo";
import {
  approveShift,
  decideShiftCancel,
  listOpenFollowups,
  listPendingApprovals,
  registerAbsence,
  rejectShift,
  requestShift,
  requestShiftCancel,
  respondToOuenShift,
} from "@/server/dispatch/shifts";
import {
  accrueSettlement,
  getCastBackStatement,
  getInterShopMatrix,
  getOuenOutReport,
  getShopDailyReport,
  listCastTasksAtShop,
  reverseSettlement,
} from "@/server/dispatch/settlement";
import { getCastFreeRanges } from "@/server/dispatch/availability";
import { loadUserById } from "@/server/users";
import { closePool } from "@/server/db";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 计划书 v1.2 §15（跨店派遣・応援出勤）验收 ①–⑤，以及双店长确认、请假停工、异动。
 * 女孩「あおい」所属小牧，去名古屋応援；法人默认移动缓冲 60 分，岐阜⇔爱知两店 90 分（种子设定）。
 * 用真实数据库时钟；只用种子范围之后的营业日。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("§15 跨店派遣（応援出勤）", () => {
  let s: SeedResult;
  let pool: Pool;
  let dayNo = 9;
  const nextDate = () => addDays(s.startDate, dayNo++);
  const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));
  const manager = (shop: string) => s.userIds[`${shop}.manager`];
  const staff = (shop: string) => s.userIds[`${shop}.staff`];
  const system: k.Actor = { id: null, role: "system", source: "system" };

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

  /** 各店最短コース（小牧/名古屋 60 分、岐阜 50 分） */
  let course60: Record<string, string> = {};

  /** 走正式流程排班：申请 → 勤務店店长确认 →（応援时）所属店店长确认 */
  async function scheduleShift(shop: string, cast: string, date: string, from: string, to: string) {
    return tx(system, async (c) => {
      const r = await requestShift(c, {
        castId: s.castIds[cast],
        shopId: s.shopIds[shop],
        startsAt: at(date, from),
        endsAt: at(date, to),
        enteredBy: s.userIds[`cast.${cast}`],
      });
      let st = await approveShift(c, r.shiftId, manager(shop));
      if (r.isOuen) st = await approveShift(c, r.shiftId, manager(s.homeShopOf[cast]));
      expect(st).toBe("confirmed");
      return r.shiftId;
    });
  }

  /** 电话确定单（店员当场确认）；价格用勤務店的价格簿 */
  async function phoneOrder(shop: string, cast: string, date: string, from: string) {
    return tx({ id: staff(shop), role: "staff", source: "phone" }, async (c) => {
      const startsAt = at(date, from);
      const q = await createPriceQuote(c, s.shopIds[shop], {
        startAt: startsAt,
        courseId: course60[shop],
        nomination: "main",
        castId: s.castIds[cast],
      });
      const r = await k.createConfirmed(c, staff(shop), {
        shopId: s.shopIds[shop],
        castId: s.castIds[cast],
        startsAt,
        endsAt: new Date(startsAt.getTime() + q.courseMinutes * 60_000),
        channel: "phone",
        phone: "08011112222",
        priceQuoteId: q.id,
      });
      const amount = (kind: string) => q.lines.find((l) => l.kind === kind)?.amountYen;
      return { ...r, totalYen: q.totalYen, courseYen: amount("course"), nominationYen: amount("nomination") };
    });
  }

  async function webHold(shop: string, cast: string, date: string, from: string) {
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
        phone: "09000000000",
        priceQuoteId: q.id,
      });
    });
  }

  async function completeOrder(shop: string, bookingId: string, endsAt: Date) {
    await tx({ id: staff(shop), role: "staff", source: "phone" }, async (c) => {
      await k.dispatch(c, bookingId, staff(shop));
      await k.startService(c, bookingId);
      await k.complete(c, bookingId, endsAt);
    });
  }

  const shopRef = async (slug: string) => {
    const [r] = await sql<{ id: string; corporation_id: string; day_cutoff_hour: number }>(
      "SELECT id, corporation_id, day_cutoff_hour FROM shops WHERE slug = $1",
      [slug],
    );
    return { id: r.id, corporationId: r.corporation_id, dayCutoffHour: r.day_cutoff_hour };
  };
  const user = async (login: string) => (await loadUserById(s.userIds[login]))!;

  beforeAll(async () => {
    s = await resetTestDatabase(new Date());
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 10, options: "-c TimeZone=Asia/Tokyo" });
    await sql("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
    const rows = await sql<{ slug: string; id: string }>(
      "SELECT s.slug, c.id FROM courses c JOIN shops s ON s.id = c.shop_id WHERE c.minutes = 60",
    );
    course60 = Object.fromEntries(rows.map((r) => [r.slug, r.id]));
    course60.gifu = (await sql<{ id: string }>("SELECT id FROM courses WHERE shop_id = $1 AND minutes = 50", [s.shopIds.gifu]))[0].id;
  });
  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  // ───────────── 双店长确认 ─────────────
  describe("応援的发起与批准", () => {
    it("応援班次：受入店店长确认后仍是申请中，「待我店确认」出现在所属店；所属店店长确认后才生效", async () => {
      const date = nextDate();
      const r = await tx(system, (c) =>
        requestShift(c, {
          castId: s.castIds.aoi,
          shopId: s.shopIds.nagoya,
          startsAt: at(date, "20:00"),
          endsAt: at(date, "24:00"),
          enteredBy: staff("nagoya"),
          proxyReason: "店長間で調整済み",
        }),
      );
      expect(r.isOuen).toBe(true);
      const both = async (shop: string) =>
        (await listPendingApprovals(pool, s.shopIds[shop])).filter((p) => p.shiftId === r.shiftId).map((p) => p.side);
      expect(await both("nagoya")).toEqual(["host"]);
      expect(await both("komaki")).toEqual(["home"]);

      // 店员不能批；他店（岐阜）店长不能批
      for (const u of [staff("nagoya"), manager("gifu")]) {
        await expect(tx(system, (c) => approveShift(c, r.shiftId, u))).rejects.toMatchObject({ code: "not_shop_manager" });
      }
      expect(await tx(system, (c) => approveShift(c, r.shiftId, manager("nagoya")))).toBe("requested");
      expect(await both("nagoya")).toEqual([]);
      expect(await both("komaki")).toEqual(["home"]);
      // 同一侧不能批两次
      await expect(tx(system, (c) => approveShift(c, r.shiftId, manager("nagoya")))).rejects.toMatchObject({
        code: "not_shop_manager",
      });
      expect(await tx(system, (c) => approveShift(c, r.shiftId, manager("komaki")))).toBe("confirmed");

      // 女孩端：可见并可确认/提出异议
      await tx(system, (c) => respondToOuenShift(c, r.shiftId, s.castIds.aoi, "objected", "体調が不安"));
      const [row] = await sql<{ status: string; cast_response: string }>(
        "SELECT status, cast_response FROM shifts WHERE id = $1",
        [r.shiftId],
      );
      expect(row).toEqual({ status: "confirmed", cast_response: "objected" }); // 异议不自动撤班
      // 别人的班次回应不了
      await expect(tx(system, (c) => respondToOuenShift(c, r.shiftId, s.castIds.hinata, "acknowledged"))).rejects.toMatchObject(
        { code: "not_found" },
      );
    });

    it("任一侧店长驳回 → rejected，不占时间；普通班次只需本店店长", async () => {
      const date = nextDate();
      const r = await tx(system, (c) =>
        requestShift(c, {
          castId: s.castIds.aoi,
          shopId: s.shopIds.nagoya,
          startsAt: at(date, "20:00"),
          endsAt: at(date, "24:00"),
          enteredBy: s.userIds["cast.aoi"],
        }),
      );
      await tx(system, (c) => rejectShift(c, r.shiftId, manager("komaki"), "小牧が人手不足"));
      expect((await sql<{ status: string }>("SELECT status FROM shifts WHERE id = $1", [r.shiftId]))[0].status).toBe("rejected");
      // 驳回的不占位：同一时段可在名古屋重新申请
      await scheduleShift("nagoya", "aoi", date, "20:00", "24:00");

      const p = await tx(system, (c) =>
        requestShift(c, {
          castId: s.castIds.hinata,
          shopId: s.shopIds.komaki,
          startsAt: at(date, "12:00"),
          endsAt: at(date, "16:00"),
          enteredBy: s.userIds["cast.hinata"],
        }),
      );
      expect(p.isOuen).toBe(false);
      expect(await tx(system, (c) => approveShift(c, p.shiftId, manager("komaki")))).toBe("confirmed");
    });
  });

  // ───────────── 验收 ① ─────────────
  describe("验收①：同日两店两段班次与移动缓冲", () => {
    it("小牧 14:00–18:00、名古屋 20:00–24:00 可建；缓冲不足的班次被拒；缓冲内不可约", async () => {
      const date = nextDate();
      await scheduleShift("komaki", "aoi", date, "14:00", "18:00");
      await scheduleShift("nagoya", "aoi", date, "20:00", "24:00");

      // 18:00 后 60 分内不能在别店开班（18:30 起 → 缓冲只有 30 分）；同店（小牧）接着排不受缓冲限制
      await expect(scheduleShift("nagoya", "aoi", date, "18:30", "19:30")).rejects.toMatchObject({
        code: "travel_buffer_violated",
      });
      // 岐阜⇔小牧/名古屋按店对覆盖为 90 分：名古屋 24:00 结束后 25:00 起的岐阜班也不行
      await expect(scheduleShift("gifu", "aoi", date, "25:00", "25:50")).rejects.toMatchObject({
        code: "travel_buffer_violated",
      });

      // 缓冲（18:00–20:00 之间）任何一店都不可约
      await expect(phoneOrder("nagoya", "aoi", date, "18:30")).rejects.toMatchObject({ code: "no_shift_at_shop" });
      await expect(phoneOrder("komaki", "aoi", date, "18:30")).rejects.toMatchObject({ code: "no_shift_at_shop" });
      // 两段班次内各自可约（价格各按勤務店）
      const k1 = await phoneOrder("komaki", "aoi", date, "16:00");
      const n1 = await phoneOrder("nagoya", "aoi", date, "20:00");
      expect([k1.courseYen, k1.nominationYen]).toEqual([15000, 2000]);
      expect([n1.courseYen, n1.nominationYen]).toEqual([18000, 3000]);
      const free = await getCastFreeRanges(s.castIds.aoi, s.shopIds.nagoya, at(date, "06:00"), at(date, "30:00"));
      expect(free.every((r) => r.from >= at(date, "20:00"))).toBe(true);
    });
  });

  describe("移动缓冲的并发", () => {
    it("两店同时申请间隔不足缓冲的班次（各 10 次）→ 只成一边", async () => {
      const date = nextDate();
      const req = (shop: string, from: string, to: string) =>
        tx(system, (c) =>
          requestShift(c, {
            castId: s.castIds.aoi,
            shopId: s.shopIds[shop],
            startsAt: at(date, from),
            endsAt: at(date, to),
            enteredBy: s.userIds["cast.aoi"],
          }),
        );
      const results = await Promise.allSettled(
        Array.from({ length: 20 }, (_, i) => (i % 2 ? req("komaki", "12:00", "17:00") : req("nagoya", "17:30", "22:00"))),
      );
      const ok = results.filter((r) => r.status === "fulfilled");
      expect(ok.length).toBe(1);
      const codes = new Set(results.filter((r) => r.status === "rejected").map((r) => (r as PromiseRejectedResult).reason.code));
      // 同店重复 → 排他约束；跨店缓冲不足 → FS060
      for (const c of codes) expect(["shift_overlap", "travel_buffer_violated"]).toContain(c);
    });
  });

  // ───────────── 验收 ② ─────────────
  describe("验收②：A 店被约的时段，B 店同时间段不可约", () => {
    it("小牧的占用（含缓冲）从名古屋的空档里扣掉；直接下单也被拒", async () => {
      const date = nextDate();
      // 店对缓冲临时设为 0，造出两店相邻的班次，验证占用按人跨店扣减
      const [x, y] = [s.shopIds.komaki, s.shopIds.nagoya].sort();
      await sql(
        "INSERT INTO shop_travel_buffers (corporation_id, shop_a_id, shop_b_id, minutes) VALUES ($1, $2, $3, 0)",
        [s.corporationId, x, y],
      );
      try {
        await scheduleShift("komaki", "aoi", date, "12:00", "17:00");
        await scheduleShift("nagoya", "aoi", date, "17:00", "22:00");
      } finally {
        await sql("DELETE FROM shop_travel_buffers WHERE shop_a_id = $1 AND shop_b_id = $2", [x, y]);
      }
      await phoneOrder("komaki", "aoi", date, "16:00"); // 占用 15:45–17:15
      const free = await getCastFreeRanges(s.castIds.aoi, s.shopIds.nagoya, at(date, "06:00"), at(date, "30:00"));
      expect(free).toEqual([{ from: at(date, "17:15"), to: at(date, "22:00") }]);
      await expect(phoneOrder("nagoya", "aoi", date, "17:00")).rejects.toMatchObject({ code: "slot_taken" });
      const freeK = await getCastFreeRanges(s.castIds.aoi, s.shopIds.komaki, at(date, "06:00"), at(date, "30:00"));
      expect(freeK).toEqual([{ from: at(date, "12:00"), to: at(date, "15:45") }]);
    });
  });

  // ───────────── 验收 ③④ ─────────────
  describe("验收③④：营收进勤務店、バック进本人明细、所属店查得到応援人次；受入店看不到别店", () => {
    it("完了即写结算分录；报表与权限按店隔离", async () => {
      const date = nextDate();
      await scheduleShift("komaki", "aoi", date, "12:00", "17:00");
      await scheduleShift("nagoya", "aoi", date, "19:00", "24:00");
      const k1 = await phoneOrder("komaki", "aoi", date, "13:00");
      const n1 = await phoneOrder("nagoya", "aoi", date, "20:00");
      await completeOrder("komaki", k1.bookingId, at(date, "14:00"));
      await completeOrder("nagoya", n1.bookingId, at(date, "21:00"));

      const [st] = await sql<{
        working_shop_id: string;
        home_shop_id: string;
        is_ouen: boolean;
        revenue_yen: number;
        back_yen: number;
      }>("SELECT working_shop_id, home_shop_id, is_ouen, revenue_yen, back_yen FROM booking_settlements WHERE booking_id = $1", [
        n1.bookingId,
      ]);
      // 名古屋 60 分 18,000 + 本指名 3,000；合同：コース 50%＋指名料 100% → 9,000 + 3,000
      expect(st).toEqual({
        working_shop_id: s.shopIds.nagoya,
        home_shop_id: s.shopIds.komaki,
        is_ouen: true,
        revenue_yen: 21000,
        back_yen: 12000,
      });

      const nagoya = await shopRef("nagoya");
      const komaki = await shopRef("komaki");
      // ③ 营收进勤務店日报
      const nDaily = (await getShopDailyReport(await user("nagoya.manager"), nagoya, date, date))!;
      expect(nDaily).toEqual([{ businessDate: date, bookings: 1, ouenBookings: 1, revenueYen: 21000, backYen: 12000, backPending: 0 }]);
      const kDaily = (await getShopDailyReport(await user("komaki.manager"), komaki, date, date))!;
      // 小牧土日祝有时间带加价（按营业日判定），营收取快照总额
      expect(kDaily[0]).toMatchObject({ bookings: 1, ouenBookings: 0, revenueYen: k1.totalYen });
      // ③ バック进本人明细（跨店合并，标勤務店）
      const mine = (await getCastBackStatement(await user("cast.aoi"), s.castIds.aoi, date, date))!;
      expect(mine.map((m) => [m.workingShopName, m.isOuen, m.backYen])).toEqual([
        ["テスト小牧店", false, 7500 + 2000],
        ["テスト名古屋店", true, 12000],
      ]);
      // ③ 所属店报表能单独查到応援人次
      const out = (await getOuenOutReport(await user("komaki.manager"), komaki, date, date))!;
      expect(out).toEqual([
        { businessDate: date, workingShopId: s.shopIds.nagoya, workingShopName: "テスト名古屋店", shifts: 1, casts: 1, bookings: 1 },
      ]);
      // 店间矩阵（本部/经理）
      const matrix = (await getInterShopMatrix(await user("finance"), date, date))!;
      expect(matrix.find((m) => m.homeShopId === s.shopIds.komaki && m.workingShopId === s.shopIds.nagoya)).toMatchObject({
        bookings: 1,
        revenueYen: 21000,
      });

      // ④ 受入店（名古屋）看応援女孩：只有本店的单，没有小牧的单、金额与报酬
      const tasks = (await listCastTasksAtShop(await user("nagoya.staff"), nagoya, s.castIds.aoi, date))!;
      expect(tasks.map((t) => t.bookingId)).toEqual([n1.bookingId]);
      expect(JSON.stringify(tasks)).not.toMatch(/amountYen|total|back/i);
      expect(await listCastTasksAtShop(await user("nagoya.staff"), komaki, s.castIds.aoi, date)).toBeNull();
      expect(await getCastBackStatement(await user("nagoya.manager"), s.castIds.aoi, date, date)).toBeNull();
      // 所属店可看在本店发生的分录，応援分录仍不可见。
      const homeStatement = (await getCastBackStatement(await user("komaki.manager"), s.castIds.aoi, date, date))!;
      expect(homeStatement.map((line) => line.bookingId)).toEqual([k1.bookingId]);
      expect(await getCastBackStatement(await user("cast.hinata"), s.castIds.aoi, date, date)).toBeNull();
      expect(await getShopDailyReport(await user("nagoya.manager"), komaki, date, date)).toBeNull();
      expect(await getOuenOutReport(await user("nagoya.manager"), komaki, date, date)).toBeNull();
      expect(await getInterShopMatrix(await user("nagoya.manager"), date, date)).toBeNull();
      expect(await getCastBackStatement(await user("finance"), s.castIds.aoi, date, date)).toHaveLength(2);

      // 已结算的单不改写：冲正后重新计提
      const [acc] = await sql<{ id: string }>(
        "SELECT id FROM booking_settlements WHERE booking_id = $1 AND entry_kind = 'accrual'",
        [n1.bookingId],
      );
      await expect(sql("UPDATE booking_settlements SET back_yen = 0 WHERE id = $1", [acc.id])).rejects.toMatchObject({
        code: "P0001",
      });
      expect(await tx(system, (c) => accrueSettlement(c, n1.bookingId))).toBeNull(); // 已有有效计提
      await tx(system, (c) => reverseSettlement(c, Number(acc.id), "テスト冲正"));
      await expect(tx(system, (c) => reverseSettlement(c, Number(acc.id), "二重"))).rejects.toMatchObject({
        code: "settlement_already_reversed",
      });
      expect(await tx(system, (c) => accrueSettlement(c, n1.bookingId))).not.toBeNull();
      const again = (await getShopDailyReport(await user("nagoya.manager"), nagoya, date, date))!;
      expect(again[0]).toMatchObject({ bookings: 1, revenueYen: 21000, backYen: 12000 });
    });
  });

  // ───────────── 验收 ⑤ ─────────────
  describe("验收⑤：応援班次取消走双店长审批，受影响订单全部生成待办", () => {
    it("名古屋店长申请取消 → 待小牧店长批准；批准后班次取消，名古屋该班次内的单逐单生成待办，小牧的单不受影响", async () => {
      const date = nextDate();
      await scheduleShift("komaki", "aoi", date, "12:00", "17:00");
      const shiftId = await scheduleShift("nagoya", "aoi", date, "19:00", "24:00");
      const kOrder = await phoneOrder("komaki", "aoi", date, "13:00");
      const n1 = await phoneOrder("nagoya", "aoi", date, "19:30");
      const n2 = await webHold("nagoya", "aoi", date, "21:30"); // 仮予約也要联系

      // 绕过审批直接改状态 → 拒绝
      await expect(sql("UPDATE shifts SET status = 'cancelled' WHERE id = $1", [shiftId])).rejects.toMatchObject({
        code: "FS066",
      });
      const req = await tx(system, (c) => requestShiftCancel(c, shiftId, manager("nagoya"), "受入店都合"));
      expect(req.status).toBe("pending");
      await expect(tx(system, (c) => requestShiftCancel(c, shiftId, manager("komaki"), "重複"))).rejects.toMatchObject({
        code: "cancel_already_pending",
      });
      expect(
        (await listPendingApprovals(pool, s.shopIds.komaki)).some((p) => p.action === "cancel" && p.cancelRequestId === req.requestId),
      ).toBe(true);
      expect(await listOpenFollowups(pool, s.shopIds.nagoya)).toEqual([]); // 未批准前不生成

      expect(await tx(system, (c) => decideShiftCancel(c, req.requestId, manager("komaki"), true))).toBe("approved");
      const nTasks = await listOpenFollowups(pool, s.shopIds.nagoya);
      expect(nTasks.map((t) => t.bookingId).sort()).toEqual([n1.bookingId, n2.bookingId].sort());
      expect(nTasks.every((t) => t.reason === "ouen_shift_cancelled")).toBe(true);
      expect((await listOpenFollowups(pool, s.shopIds.komaki)).some((t) => t.bookingId === kOrder.bookingId)).toBe(false);
    });

    it("驳回取消申请 → 班次照常有效", async () => {
      const date = nextDate();
      const shiftId = await scheduleShift("nagoya", "aoi", date, "19:00", "24:00");
      const req = await tx(system, (c) => requestShiftCancel(c, shiftId, staff("nagoya"), "店員から"));
      expect(req.status).toBe("pending"); // 店员申请：两侧都待批
      expect(await tx(system, (c) => decideShiftCancel(c, req.requestId, manager("komaki"), false, "取消不可"))).toBe("rejected");
      expect((await sql<{ status: string }>("SELECT status FROM shifts WHERE id = $1", [shiftId]))[0].status).toBe("confirmed");
    });
  });

  // ───────────── 请假 / 停工 ─────────────
  describe("请假/临时停工按人生效于全店", () => {
    it("全店未确认班次冻结、已约订单逐单待办、期间不可约也不可排班", async () => {
      const date = nextDate();
      await scheduleShift("komaki", "aoi", date, "12:00", "17:00");
      const n1Shift = await scheduleShift("nagoya", "aoi", date, "19:00", "24:00");
      const pending = await tx(system, (c) =>
        requestShift(c, {
          castId: s.castIds.aoi,
          shopId: s.shopIds.komaki,
          startsAt: at(addDays(date, 1), "12:00"),
          endsAt: at(addDays(date, 1), "17:00"),
          enteredBy: s.userIds["cast.aoi"],
        }),
      );
      const kOrder = await phoneOrder("komaki", "aoi", date, "13:00");
      const nOrder = await phoneOrder("nagoya", "aoi", date, "20:00");

      await tx(system, (c) =>
        registerAbsence(c, {
          castId: s.castIds.aoi,
          kind: "leave",
          from: at(date, "06:00"),
          to: at(addDays(date, 2), "06:00"),
          reason: "体調不良",
          createdBy: manager("komaki"),
        }),
      );
      const [p] = await sql<{ status: string }>("SELECT status FROM shifts WHERE id = $1", [pending.shiftId]);
      expect(p.status).toBe("frozen");
      const [conf] = await sql<{ status: string }>("SELECT status FROM shifts WHERE id = $1", [n1Shift]);
      expect(conf.status).toBe("confirmed"); // 已确认的班次与订单交给店员逐单处理
      expect((await listOpenFollowups(pool, s.shopIds.komaki)).filter((t) => t.reason === "cast_absence").map((t) => t.bookingId)).toEqual([
        kOrder.bookingId,
      ]);
      expect((await listOpenFollowups(pool, s.shopIds.nagoya)).filter((t) => t.reason === "cast_absence").map((t) => t.bookingId)).toEqual([
        nOrder.bookingId,
      ]);
      await expect(phoneOrder("komaki", "aoi", date, "15:00")).rejects.toMatchObject({ code: "cast_absent" });
      await expect(scheduleShift("gifu", "aoi", addDays(date, 1), "19:00", "20:00")).rejects.toMatchObject({ code: "cast_absent" });
      expect(await getCastFreeRanges(s.castIds.aoi, s.shopIds.komaki, at(date, "06:00"), at(date, "30:00"))).toEqual([]);
    });
  });

  // ───────────── 异动 ─────────────
  describe("異動（所属店变更）", () => {
    it("只改所属属性并留历史；已有订单与结算上的所属店快照不改写；之后的小牧班次变成応援", async () => {
      const date = nextDate();
      await scheduleShift("gifu", "rin", date, "12:00", "17:00");
      const order = await phoneOrder("gifu", "rin", date, "13:00");
      await tx({ id: s.userIds.hq, role: "staff", source: "system" }, (c) =>
        c.query("UPDATE casts SET home_shop_id = $2 WHERE id = $1", [s.castIds.rin, s.shopIds.komaki]),
      );
      const [h] = await sql<{ from_shop_id: string; to_shop_id: string; changed_by: string }>(
        "SELECT from_shop_id, to_shop_id, changed_by FROM cast_home_shop_history WHERE cast_id = $1",
        [s.castIds.rin],
      );
      expect(h).toEqual({ from_shop_id: s.shopIds.gifu, to_shop_id: s.shopIds.komaki, changed_by: s.userIds.hq });
      const [b] = await sql<{ home_shop_id: string; is_ouen: boolean }>(
        "SELECT home_shop_id, is_ouen FROM bookings WHERE id = $1",
        [order.bookingId],
      );
      expect(b).toEqual({ home_shop_id: s.shopIds.gifu, is_ouen: false });
      const [old] = await sql<{ home_shop_id: string; is_ouen: boolean }>(
        "SELECT home_shop_id, is_ouen FROM shifts WHERE cast_id = $1 AND shop_id = $2 AND lower(period) = $3",
        [s.castIds.rin, s.shopIds.gifu, at(date, "12:00")],
      );
      expect(old).toEqual({ home_shop_id: s.shopIds.gifu, is_ouen: false });
      // 之后在岐阜出勤就是応援（需小牧＝新所属店店长确认）
      const r = await tx(system, (c) =>
        requestShift(c, {
          castId: s.castIds.rin,
          shopId: s.shopIds.gifu,
          startsAt: at(addDays(date, 1), "12:00"),
          endsAt: at(addDays(date, 1), "17:00"),
          enteredBy: s.userIds["cast.rin"],
        }),
      );
      expect(r.isOuen).toBe(true);
    });
  });
});
