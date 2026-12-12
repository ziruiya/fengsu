import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import * as k from "@/server/booking/kernel";
import { createPriceQuote } from "@/server/pricing/repo";
import { BookingError, type Actor } from "@/server/booking/kernel";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 预约内核验收（施工计划书 §11 一期验收 ①③④⑦，并覆盖 ② 跨店不重叠与三店隔离）。
 * 用真实数据库时钟：种子以「现在」为起点，测试只用种子范围之后的营业日，自己插入出勤，互不干扰。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
// 并发与竞速用例在 CI 共享机上较慢（20 个连接同时建立），放宽单例超时
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("预约内核", () => {
  let s: SeedResult;
  let pool: Pool;
  let dayNo = 8; // 每个用例取一个新的营业日（种子只排了 7 天）
  const nextDate = () => addDays(s.startDate, dayNo++);
  const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));
  const staff = (shop: string) => s.userIds[`${shop}.staff`];
  const castId = (cast: string) => s.castIds[cast];
  const manager = (shop: string) => s.userIds[`${shop}.manager`];

  const guest: Actor = { id: null, role: "guest", source: "web" };
  const staffActor = (shop: string, source: Actor["source"] = "phone"): Actor => ({
    id: staff(shop),
    role: "staff",
    source,
  });

  /** 一个操作＝一个事务（独立连接），模拟并发的独立请求 */
  async function tx<T>(actor: Actor, fn: (c: PoolClient) => Promise<T>): Promise<T> {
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

  /** 同一事务内用计价引擎生成与预约一致的报价快照（コース按时长选） */
  let courseIds: Record<string, string> = {};
  async function quoteIn(
    c: PoolClient,
    shop: string,
    cast: string | null,
    startsAt: Date,
    endsAt: Date,
    dispatchAreaId: string | null = null,
  ): Promise<string> {
    const minutes = (endsAt.getTime() - startsAt.getTime()) / 60_000;
    const courseId = courseIds[`${shop}:${minutes}`];
    if (!courseId) throw new Error(`no ${minutes}-minute course in ${shop}`);
    const q = await createPriceQuote(
      c,
      s.shopIds[shop],
      {
        startAt: startsAt,
        courseId,
        nomination: cast ? "main" : "free",
        castId: cast ? castId(cast) : null,
        dispatchAreaId,
      },
      {},
    );
    return q.id;
  }

  /** 已生效的班次（勤務店店长确认；応援另需所属店店长确认） */
  const addShiftAt = (shop: string, cast: string, from: Date, to: Date) =>
    sql(
      `INSERT INTO shifts (shop_id, cast_id, period, status, host_approved_by, host_approved_at,
                           home_approved_by, home_approved_at)
       VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, now(), $6, CASE WHEN $6::uuid IS NULL THEN NULL ELSE now() END)`,
      [s.shopIds[shop], castId(cast), from, to, manager(shop), s.homeShopOf[cast] === shop ? null : manager(s.homeShopOf[cast])],
    );
  const addShift = (shop: string, cast: string, date: string, from: string, to: string) =>
    addShiftAt(shop, cast, at(date, from), at(date, to));
  /** 两店之间的移动缓冲临时改为 0（验证缓冲关掉时，预约的排他约束仍按人跨店兜底） */
  async function withTravelBuffer<T>(a: string, b: string, minutes: number, fn: () => Promise<T>): Promise<T> {
    const [x, y] = [s.shopIds[a], s.shopIds[b]].sort();
    await sql(
      `INSERT INTO shop_travel_buffers (corporation_id, shop_a_id, shop_b_id, minutes) VALUES ($1, $2, $3, $4)
       ON CONFLICT (shop_a_id, shop_b_id) DO UPDATE SET minutes = EXCLUDED.minutes`,
      [s.corporationId, x, y, minutes],
    );
    try {
      return await fn();
    } finally {
      await sql("DELETE FROM shop_travel_buffers WHERE shop_a_id = $1 AND shop_b_id = $2", [x, y]);
    }
  }

  const hold = (shop: string, cast: string, date: string, from: string, to: string, extra: Partial<k.HoldInput> = {}) =>
    tx(guest, async (c) =>
      k.createHold(c, {
        shopId: s.shopIds[shop],
        castId: castId(cast),
        startsAt: at(date, from),
        endsAt: at(date, to),
        channel: "web",
        phone: "09000000000",
        customerName: "テスト客",
        priceQuoteId:
          extra.priceQuoteId ??
          (await quoteIn(c, shop, cast, at(date, from), at(date, to), extra.dispatchAreaId ?? null)),
        ...extra,
      }),
    );

  const phoneOrder = (shop: string, cast: string, date: string, from: string, to: string) =>
    tx(staffActor(shop), async (c) =>
      k.createConfirmed(c, staff(shop), {
        shopId: s.shopIds[shop],
        castId: castId(cast),
        startsAt: at(date, from),
        endsAt: at(date, to),
        channel: "phone",
        phone: "08011112222",
        priceQuoteId: await quoteIn(c, shop, cast, at(date, from), at(date, to)),
      }),
    );

  const booking = async (id: string) =>
    (
      await sql<{
        status: k.BookingStatus;
        starts_at: Date;
        ends_at: Date;
        occupied: string;
        price_quote_id: string;
        cast_id: string;
        hold_expires_at: Date | null;
        confirmed_at: Date | null;
        confirmed_by: string | null;
      }>("SELECT * FROM bookings WHERE id = $1", [id])
    )[0];
  const events = (id: string) =>
    sql<{ kind: string; from_status: string | null; to_status: string | null; actor_id: string | null; actor_role: string; source: string }>(
      "SELECT kind, from_status, to_status, actor_id, actor_role, source FROM booking_events WHERE booking_id = $1 ORDER BY id",
      [id],
    );
  const occupying = (castKey: string) =>
    sql<{ id: string; shop_id: string }>(
      `SELECT id, shop_id FROM bookings WHERE cast_id = $1 AND booking_status_occupies(status)`,
      [castId(castKey)],
    );
  const setExpiry = (id: string, expr: string) =>
    tx({ id: null, role: "system", source: "system" }, (c) =>
      c.query(`UPDATE bookings SET hold_expires_at = ${expr} WHERE id = $1`, [id]),
    );
  /** 微秒精度比较（JS Date 只有毫秒） */
  const confirmedBeforeDeadline = async (id: string) =>
    (await sql<{ ok: boolean }>("SELECT confirmed_at < hold_expires_at AS ok FROM bookings WHERE id = $1", [id]))[0].ok;
  const errCode = (r: PromiseSettledResult<unknown>) =>
    r.status === "rejected" ? (r.reason as BookingError).code : "ok";
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  beforeAll(async () => {
    s = await resetTestDatabase(new Date());
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 30, options: "-c TimeZone=Asia/Tokyo" });
    // 测试不依赖跑测试时的钟点：店员值班覆盖整个营业日（值班时段规则另有专门用例）
    await sql("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
    const rows = await sql<{ slug: string; minutes: number; id: string }>(
      "SELECT s.slug, c.minutes, c.id FROM courses c JOIN shops s ON s.id = c.shop_id",
    );
    courseIds = Object.fromEntries(rows.map((r) => [`${r.slug}:${r.minutes}`, r.id]));
  });
  afterAll(async () => {
    await pool?.end();
  });

  // ───────────── ① 网页与电话同时抢同一区间只成一单 ─────────────
  describe("① 同一区间并发只成一单", () => {
    it("20 个请求（网页仮予約 10 + 电话确定单 10）同时抢同一女孩同一时段 → 恰好 1 单成功", async () => {
      const date = nextDate();
      await addShift("komaki", "hinata", date, "12:00", "20:00");
      const reqs = Array.from({ length: 20 }, (_, i) =>
        i % 2 === 0
          ? hold("komaki", "hinata", date, "14:00", "15:00", { phone: `0900000${String(i).padStart(4, "0")}` })
          : phoneOrder("komaki", "hinata", date, "14:30", "15:30"),
      );
      const results = await Promise.allSettled(reqs);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((r) => errCode(r) === "slot_taken")).toHaveLength(19);
      expect(await occupying("hinata")).toHaveLength(1);
    });

    it("前后缓冲也算占用：14:00–15:00 之后，15:00 开始的单因缓冲重叠被拒，15:30 可约", async () => {
      const date = nextDate();
      await addShift("gifu", "yui", date, "12:00", "20:00");
      // 岐阜店コースは 50/70/100 分：14:00–14:50 → 占用 13:45–15:05
      await hold("gifu", "yui", date, "14:00", "14:50");
      await expect(hold("gifu", "yui", date, "15:00", "15:50")).rejects.toMatchObject({ code: "slot_taken" });
      await expect(hold("gifu", "yui", date, "13:00", "13:50")).rejects.toMatchObject({ code: "slot_taken" });
      // 缓冲默认前后各 15 分：15:30 开始 → 占用从 15:15 起，不与 15:05 止的上一单重叠
      await hold("gifu", "yui", date, "15:30", "16:20");
    });

    it("同一客人连点（同一幂等键并发 5 次）→ 只建 1 单，全部返回同一预约号，只发一次凭证", async () => {
      const date = nextDate();
      await addShift("nagoya", "nana", date, "12:00", "20:00");
      const key = randomUUID();
      const results = await Promise.all(
        Array.from({ length: 5 }, () => hold("nagoya", "nana", date, "14:00", "15:00", { idempotencyKey: key })),
      );
      expect(new Set(results.map((r) => r.bookingId)).size).toBe(1);
      expect(results.filter((r) => r.guestToken !== null)).toHaveLength(1);
      expect(await occupying("nana")).toHaveLength(1);
    });

    it("同一事务内生成电话待办（首拨 5 分、二拨 10 分、硬截止 20 分），提交即入台账", async () => {
      const date = nextDate();
      await addShift("komaki", "sakura", date, "12:00", "20:00");
      const r = await hold("komaki", "sakura", date, "14:00", "15:00");
      const [t] = await sql<{ first: number; second: number; deadline: number }>(
        `SELECT extract(epoch FROM t.first_call_due_at - b.created_at)/60 AS first,
                extract(epoch FROM t.second_call_due_at - b.created_at)/60 AS second,
                extract(epoch FROM t.deadline_at - b.created_at)/60 AS deadline
           FROM booking_call_tasks t JOIN bookings b ON b.id = t.booking_id WHERE b.id = $1`,
        [r.bookingId],
      );
      expect(Math.round(t.first)).toBe(5);
      expect(Math.round(t.second)).toBe(10);
      expect(Math.round(t.deadline)).toBe(20);
      const b = await booking(r.bookingId);
      expect(b.status).toBe("hold_awaiting_call");
    });
  });

  // ───────────── ② 同人跨时段/跨店不重叠，三店隔离 ─────────────
  describe("② 跨店不重叠与店铺隔离", () => {
    it("移动缓冲设为 0 时：小牧 16:00–17:00 后，名古屋 17:00 开始（前后缓冲重叠）仍被拒，17:30 可约", async () => {
      const date = nextDate();
      await withTravelBuffer("komaki", "nagoya", 0, async () => {
        await addShift("komaki", "aoi", date, "12:00", "17:00");
        await addShift("nagoya", "aoi", date, "17:00", "22:00");
      });
      await hold("komaki", "aoi", date, "16:00", "17:00");
      await expect(hold("nagoya", "aoi", date, "17:00", "18:00")).rejects.toMatchObject({ code: "slot_taken" });
      await hold("nagoya", "aoi", date, "17:30", "18:30");
      const rows = await occupying("aoi");
      expect(new Set(rows.map((r) => r.shop_id))).toEqual(new Set([s.shopIds.komaki, s.shopIds.nagoya]));
    });

    it("两店并发抢同一个人的相邻时段 → 只成一单", async () => {
      const date = nextDate();
      await withTravelBuffer("komaki", "nagoya", 0, async () => {
        await addShift("komaki", "aoi", date, "12:00", "17:00");
        await addShift("nagoya", "aoi", date, "17:00", "22:00");
      });
      const results = await Promise.allSettled([
        phoneOrder("komaki", "aoi", date, "16:00", "17:00"),
        hold("nagoya", "aoi", date, "17:00", "18:00"),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    });

    it("不同女孩同一时段互不影响；同一女孩不同时段可各约一单", async () => {
      const date = nextDate();
      await addShift("komaki", "mio", date, "12:00", "20:00");
      await addShift("gifu", "rin", date, "12:00", "20:00");
      await addShift("nagoya", "mei", date, "12:00", "20:00");
      await Promise.all([
        hold("komaki", "mio", date, "14:00", "15:00"),
        hold("gifu", "rin", date, "14:00", "14:50"),
        hold("nagoya", "mei", date, "14:00", "15:00"),
      ]);
      await hold("komaki", "mio", date, "16:00", "17:00");
    });

    it("女孩在本店没有生效班次 → 拒绝（她在别店有班也不行）；班次外的时段 → 拒绝；他店派遣エリア → 拒绝", async () => {
      const date = nextDate();
      await addShift("komaki", "hinata", date, "12:00", "16:00");
      // 小牧的女孩当天只在小牧有班，拿岐阜店的 shop_id 下单
      await expect(
        tx(guest, async (c) =>
          k.createHold(c, {
            shopId: s.shopIds.gifu,
            castId: castId("hinata"),
            startsAt: at(date, "13:00"),
            endsAt: at(date, "13:50"),
            channel: "web",
            phone: "09000000000",
            priceQuoteId: await quoteIn(c, "gifu", null, at(date, "13:00"), at(date, "13:50")),
          }),
        ),
      ).rejects.toMatchObject({ code: "no_shift_at_shop" });
      await expect(hold("komaki", "hinata", date, "15:30", "16:30")).rejects.toMatchObject({ code: "no_shift_at_shop" });
      const [area] = await sql<{ id: string }>("SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 LIMIT 1", [
        s.shopIds.gifu,
      ]);
      if (area) {
        await expect(
          hold("komaki", "hinata", date, "13:00", "14:00", {
            dispatchAreaId: area.id,
            priceQuoteId: randomUUID(), // 不会走到写入：エリア校验在前
          }),
        ).rejects.toMatchObject({ code: "area_not_in_shop" });
      }
    });

    it("派遣エリア的往返缓冲大于店铺默认时，按エリア缓冲占用", async () => {
      const date = nextDate();
      await addShift("gifu", "kaede", date, "12:00", "22:00");
      const [area] = await sql<{ id: string }>(
        `UPDATE shop_dispatch_areas SET travel_buffer_minutes = 45
          WHERE id = (SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 ORDER BY sort LIMIT 1) RETURNING id`,
        [s.shopIds.gifu],
      );
      await hold("gifu", "kaede", date, "14:00", "14:50", { dispatchAreaId: area.id });
      // 占用 13:15–15:35；15:30 开始的单（占用自 15:15）被拒，16:30 开始（占用自 15:45）可约
      await expect(hold("gifu", "kaede", date, "15:30", "16:20")).rejects.toMatchObject({ code: "slot_taken" });
      await hold("gifu", "kaede", date, "16:30", "17:20");
    });
  });

  // ───────────── ③ 到期与确认同秒只产生一个结果 ─────────────
  describe("③ 到期与确认竞速", () => {
    const claimed = async (shop: string, cast: string, date: string, from: string, to: string) => {
      const r = await hold(shop, cast, date, from, to);
      await tx(staffActor(shop), (c) => k.claim(c, r.bookingId, staff(shop)));
      return r.bookingId;
    };

    it("确认先拿到行锁：到期任务等锁后落空，结果＝確定", async () => {
      const date = nextDate();
      await addShift("komaki", "hinata", date, "12:00", "20:00");
      const id = await claimed("komaki", "hinata", date, "14:00", "15:00");
      await setExpiry(id, "clock_timestamp() + interval '400 milliseconds'");

      const a = await pool.connect();
      try {
        await a.query("BEGIN");
        await k.setActor(a, staffActor("komaki"));
        await k.confirm(a, id, staff("komaki"), true); // 未提交，持有行锁
        await sleep(600); // 此时已过截止时刻
        const expiring = tx({ id: null, role: "system", source: "system" }, (c) => k.expireDue(c));
        await sleep(200); // 让到期任务排上行锁
        await a.query("COMMIT");
        expect(await expiring).toBe(0);
      } finally {
        a.release();
      }
      const b = await booking(id);
      expect(b.status).toBe("confirmed");
      expect(await confirmedBeforeDeadline(id)).toBe(true);
    });

    it("到期先拿到行锁：确认等锁后失败（hold_expired），结果＝期限切れ，且不可复活", async () => {
      const date = nextDate();
      await addShift("komaki", "hinata", date, "12:00", "20:00");
      const id = await claimed("komaki", "hinata", date, "14:00", "15:00");
      await setExpiry(id, "clock_timestamp() + interval '200 milliseconds'");
      await sleep(300);

      const a = await pool.connect();
      try {
        await a.query("BEGIN");
        await k.setActor(a, { id: null, role: "system", source: "system" });
        expect(await k.expireDue(a)).toBeGreaterThanOrEqual(1); // 未提交，持有行锁
        const confirming = tx(staffActor("komaki"), (c) => k.confirm(c, id, staff("komaki"), true));
        confirming.catch(() => undefined); // 断言在下面；避免提前失败被当成未处理的拒绝
        await sleep(200);
        await a.query("COMMIT");
        await expect(confirming).rejects.toMatchObject({ code: "hold_expired" });
      } finally {
        a.release();
      }
      expect((await booking(id)).status).toBe("expired_store_unhandled");
      // 回电后再确认也不行：只能按最新空档建新单
      await expect(tx(staffActor("komaki"), (c) => k.confirm(c, id, staff("komaki"), true))).rejects.toMatchObject({
        code: "hold_expired",
      });
      const again = await hold("komaki", "hinata", date, "14:00", "15:00");
      expect(again.bookingId).not.toBe(id);
    });

    it("同秒竞速 30 轮：每轮恰好一个结果，审计只有一条离开「電話確認中」的迁移", async () => {
      const outcomes = { confirmed: 0, expired: 0 };
      for (let i = 0; i < 30; i++) {
        const date = nextDate(); // 每轮一个新营业日，互不干扰
        await addShift("nagoya", "saki", date, "12:00", "20:00");
        const r = await hold("nagoya", "saki", date, "14:00", "15:00");
        await tx(staffActor("nagoya"), (c) => k.claim(c, r.bookingId, staff("nagoya")));
        await setExpiry(r.bookingId, "clock_timestamp() + interval '40 milliseconds'");
        const jitter = () => sleep(20 + Math.random() * 40);
        const [conf, exp] = await Promise.allSettled([
          jitter().then(() => tx(staffActor("nagoya"), (c) => k.confirm(c, r.bookingId, staff("nagoya"), true))),
          jitter().then(() => tx({ id: null, role: "system", source: "system" }, (c) => k.expireDue(c))),
        ]);
        // 两边都在截止前后擦肩而过时单子仍在電話確認中；再跑一次清理让它落定
        await sleep(60);
        await tx({ id: null, role: "system", source: "system" }, (c) => k.expireDue(c));
        const b = await booking(r.bookingId);
        const ev = await events(r.bookingId);
        const leaving = ev.filter((e) => e.kind === "status" && e.from_status === "calling");
        expect(leaving).toHaveLength(1);
        if (b.status === "confirmed") {
          outcomes.confirmed++;
          expect(conf.status).toBe("fulfilled");
          expect(await confirmedBeforeDeadline(r.bookingId)).toBe(true);
        } else {
          outcomes.expired++;
          expect(b.status).toBe("expired_store_unhandled");
          expect(errCode(conf)).toBe("hold_expired"); // 确认没有在截止后偷偷成功
          expect(b.confirmed_by).toBeNull();
        }
        expect(exp.status).toBe("fulfilled");
      }
      expect(outcomes.confirmed + outcomes.expired).toBe(30);
      console.info(`[③ race] confirmed=${outcomes.confirmed} expired=${outcomes.expired}`);
    });

    it("清理任务延迟：过期未清的占位不挡新单，新单事务内先把它判为期限切れ（有拨打记录＝連絡不通）", async () => {
      const date = nextDate();
      await addShift("gifu", "yui", date, "12:00", "20:00");
      const id = await claimed("gifu", "yui", date, "14:00", "14:50");
      await tx(staffActor("gifu"), (c) => k.logCall(c, id, staff("gifu"), "no_answer"));
      await setExpiry(id, "clock_timestamp() - interval '1 second'");
      const fresh = await hold("gifu", "yui", date, "14:00", "14:50");
      expect((await booking(id)).status).toBe("expired_no_contact");
      expect((await booking(fresh.bookingId)).status).toBe("hold_awaiting_call");
      const ev = await events(id);
      expect(ev.at(-1)).toMatchObject({ to_status: "expired_no_contact", actor_role: "system", source: "system" });
    });
  });

  // ───────────── ④ 未确认无法派遣 ─────────────
  describe("④ 未确认无法派遣", () => {
    it("仮予約、電話確認中都不能派遣；確定后可派遣→対応中→完了", async () => {
      const date = nextDate();
      await addShift("komaki", "mio", date, "12:00", "20:00");
      const r = await hold("komaki", "mio", date, "14:00", "15:00");
      const dispatch = () => tx(staffActor("komaki"), (c) => k.dispatch(c, r.bookingId, staff("komaki")));
      await expect(dispatch()).rejects.toMatchObject({ code: "illegal_transition" });
      await tx(staffActor("komaki"), (c) => k.claim(c, r.bookingId, staff("komaki")));
      await expect(dispatch()).rejects.toMatchObject({ code: "illegal_transition" });
      await expect(
        tx(staffActor("komaki"), (c) => k.confirm(c, r.bookingId, staff("komaki"), false)),
      ).rejects.toMatchObject({ code: "readback_required" });
      await tx(staffActor("komaki"), (c) => k.confirm(c, r.bookingId, staff("komaki"), true));
      await dispatch();
      await tx(staffActor("komaki"), (c) => k.startService(c, r.bookingId));
      await tx(staffActor("komaki"), (c) => k.complete(c, r.bookingId, at(date, "14:50")));
      const ev = await events(r.bookingId);
      expect(ev.filter((e) => e.kind === "status").map((e) => e.to_status)).toEqual([
        "hold_awaiting_call",
        "calling",
        "confirmed",
        "dispatched",
        "in_service",
        "completed",
      ]);
      expect(ev[0]).toMatchObject({ actor_role: "guest", source: "web", actor_id: null });
      expect(ev[2]).toMatchObject({ actor_role: "staff", source: "phone", actor_id: staff("komaki") });
    });

    it("绕过函数直接改状态：未声明操作者 → 拒绝；非法跳转 → 拒绝；审计表不可改", async () => {
      const date = nextDate();
      await addShift("komaki", "sakura", date, "12:00", "20:00");
      const r = await hold("komaki", "sakura", date, "14:00", "15:00");
      await expect(sql("UPDATE bookings SET status = 'confirmed' WHERE id = $1", [r.bookingId])).rejects.toMatchObject({
        code: "FS902",
      });
      await expect(
        tx(staffActor("komaki"), (c) => c.query("UPDATE bookings SET status = 'dispatched' WHERE id = $1", [r.bookingId])),
      ).rejects.toMatchObject({ code: "FS904" });
      await expect(sql("DELETE FROM booking_events WHERE booking_id = $1", [r.bookingId])).rejects.toMatchObject({
        code: "FS900",
      });
    });
  });

  // ───────────── ⑦ 改期失败原单保留 ─────────────
  describe("⑦ 改期失败原单保留", () => {
    it("改到已被占的时段 → slot_taken，原单时段、状态、报价、审计全部不变", async () => {
      const date = nextDate();
      await addShift("nagoya", "mei", date, "12:00", "22:00");
      const mine = await phoneOrder("nagoya", "mei", date, "14:00", "15:00");
      await hold("nagoya", "mei", date, "17:00", "18:00"); // 别人的单
      const before = await booking(mine.bookingId);
      const evBefore = await events(mine.bookingId);

      await expect(
        tx(staffActor("nagoya"), async (c) =>
          k.reschedule(c, mine.bookingId, {
            startsAt: at(date, "17:00"),
            endsAt: at(date, "18:00"),
            priceQuoteId: await quoteIn(c, "nagoya", "mei", at(date, "17:00"), at(date, "18:00")),
            customerConsented: true,
          }),
        ),
      ).rejects.toMatchObject({ code: "slot_taken" });
      expect(await booking(mine.bookingId)).toEqual(before);
      expect(await events(mine.bookingId)).toEqual(evBefore);
    });

    it("改到空档成功并留痕；与本单原区间重叠的小幅后移也可；未取得客人同意 → 拒绝", async () => {
      const date = nextDate();
      await addShift("nagoya", "mei", date, "12:00", "22:00");
      const mine = await phoneOrder("nagoya", "mei", date, "14:00", "15:00");
      const quote = await tx(staffActor("nagoya"), (c) =>
        quoteIn(c, "nagoya", "mei", at(date, "14:30"), at(date, "15:30")),
      );
      await expect(
        tx(staffActor("nagoya"), (c) =>
          k.reschedule(c, mine.bookingId, {
            startsAt: at(date, "14:30"),
            endsAt: at(date, "15:30"),
            priceQuoteId: quote,
            customerConsented: false,
          }),
        ),
      ).rejects.toMatchObject({ code: "consent_required" });
      await tx(staffActor("nagoya"), (c) =>
        k.reschedule(c, mine.bookingId, {
          startsAt: at(date, "14:30"),
          endsAt: at(date, "15:30"),
          priceQuoteId: quote,
          customerConsented: true,
        }),
      );
      const b = await booking(mine.bookingId);
      expect(b.starts_at.getTime()).toBe(at(date, "14:30").getTime());
      expect(b.status).toBe("confirmed");
      expect(b.price_quote_id).toBe(quote);
      expect((await events(mine.bookingId)).at(-1)).toMatchObject({ kind: "reschedule", actor_id: staff("nagoya") });
      // 原 14:00 空出来了（新占用 14:15 起）：13:00 的单可约
      await hold("nagoya", "mei", date, "13:00", "14:00");
    });

    it("改到另一个女孩，冲突时原单仍是原女孩", async () => {
      const date = nextDate();
      await addShift("gifu", "rin", date, "12:00", "20:00");
      await addShift("gifu", "kaede", date, "12:00", "20:00");
      const mine = await phoneOrder("gifu", "rin", date, "14:00", "14:50");
      await phoneOrder("gifu", "kaede", date, "14:00", "14:50");
      await expect(
        tx(staffActor("gifu"), async (c) =>
          k.reschedule(c, mine.bookingId, {
            castId: castId("kaede"),
            startsAt: at(date, "14:00"),
            endsAt: at(date, "14:50"),
            priceQuoteId: await quoteIn(c, "gifu", "kaede", at(date, "14:00"), at(date, "14:50")),
            customerConsented: true,
          }),
        ),
      ).rejects.toMatchObject({ code: "slot_taken" });
      expect((await booking(mine.bookingId)).cast_id).toBe(castId("rin"));
    });
  });

  // ───────────── 价格快照与预约一致（§0.3 展示价与计价同源） ─────────────
  describe("价格快照", () => {
    it("报价的时长/女孩与预约不一致 → 拒绝；改期不换新报价 → 拒绝且原单不变", async () => {
      const date = nextDate();
      await addShift("komaki", "sakura", date, "12:00", "20:00");
      await addShift("komaki", "mio", date, "12:00", "20:00");
      const q90 = await tx(guest, (c) => quoteIn(c, "komaki", "sakura", at(date, "14:00"), at(date, "15:30")));
      await expect(hold("komaki", "sakura", date, "14:00", "15:00", { priceQuoteId: q90 })).rejects.toMatchObject({
        code: "quote_mismatch",
      });
      const qMio = await tx(guest, (c) => quoteIn(c, "komaki", "mio", at(date, "14:00"), at(date, "15:00")));
      await expect(hold("komaki", "sakura", date, "14:00", "15:00", { priceQuoteId: qMio })).rejects.toMatchObject({
        code: "quote_mismatch",
      });
      const mine = await phoneOrder("komaki", "sakura", date, "14:00", "15:00");
      const before = await booking(mine.bookingId);
      await expect(
        tx(staffActor("komaki"), (c) =>
          k.reschedule(c, mine.bookingId, {
            startsAt: at(date, "16:00"),
            endsAt: at(date, "17:00"),
            priceQuoteId: before.price_quote_id,
            customerConsented: true,
          }),
        ),
      ).rejects.toMatchObject({ code: "quote_mismatch" });
      expect(await booking(mine.bookingId)).toEqual(before);
    });
  });

  // ───────────── 占位时限规则（§6.4） ─────────────
  describe("占位时限规则", () => {
    it("店员不值班时段不收网页仮予約；电话单不受影响", async () => {
      const date = nextDate();
      await addShift("komaki", "hinata", date, "12:00", "20:00");
      await sql("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1 WHERE shop_id = $1", [
        s.shopIds.komaki,
      ]);
      try {
        await expect(hold("komaki", "hinata", date, "14:00", "15:00")).rejects.toMatchObject({
          code: "no_staff_on_duty",
        });
        await phoneOrder("komaki", "hinata", date, "14:00", "15:00");
      } finally {
        await sql("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
      }
    });

    it("留不出完整回拨窗口的起始时间不开放：开始前 30 分为准备时间，再不足 10 分回拨 → 拒绝", async () => {
      const now = Date.now();
      // 为今天现在起的 2 小时排出勤（跨营业日边界也无妨，按绝对时刻）
      const from = new Date(now - 60_000);
      const to = new Date(now + 2 * 3600_000);
      // 先取消与之重叠的种子出勤，再排一段覆盖「现在起 2 小时」的出勤
      await sql(
        `UPDATE shifts SET status = 'cancelled' WHERE cast_id = $1 AND status = 'confirmed' AND period && tstzrange($2, $3)`,
        [castId("kaede"), from, to],
      );
      await addShiftAt("gifu", "kaede", from, to);
      const start = (mins: number) => new Date(now + mins * 60_000);
      const mk = (mins: number) =>
        tx(guest, async (c) =>
          k.createHold(c, {
            shopId: s.shopIds.gifu,
            castId: castId("kaede"),
            startsAt: start(mins),
            endsAt: start(mins + 50),
            channel: "web",
            phone: "09000000000",
            priceQuoteId: await quoteIn(c, "gifu", "kaede", start(mins), start(mins + 50)),
          }),
        );
      await expect(mk(20)).rejects.toMatchObject({ code: "too_soon" });
      await expect(mk(35)).rejects.toMatchObject({ code: "no_callback_window" });
    });
  });
});
