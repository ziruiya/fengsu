import { guestMessages } from "@/i18n/messages/guest";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import { closePool } from "@/server/db";
import * as k from "@/server/booking/kernel";
import {
  cancelBooking,
  lookupBooking,
  LOOKUP_LIMITS,
  previewBooking,
  submitBooking,
  type DraftRef,
  type Selection,
} from "@/server/guest/booking";
import { getCastDaySegments, getShopDayTimetable } from "@/server/guest/timetable";
import { getAreaPage, listAreaPaths } from "@/server/guest/area";
import { getStationPage, listStationPaths } from "@/server/guest/station";
import { getShopById } from "@/server/shops";
import { parseBookingRef } from "@/lib/guest-booking";
import { MAX_OPEN_WEB_HOLDS_PER_PHONE } from "@/server/security/rate-limit";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 客人端验收（计划书 §5.1 预约流程、§6 时间表、§10 免登录凭证、§15.3/15.6 跨店）。
 * 只用种子范围之后的营业日，自己插入出勤；店员值班覆盖整个营业日，测试不依赖跑测试时的钟点。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("客人端预约与查询", () => {
  let s: SeedResult;
  let pool: Pool;
  let dayNo = 8;
  const nextDate = () => addDays(s.startDate, dayNo++);
  const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));
  const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await pool.query(text, params)).rows as T[];
  const manager = (shop: string) => s.userIds[`${shop}.manager`];
  const addShift = (shop: string, cast: string, date: string, from: string, to: string) =>
    sql(
      `INSERT INTO shifts (shop_id, cast_id, period, status, host_approved_by, host_approved_at, home_approved_by, home_approved_at)
       VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, now(), $6, CASE WHEN $6::uuid IS NULL THEN NULL ELSE now() END)`,
      [s.shopIds[shop], s.castIds[cast], at(date, from), at(date, to), manager(shop),
       s.homeShopOf[cast] === shop ? null : manager(s.homeShopOf[cast])],
    );
  let courses: Record<string, string> = {};
  const sel = (shop: string, minutes: number, over: Partial<Selection> = {}): Selection => ({
    courseId: courses[`${shop}:${minutes}`],
    extensionMinutes: 0,
    nomination: "main",
    optionIds: [],
    dispatchAreaId: null,
    firstVisit: false,
    ...over,
  });
  const ref = (shop: string, cast: string, date: string, from: string): DraftRef => ({
    shopSlug: shop,
    cast: cast === "free" ? "free" : s.castIds[cast],
    start: at(date, from).toISOString(),
  });
  // 同一号码同时挂着的网上仮予約有上限（MAX_OPEN_WEB_HOLDS_PER_PHONE），每件换中间四位；下 4 桁固定 5678
  let phoneSeq = 1000;
  const contact = () => ({ phone: `090${phoneSeq++}5678`, name: "テスト客", note: null });
  const book = async (r: DraftRef, x: Selection, key = randomUUID()) => {
    const res = await submitBooking(r, x, contact(), key);
    if (!res.ok) throw new Error(res.message);
    return res;
  };
  const credOf = (bookingRef: string, last4 = "5678", clientKey: Buffer | null = null) => ({
    kind: "ref" as const,
    ...parseBookingRef(bookingRef)!,
    last4,
    clientKey,
  });

  beforeAll(async () => {
    s = await resetTestDatabase(new Date());
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5, options: "-c TimeZone=Asia/Tokyo" });
    await sql("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
    const rows = await sql<{ slug: string; minutes: number; id: string }>(
      "SELECT s.slug, c.minutes, c.id FROM courses c JOIN shops s ON s.id = c.shop_id",
    );
    courses = Object.fromEntries(rows.map((r) => [`${r.slug}:${r.minutes}`, r.id]));
  });
  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("网页仮予約：同事务写价格快照、建单、生成电话待办；合计与预览同源；审计记 guest/web", async () => {
    const date = nextDate();
    await addShift("komaki", "sakura", date, "12:00", "18:00");
    const r = ref("komaki", "sakura", date, "13:00");
    const x = sel("komaki", 90, { nomination: "photo" });
    const preview = await previewBooking(r, x);
    expect(preview.ok).toBe(true);
    const res = await book(r, x);
    expect(res.bookingRef).toMatch(/^\d+-\d{4}$/);
    expect(res.guestToken).toBeTruthy();
    expect(preview.ok && res.totalYen).toBe(preview.ok && preview.totalYen);
    const [b] = await sql<{ id: string; status: string; channel: string; total_yen: number; tasks: number }>(
      `SELECT b.id, b.status, b.channel, q.total_yen,
              (SELECT count(*)::int FROM booking_call_tasks t WHERE t.booking_id = b.id) AS tasks
         FROM bookings b JOIN price_quotes q ON q.id = b.price_quote_id WHERE b.booking_no = $1`,
      [parseBookingRef(res.bookingRef)!.bookingNo],
    );
    expect(b).toMatchObject({ status: "hold_awaiting_call", channel: "web", total_yen: res.totalYen, tasks: 1 });
    const ev = await sql(`SELECT actor_role, source FROM booking_events WHERE booking_id = $1`, [b.id]);
    expect(ev).toEqual([{ actor_role: "guest", source: "web" }]);
  });

  it("同一个幂等键重复提交只建一单，不发第二张凭证", async () => {
    const date = nextDate();
    await addShift("komaki", "hinata", date, "12:00", "18:00");
    const key = randomUUID();
    const a = await book(ref("komaki", "hinata", date, "14:00"), sel("komaki", 60), key);
    const b = await book(ref("komaki", "hinata", date, "14:00"), sel("komaki", 60), key);
    expect(b.bookingRef).toBe(a.bookingRef);
    expect(b.guestToken).toBeNull();
  });

  it("时间表：被约走的格子（含前后缓冲）变 -；超出班次的コース不可选", async () => {
    const date = nextDate();
    await addShift("komaki", "mio", date, "12:00", "16:00");
    const shop = (await getShopById(s.shopIds.komaki))!;
    const before = await getShopDayTimetable(shop, date, new Date());
    const cellAt = (t: Awaited<ReturnType<typeof getShopDayTimetable>>, hm: string) =>
      t.byCast.get(s.castIds.mio)!.find((c) => c.start.getTime() === at(date, hm).getTime())!.mark;
    expect(cellAt(before, "13:00")).toBe("open");
    expect(cellAt(before, "15:30")).toBe("none"); // 最短 60 分装不下

    await book(ref("komaki", "mio", date, "13:00"), sel("komaki", 60));
    const after = await getShopDayTimetable(shop, date, new Date());
    expect(cellAt(after, "13:00")).toBe("none");
    expect(cellAt(after, "12:00")).toBe("none"); // 12:00–13:00 + 整理 15 压到 13:00 单的准备 15
    expect(cellAt(after, "14:30")).toBe("open"); // 14:00 结束 + 15 + 15 = 14:30

    const tooLong = await previewBooking(ref("komaki", "mio", date, "14:30"), sel("komaki", 120));
    expect(tooLong.ok).toBe(false);
  });

  it("跨店：同日两店班次按店分段显示；A 店的单不影响 B 店的空档，B 店同时段由人级约束兜底", async () => {
    const date = nextDate();
    await addShift("komaki", "aoi", date, "12:00", "17:00");
    await addShift("nagoya", "aoi", date, "19:00", "25:00");
    const segs = await getCastDaySegments(s.castIds.aoi, date, new Date());
    expect(segs.map((x) => [x.shop.slug, x.shop.isOuen])).toEqual([
      ["komaki", false],
      ["nagoya", true],
    ]);
    // 名古屋（応援）的价格按勤務店：同一コース名古屋价
    const res = await book(ref("nagoya", "aoi", date, "20:00"), sel("nagoya", 60));
    const [b] = await sql<{ shop_id: string; is_ouen: boolean }>(
      `SELECT shop_id, is_ouen FROM bookings WHERE booking_no = $1`,
      [parseBookingRef(res.bookingRef)!.bookingNo],
    );
    expect(b).toEqual({ shop_id: s.shopIds.nagoya, is_ouen: true });
    const segs2 = await getCastDaySegments(s.castIds.aoi, date, new Date());
    const mark = (slug: string, hm: string) =>
      segs2.find((x) => x.shop.slug === slug)!.cells.find((c) => c.start.getTime() === at(date, hm).getTime())!.mark;
    expect(mark("nagoya", "20:00")).toBe("none");
    expect(mark("komaki", "14:00")).toBe("open");
  });

  it("無店舗型：エリア未选时预览照样出合计（向导能前进），下单必须选エリア", async () => {
    const date = nextDate();
    await addShift("komaki", "mio", date, "12:00", "16:00");
    await sql(`UPDATE shops SET business_type = 'dispatch' WHERE slug = 'komaki'`);
    try {
      const r = ref("komaki", "mio", date, "13:00"); // 留出派遣往返缓冲
      const noArea = await previewBooking(r, sel("komaki", 60));
      expect(noArea).toMatchObject({ ok: true });
      const miss = await submitBooking(r, sel("komaki", 60), contact(), randomUUID());
      expect(miss).toEqual({ ok: false, message: guestMessages.ja.errors.chooseArea });
      const [area] = await sql<{ id: string }>(`SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 ORDER BY sort LIMIT 1`, [s.shopIds.komaki]);
      const withArea = await previewBooking(r, sel("komaki", 60, { dispatchAreaId: area.id }));
      expect(withArea.ok).toBe(true);
      const done = await submitBooking(r, sel("komaki", 60, { dispatchAreaId: area.id }), contact(), randomUUID());
      expect(done.ok ? "ok" : done.message).toBe("ok");
      if (!done.ok) throw new Error("unreachable");
      // 派遣エリア要落到预约上（内核按它加往返缓冲）
      const [row] = await sql<{ dispatch_area_id: string }>(`SELECT dispatch_area_id FROM bookings WHERE booking_no = $1`, [
        Number(done.bookingRef.split("-")[0]),
      ]);
      expect(row.dispatch_area_id).toBe(area.id);
      const found = await lookupBooking({ kind: "token", token: done.guestToken! });
      expect(found.ok && found.view.areaName).toBeTruthy();
    } finally {
      await sql(`UPDATE shops SET business_type = 'store' WHERE slug = 'komaki'`);
    }
  });

  it("フリー：系统在能接这一格的女孩里自动分配；指名と組み合わせ不可", async () => {
    const date = nextDate();
    await addShift("gifu", "yui", date, "12:00", "18:00");
    await addShift("gifu", "rin", date, "12:00", "18:00");
    const r = ref("gifu", "free", date, "15:00");
    const bad = await previewBooking(r, sel("gifu", 70, { nomination: "main" }));
    expect(bad.ok).toBe(false);
    const a = await book(r, sel("gifu", 70, { nomination: "free" }));
    const b = await book(r, sel("gifu", 70, { nomination: "free" }));
    const casts = await sql<{ cast_id: string }>(
      `SELECT cast_id FROM bookings WHERE booking_no = ANY($1::bigint[]) ORDER BY booking_no`,
      [[a, b].map((x) => parseBookingRef(x.bookingRef)!.bookingNo)],
    );
    expect(new Set(casts.map((c) => c.cast_id)).size).toBe(2);
    const third = await submitBooking(r, sel("gifu", 70, { nomination: "free" }), contact(), randomUUID());
    expect(third.ok).toBe(false);
  });

  it("無店舗型：派遣エリア必选；选了エリア的网上仮予約能建单，单据与报价带同一エリア", async () => {
    const date = nextDate();
    await addShift("gifu", "kaede", date, "12:00", "18:00");
    await sql(`UPDATE shops SET business_type = 'dispatch' WHERE slug = 'gifu'`);
    try {
      const r = ref("gifu", "kaede", date, "14:00");
      expect((await previewBooking(r, sel("gifu", 70))).ok).toBe(false);
      const [area] = await sql<{ id: string }>(
        `SELECT a.id FROM shop_dispatch_areas a JOIN shops s ON s.id = a.shop_id WHERE s.slug = 'gifu' ORDER BY a.sort LIMIT 1`,
      );
      const res = await book(r, sel("gifu", 70, { dispatchAreaId: area.id }));
      const [b] = await sql<{ booking_area: string; quote_area: string }>(
        `SELECT b.dispatch_area_id AS booking_area, q.dispatch_area_id AS quote_area
           FROM bookings b JOIN price_quotes q ON q.id = b.price_quote_id WHERE b.booking_no = $1`,
        [parseBookingRef(res.bookingRef)!.bookingNo],
      );
      expect(b.booking_area).toBe(area.id);
      expect(b.quote_area).toBe(area.id);
    } finally {
      await sql(`UPDATE shops SET business_type = 'store' WHERE slug = 'gifu'`);
    }
  });

  it("免登录查询：予約番号＋電話番号下4桁；确认番号或下4桁错都查不到；失败次数达上限后锁定", async () => {
    const date = nextDate();
    await addShift("nagoya", "nana", date, "12:00", "18:00");
    const res = await book(ref("nagoya", "nana", date, "13:00"), sel("nagoya", 60));
    const ok = await lookupBooking(credOf(res.bookingRef));
    expect(ok.ok && ok.view.phoneMasked).toBe("*******5678");
    expect(ok.ok && ok.view.castName).toBe("なな");

    const { bookingNo, pin } = parseBookingRef(res.bookingRef)!;
    const wrongPin = `${bookingNo}-${pin === "0000" ? "0001" : "0000"}`;
    expect((await lookupBooking(credOf(wrongPin))).ok).toBe(false);
    for (let i = 1; i < LOOKUP_LIMITS.perBooking; i++) await lookupBooking(credOf(res.bookingRef, "0000"));
    const locked = await lookupBooking(credOf(res.bookingRef));
    expect(locked).toEqual({ ok: false, error: "locked" });
    // 令牌凭证（本机 cookie）不受予約番号的限流影响
    expect((await lookupBooking({ kind: "token", token: res.guestToken! })).ok).toBe(true);
  });

  it("同一来源 1 小时内失败过多也锁定（跨予約番号枚举）", async () => {
    const key = Buffer.from("client-x");
    for (let i = 0; i < LOOKUP_LIMITS.perClient; i++) await lookupBooking(credOf(`${900000 + i}-0000`, "0000", key));
    const date = nextDate();
    await addShift("nagoya", "mei", date, "12:00", "18:00");
    const res = await book(ref("nagoya", "mei", date, "13:00"), sel("nagoya", 60));
    expect(await lookupBooking(credOf(res.bookingRef, "5678", key))).toEqual({ ok: false, error: "locked" });
    expect((await lookupBooking(credOf(res.bookingRef, "5678", Buffer.from("client-y")))).ok).toBe(true);
  });

  it("网页取消：仮予約可取消（释放空档、审计 guest/web）；確定单开始前截止时刻之后不可", async () => {
    const date = nextDate();
    await addShift("komaki", "sakura", date, "12:00", "18:00");
    const a = await book(ref("komaki", "sakura", date, "13:00"), sel("komaki", 60));
    const c = await cancelBooking({ kind: "token", token: a.guestToken! });
    expect(c.ok && c.view.status).toBe("cancelled_by_customer");
    const ev = await sql<{ to_status: string; actor_role: string; source: string }>(
      `SELECT e.to_status, e.actor_role, e.source FROM booking_events e JOIN bookings b ON b.id = e.booking_id
        WHERE b.booking_no = $1 AND e.kind = 'status' ORDER BY e.id DESC LIMIT 1`,
      [parseBookingRef(a.bookingRef)!.bookingNo],
    );
    expect(ev[0]).toEqual({ to_status: "cancelled_by_customer", actor_role: "guest", source: "web" });
    // 空档已释放，同一格可再约
    const again = await book(ref("komaki", "sakura", date, "13:00"), sel("komaki", 60));

    // 店员电话确认 → 確定；把截止调到比开始还远，模拟「开始前 N 分钟之后」
    const staff = s.userIds["komaki.staff"];
    const [{ id }] = await sql<{ id: string }>(`SELECT id FROM bookings WHERE booking_no = $1`, [parseBookingRef(again.bookingRef)!.bookingNo]);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await k.setActor(client, { id: staff, role: "staff", source: "phone" });
      await k.claim(client, id, staff);
      await k.confirm(client, id, staff, true);
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    await sql(`UPDATE booking_shop_settings SET guest_cancel_cutoff_minutes = 60 * 24 * 60 WHERE shop_id = $1`, [s.shopIds.komaki]);
    const late = await cancelBooking(credOf(again.bookingRef));
    expect(late.ok).toBe(false);
    await sql(`UPDATE booking_shop_settings SET guest_cancel_cutoff_minutes = 60 WHERE shop_id = $1`, [s.shopIds.komaki]);
    const ok = await cancelBooking(credOf(again.bookingRef));
    expect(ok.ok && ok.view.status).toBe("cancelled_by_customer");
  });

  it("同一电话号码同时挂着的网上仮予約有上限；取消一件后可再约（防一个号码占满时间表）", async () => {
    const date = nextDate();
    await addShift("komaki", "mio", date, "12:00", "20:00");
    const same = { phone: "08099990001", name: null, note: null };
    const starts = ["12:00", "14:00", "16:00", "18:00"];
    const made = [];
    for (let i = 0; i < MAX_OPEN_WEB_HOLDS_PER_PHONE; i++) {
      const r = await submitBooking(ref("komaki", "mio", date, starts[i]), sel("komaki", 60), same, randomUUID());
      expect(r.ok).toBe(true);
      made.push(r);
    }
    const over = await submitBooking(ref("komaki", "mio", date, starts[MAX_OPEN_WEB_HOLDS_PER_PHONE]), sel("komaki", 60), same, randomUUID());
    expect(over).toEqual({ ok: false, message: guestMessages.ja.errors.tooManyHolds });
    const first = made[0];
    if (!first.ok) throw new Error("unreachable");
    await cancelBooking({ kind: "token", token: first.guestToken! });
    const again = await submitBooking(ref("komaki", "mio", date, starts[MAX_OPEN_WEB_HOLDS_PER_PHONE]), sel("komaki", 60), same, randomUUID());
    expect(again.ok).toBe(true);
  });

  it("エリア着陆页只为真实存在的组合生成（業種未定不生成组合页）", async () => {
    const area = await getAreaPage("nagoya", null);
    expect(area?.shops.map((x) => x.slug)).toEqual(["nagoya"]);
    expect(area?.genreLinks.map((x) => x.path)).toEqual(["/area/nagoya/esthe"]);
    expect(area?.stations.map((x) => x.path)).toEqual([
      "/station/nagoya-test",
      "/station/nagoya-minami-test",
      "/station/kasugai-test",
      "/station/ichinomiya-test",
    ]);
    expect((await getAreaPage("nagoya", "esthe"))?.genreLinks).toEqual([]);
    expect(await getAreaPage("nagoya", "health")).toBeNull();
    expect(await getAreaPage("nowhere", null)).toBeNull();
    await sql(`UPDATE shops SET genre_slug = NULL WHERE slug = 'nagoya'`);
    expect(await getAreaPage("nagoya", "esthe")).toBeNull();
    expect((await listAreaPaths()).map((x) => x.path)).not.toContain("/area/nagoya/esthe");
    await sql(`UPDATE shops SET genre_slug = 'esthe' WHERE slug = 'nagoya'`);
  });

  it("駅着陆页：聚合关联的公开店铺（店舗型给徒歩分）；无公开店铺或業種组合不存在则不生成", async () => {
    const p = await getStationPage("kasugai-test", null);
    expect(p?.shops.map((x) => [x.slug, x.walkMinutes])).toEqual([
      ["komaki", 15],
      ["nagoya", 20],
    ]);
    expect(await getStationPage("kasugai-test", "delihel")).toBeNull();
    expect(p?.nearby.map((x) => x.path)).toEqual([
      "/station/komaki-test",
      "/station/komaki-kita-test",
      "/station/nagoya-test",
      "/station/nagoya-minami-test",
      "/station/ichinomiya-test",
    ]);
    // 跨业种共用站：組合页只列该业种的店，并互相导线
    const ichi = await getStationPage("ichinomiya-test", null);
    expect(ichi?.genreLinks.map((x) => x.path).sort()).toEqual(["/station/ichinomiya-test/esthe", "/station/ichinomiya-test/health"]);
    expect((await getStationPage("ichinomiya-test", "esthe"))?.shops.map((x) => x.slug)).toEqual(["nagoya"]);
    const ichiHealth = await getStationPage("ichinomiya-test", "health");
    expect(ichiHealth?.shops.map((x) => x.slug)).toEqual(["gifu"]);
    expect(ichiHealth?.genreLinks.map((x) => x.path)).toEqual(["/station/ichinomiya-test/esthe"]);
    // 没有店关联的车站不生成页面
    expect(await getStationPage("inuyama-test", null)).toBeNull();
    expect((await listStationPaths()).map((x) => x.path)).not.toContain("/station/inuyama-test");
    await sql(`UPDATE shops SET business_type = 'dispatch' WHERE slug = 'nagoya'`);
    expect((await getStationPage("kasugai-test", null))?.shops.find((x) => x.slug === "nagoya")?.walkMinutes).toBeNull();
    await sql(`UPDATE shops SET business_type = 'store' WHERE slug = 'nagoya'`);
    await sql(`UPDATE shops SET is_public = false WHERE slug = 'gifu'`);
    expect(await getStationPage("gifu-test", null)).toBeNull();
    expect((await listStationPaths()).map((x) => x.path)).not.toContain("/station/gifu-test");
    await sql(`UPDATE shops SET is_public = true WHERE slug = 'gifu'`);
  });
});
