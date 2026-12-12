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

  /** 直接写入已生效班次（勤務店店长确认；応援另带所属店店长确认）——绕过函数，只测约束 */
  const insertShift = (shop: string, castKey: string, from: Date, to: Date, status = "confirmed") => {
    const home = s.homeShopOf[castKey];
    const approved = status === "confirmed";
    return query(
      `INSERT INTO shifts (shop_id, cast_id, period, status, host_approved_by, host_approved_at,
                           home_approved_by, home_approved_at)
       VALUES ($1, $2, tstzrange($3, $4, '[)'), $5, $6, CASE WHEN $6::uuid IS NULL THEN NULL ELSE now() END,
               $7, CASE WHEN $7::uuid IS NULL THEN NULL ELSE now() END)`,
      [
        s.shopIds[shop],
        s.castIds[castKey],
        from,
        to,
        status,
        approved ? s.userIds[`${shop}.manager`] : null,
        approved && home !== shop ? s.userIds[`${home}.manager`] : null,
      ],
    );
  };

  it("种子：三家店；跨店女孩一人一身份（一行 casts，所属小牧），名古屋的班次是応援", async () => {
    const shops = await query<{ slug: string }>("SELECT slug FROM shops ORDER BY slug");
    expect(shops.map((r) => r.slug)).toEqual(["gifu", "komaki", "nagoya"]);
    const rows = await query<{ cnt: number; home: string }>(
      `SELECT count(*)::int AS cnt, min(s.slug) AS home FROM casts c JOIN shops s ON s.id = c.home_shop_id
        WHERE c.stage_name = 'あおい'`,
    );
    expect(rows[0]).toEqual({ cnt: 1, home: "komaki" });
    const ouen = await query<{ slug: string; is_ouen: boolean }>(
      `SELECT DISTINCT s.slug, sh.is_ouen FROM shifts sh JOIN shops s ON s.id = sh.shop_id WHERE sh.cast_id = $1`,
      [s.castIds.aoi],
    );
    expect(ouen.sort((a, b) => a.slug.localeCompare(b.slug))).toEqual([
      { slug: "komaki", is_ouen: false },
      { slug: "nagoya", is_ouen: true },
    ]);
  });

  it("种子：跨店女孩同一营业日在小牧与名古屋都有出勤，且互不重叠", async () => {
    const rows = await query<{ slug: string }>(
      `SELECT DISTINCT s.slug FROM shifts sh JOIN shops s ON s.id = sh.shop_id
        WHERE sh.cast_id = $1 AND sh.period && tstzrange($2, $3)`,
      [s.castIds.aoi, at(s.startDate, "06:00"), at(s.startDate, "30:00")],
    );
    expect(rows.map((r) => r.slug).sort()).toEqual(["komaki", "nagoya"]);
  });

  it("同一个人跨店出勤重叠 → 被排他约束拒绝（23P01）", async () => {
    // 种子里 aoi 当天在小牧 12:00–17:00；这里在名古屋插 16:00–20:00
    await expect(
      insertShift("nagoya", "aoi", at(s.startDate, "16:00"), at(s.startDate, "20:00")),
    ).rejects.toMatchObject({ code: "23P01" });
  });

  it("同店首尾相接（17:00 结束 / 17:00 开始）不算重叠；跨店首尾相接违反移动缓冲（FS060）", async () => {
    await insertShift("komaki", "aoi", at(s.startDate, "17:00"), at(s.startDate, "17:30"));
    await expect(
      insertShift("nagoya", "aoi", at(s.startDate, "17:30"), at(s.startDate, "18:00")),
    ).rejects.toMatchObject({ code: "FS060" });
  });

  it("已取消的出勤不占位", async () => {
    const date = addDays(s.startDate, 10);
    await insertShift("komaki", "aoi", at(date, "12:00"), at(date, "18:00"));
    await query("UPDATE shifts SET status = 'cancelled' WHERE cast_id = $1 AND lower(period) = $2", [
      s.castIds.aoi,
      at(date, "12:00"),
    ]);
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

  it("所属店快照由系统取，调用方填不进；応援班次缺所属店确认 → 不能直接生效", async () => {
    const date = addDays(s.startDate, 14);
    await expect(
      query(
        `INSERT INTO shifts (shop_id, cast_id, period, status, host_approved_by, host_approved_at)
         VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, now())`,
        [s.shopIds.gifu, s.castIds.hinata, at(date, "12:00"), at(date, "13:00"), s.userIds["gifu.manager"]],
      ),
    ).rejects.toMatchObject({ code: "23514" }); // shifts_confirmed_needs_approvals
    const [row] = await query<{ home_shop_id: string; is_ouen: boolean; cast_response: string }>(
      `INSERT INTO shifts (shop_id, cast_id, period, status, home_shop_id)
       VALUES ($1, $2, tstzrange($3, $4, '[)'), 'requested', $1) RETURNING home_shop_id, is_ouen, cast_response`,
      [s.shopIds.gifu, s.castIds.hinata, at(date, "12:00"), at(date, "13:00")],
    );
    expect(row).toEqual({ home_shop_id: s.shopIds.komaki, is_ouen: true, cast_response: "pending" });
  });

  it("审批人必须是对应店的店长：店员或他店店长签不了", async () => {
    const date = addDays(s.startDate, 15);
    for (const approver of [s.userIds["gifu.staff"], s.userIds["komaki.manager"]]) {
      await expect(
        query(
          `INSERT INTO shifts (shop_id, cast_id, period, status, host_approved_by, host_approved_at)
           VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, now())`,
          [s.shopIds.gifu, s.castIds.yui, at(date, "12:00"), at(date, "13:00"), approver],
        ),
      ).rejects.toMatchObject({ code: "FS067" });
    }
  });

  it("班次的时间/店/人不可改（变更＝取消＋重新申请）", async () => {
    await expect(
      query("UPDATE shifts SET period = tstzrange(lower(period), upper(period) + interval '1 hour') WHERE cast_id = $1", [
        s.castIds.yui,
      ]),
    ).rejects.toMatchObject({ code: "FS061" });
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
      query("UPDATE casts SET age = 17 WHERE id = $1", [s.castIds.yui]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("艺名在法人内唯一（个人页全连锁一个）", async () => {
    await expect(query("UPDATE casts SET stage_name = 'あおい' WHERE id = $1", [s.castIds.yui])).rejects.toMatchObject({
      code: "23505",
    });
  });

  it("各店价格独立：三店 60/50 分最便宜コース价格各不相同", async () => {
    const rows = await query<{ slug: string; yen: number }>(
      `SELECT s.slug, min(pi.amount_yen)::int AS yen FROM price_book_courses pi JOIN shops s ON s.id = pi.shop_id
        GROUP BY s.slug ORDER BY s.slug`,
    );
    expect(new Set(rows.map((r) => r.yen)).size).toBe(3);
  });

  it("pool 会话时区为 Asia/Tokyo", async () => {
    const [{ TimeZone }] = (await getPool().query<{ TimeZone: string }>("SHOW TimeZone")).rows;
    expect(TimeZone).toBe("Asia/Tokyo");
  });
});
