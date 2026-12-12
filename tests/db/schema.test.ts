import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, getPool, query } from "@/server/db";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;

d("数据库约束", () => {
  let s: SeedResult;
  const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));

  beforeAll(async () => {
    // 固定时刻：2026-12-12 15:00 JST
    s = await resetTestDatabase(new Date("2026-12-12T06:00:00Z"));
  });
  afterAll(closePool);

  const insertShift = (shop: string, castKey: string, from: Date, to: Date, status = "confirmed") =>
    query(
      `INSERT INTO shifts (shop_id, shop_cast_id, cast_person_id, period, status)
       VALUES ($1, $2, $3, tstzrange($4, $5, '[)'), $6)`,
      [s.shopIds[shop], s.shopCastIds[`${shop}:${castKey}`], s.castPersonIds[castKey], from, to, status],
    );

  it("种子：三家店、跨店女孩在两店各有资料、同一个人", async () => {
    const shops = await query<{ slug: string }>("SELECT slug FROM shops ORDER BY slug");
    expect(shops.map((r) => r.slug)).toEqual(["gifu", "komaki", "nagoya"]);
    const rows = await query<{ cnt: number }>(
      "SELECT count(*)::int AS cnt FROM shop_casts WHERE cast_person_id = $1",
      [s.castPersonIds.aoi],
    );
    expect(rows[0].cnt).toBe(2);
  });

  it("种子：跨店女孩同一营业日在小牧与名古屋都有出勤，且互不重叠", async () => {
    const rows = await query<{ slug: string }>(
      `SELECT DISTINCT s.slug FROM shifts sh JOIN shops s ON s.id = sh.shop_id
        WHERE sh.cast_person_id = $1 AND sh.period && tstzrange($2, $3)`,
      [s.castPersonIds.aoi, at(s.startDate, "06:00"), at(s.startDate, "30:00")],
    );
    expect(rows.map((r) => r.slug).sort()).toEqual(["komaki", "nagoya"]);
  });

  it("同一个人跨店出勤重叠 → 被排他约束拒绝（23P01）", async () => {
    // 种子里 aoi 当天在小牧 12:00–17:00；这里在名古屋插 16:00–20:00
    await expect(
      insertShift("nagoya", "aoi", at(s.startDate, "16:00"), at(s.startDate, "20:00")),
    ).rejects.toMatchObject({ code: "23P01" });
  });

  it("首尾相接（17:00 结束 / 17:00 开始）不算重叠", async () => {
    await insertShift("nagoya", "aoi", at(s.startDate, "17:00"), at(s.startDate, "18:00"));
  });

  it("已取消的出勤不占位", async () => {
    const date = addDays(s.startDate, 10);
    await insertShift("komaki", "aoi", at(date, "12:00"), at(date, "18:00"), "cancelled");
    await insertShift("nagoya", "aoi", at(date, "12:00"), at(date, "18:00"));
  });

  it("并发：同一人同一时段两店同时插入，只成功一条", async () => {
    const date = addDays(s.startDate, 12);
    const results = await Promise.allSettled([
      insertShift("komaki", "aoi", at(date, "12:00"), at(date, "18:00")),
      insertShift("nagoya", "aoi", at(date, "13:00"), at(date, "19:00")),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("出勤的 shop_cast 必须属于该店（不能拿小牧的资料挂到岐阜）", async () => {
    const date = addDays(s.startDate, 14);
    await expect(
      query(
        `INSERT INTO shifts (shop_id, shop_cast_id, cast_person_id, period, status)
         VALUES ($1, $2, $3, tstzrange($4, $5, '[)'), 'confirmed')`,
        [s.shopIds.gifu, s.shopCastIds["komaki:hinata"], s.castPersonIds.hinata, at(date, "12:00"), at(date, "13:00")],
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("店舗型必须有公开地址；切换为無店舗型只改 business_type", async () => {
    await expect(
      query("UPDATE shops SET public_address = NULL WHERE slug = 'gifu'"),
    ).rejects.toMatchObject({ code: "23514" });
    await query("UPDATE shops SET business_type = 'dispatch' WHERE slug = 'gifu'");
    await query("UPDATE shops SET business_type = 'store' WHERE slug = 'gifu'");
  });

  it("年龄 18 岁未满拒绝", async () => {
    await expect(
      query("UPDATE shop_casts SET age = 17 WHERE id = $1", [s.shopCastIds["gifu:yui"]]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("各店价格独立：三店 60/50 分最便宜コース价格各不相同", async () => {
    const rows = await query<{ slug: string; yen: number }>(
      `SELECT s.slug, min(pi.amount_yen)::int AS yen FROM price_items pi JOIN shops s ON s.id = pi.shop_id
        WHERE pi.kind = 'course' GROUP BY s.slug ORDER BY s.slug`,
    );
    expect(new Set(rows.map((r) => r.yen)).size).toBe(3);
  });

  it("pool 会话时区为 Asia/Tokyo", async () => {
    const [{ TimeZone }] = (await getPool().query<{ TimeZone: string }>("SHOW TimeZone")).rows;
    expect(TimeZone).toBe("Asia/Tokyo");
  });
});
