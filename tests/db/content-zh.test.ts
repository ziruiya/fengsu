import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, MAX_BUSINESS_MINUTES, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import { createPriceQuote } from "@/server/pricing/repo";
import { listMySchedule, listShopChoices, type CastViewer } from "@/server/cast/portal";
import { loadUserById } from "@/server/users";
import { closePool } from "@/server/db";
import { lineLabel } from "@/i18n/content";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/** 业务数据中文版（0010）：中文为空回退日文、空白中文被拒、报价快照带 labelZh、女孩端按语言取店名。 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("业务数据中文版", () => {
  let s: SeedResult;
  let pool: Pool;
  const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
    (await pool.query(text, params)).rows as T[];

  beforeAll(async () => {
    s = await resetTestDatabase(new Date());
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 4, options: "-c TimeZone=Asia/Tokyo" });
  });
  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("fs_l10n：zh 有值取中文，NULL 回退日文；ja 永远取日文", async () => {
    const [r] = await sql<{ a: string; b: string; c: string }>(
      "SELECT fs_l10n('日', '中', 'zh') AS a, fs_l10n('日', NULL, 'zh') AS b, fs_l10n('日', '中', 'ja') AS c",
    );
    expect(r).toEqual({ a: "中", b: "日", c: "日" });
  });

  it("空白中文被 CHECK 拒绝（没有中文就留 NULL）", async () => {
    await expect(sql("UPDATE shops SET name_zh = '  ' WHERE id = $1", [s.shopIds.komaki])).rejects.toThrow(/check/i);
    await sql("UPDATE shops SET name_zh = NULL WHERE id = $1", [s.shopIds.gifu]);
    const [g] = await sql<{ n: string }>("SELECT fs_l10n(name, name_zh, 'zh') AS n FROM shops WHERE id = $1", [s.shopIds.gifu]);
    expect(g.n).toBe("テスト岐阜店");
    await sql("UPDATE shops SET name_zh = '测试岐阜店' WHERE id = $1", [s.shopIds.gifu]);
  });

  it("发布后的价格簿连中文列也冻结", async () => {
    await expect(
      sql("UPDATE price_books SET extra_cost_note_zh = '改' WHERE shop_id = $1 AND status = 'published'", [s.shopIds.komaki]),
    ).rejects.toThrow();
  });

  it("报价快照每行带 labelZh，旧快照没有时回退日文", async () => {
    const [course] = await sql<{ id: string }>("SELECT id FROM courses WHERE shop_id = $1 AND minutes = 60", [s.shopIds.komaki]);
    const date = addDays(s.startDate, 3);
    const c = await pool.connect();
    try {
      const q = await createPriceQuote(c, s.shopIds.komaki, {
        startAt: fromBusinessMinutes(date, parseHourLabel("12:00")),
        courseId: course.id,
        nomination: "main",
        castId: s.castIds.sakura,
      });
      const byKind = Object.fromEntries(q.lines.map((l) => [l.kind, l]));
      expect(byKind.course).toMatchObject({ label: "60分コース", labelZh: "60分钟套餐" });
      expect(byKind.nomination.labelZh).toBe("正式指名");
      expect(byKind.cast_fee.labelZh).toBe("特别指名费");
      expect(q.lines.every((l) => l.labelZh)).toBe(true);
      expect(lineLabel({ label: "60分コース" }, "zh")).toBe("60分コース");
    } finally {
      c.release();
    }
  });

  it("女孩端：班表与可申请店铺按语言显示店名", async () => {
    const aoi = (await loadUserById(s.userIds["cast.aoi"])) as CastViewer;
    const range = [fromBusinessMinutes(s.startDate, 0), fromBusinessMinutes(addDays(s.startDate, 7), MAX_BUSINESS_MINUTES)] as const;
    const zh = await listMySchedule(aoi.castId, ...range, "zh");
    const ja = await listMySchedule(aoi.castId, ...range);
    expect(zh.length).toBeGreaterThan(0);
    expect(new Set(zh.map((x) => x.shopName))).toEqual(new Set(["测试小牧店", "测试名古屋店"]));
    expect(new Set(ja.map((x) => x.shopName))).toEqual(new Set(["テスト小牧店", "テスト名古屋店"]));
    const choices = await listShopChoices(aoi, "zh");
    expect(choices.map((x) => x.name).sort()).toEqual(["测试名古屋店", "测试小牧店", "测试岐阜店"].sort());
  });
});
