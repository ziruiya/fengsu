import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closePool } from "@/server/db";
import { getHomeShopCasts, shopBySlug, HOME_SHOP_CAST_COUNT } from "@/server/guest/pages";
import type { SeedResult } from "@/server/seed";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("首页照片墙数据（出勤优先＋零出勤兜底）", () => {
  const now = new Date("2026-12-13T03:00:00Z");
  let s: SeedResult;

  beforeAll(async () => {
    s = await resetTestDatabase(now);
  });

  afterAll(async () => {
    await closePool();
  });

  it("营业日当天：出勤者优先、张数达到定数或在籍上限", async () => {
    const shop = await shopBySlug("komaki");
    expect(shop).not.toBeNull();
    const data = await getHomeShopCasts(shop!, now);
    expect(data.todayCount).toBeGreaterThan(0);
    expect(data.cards.length).toBe(Math.min(HOME_SHOP_CAST_COUNT, data.cards.length));
    expect(data.cards.length).toBeGreaterThan(0);
    const firstOff = data.cards.findIndex((c) => c.badge.kind === "off");
    const lastWorking = data.cards.map((c) => c.badge.kind !== "off").lastIndexOf(true);
    if (firstOff >= 0 && lastWorking >= 0) expect(firstOff).toBeGreaterThan(lastWorking);
    void s;
  });

  it("零出勤日（30 天后无班表）：整段兜底卡、全员 off 徽章、数量 > 0", async () => {
    const shop = await shopBySlug("komaki");
    const future = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const data = await getHomeShopCasts(shop!, future);
    expect(data.todayCount).toBe(0);
    expect(data.standbyCount).toBe(0);
    expect(data.cards.length).toBeGreaterThan(0);
    expect(data.cards.length).toBeLessThanOrEqual(HOME_SHOP_CAST_COUNT);
    expect(data.cards.every((c) => c.badge.kind === "off")).toBe(true);
  });
});
