import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closePool } from "@/server/db";
import { getAreaPage } from "@/server/guest/area";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("区域页确定信息（Dot P0 对账：件数基础数据・起价・交通費）", () => {
  beforeAll(async () => {
    await resetTestDatabase(new Date("2026-12-13T03:00:00Z"));
  });

  afterAll(async () => {
    await closePool();
  });

  it("小牧区域页：店铺带最安コース価格与本市交通費（种子価格表から算出）", async () => {
    const page = await getAreaPage("komaki", null, new Date("2026-12-13T03:00:00Z"));
    expect(page).not.toBeNull();
    expect(page!.shops.length).toBeGreaterThan(0);
    const komaki = page!.shops.find((s) => s.slug === "komaki");
    expect(komaki).toBeDefined();
    // 种子：60分 15,000 が最安、小牧市への交通費は 0
    expect(komaki!.minCourseYen).toBe(15000);
    expect(komaki!.areaFeeYen).toBe(0);
  });

  it("岐阜区域页：交通費は岐阜市の行から引く（0）", async () => {
    const page = await getAreaPage("gifu", null, new Date("2026-12-13T03:00:00Z"));
    const gifu = page!.shops.find((s) => s.slug === "gifu");
    expect(gifu).toBeDefined();
    expect(gifu!.areaFeeYen).toBe(0);
    expect(gifu!.minCourseYen).not.toBeNull();
  });
});
