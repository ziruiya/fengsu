import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import { closePool } from "@/server/db";
import { getPublicCastProfile, getPublicShopBySlug, listPublicShops } from "@/server/shops";
import { listStationPaths } from "@/server/guest/station";
import { listAreaPaths } from "@/server/guest/area";
import { getCastDaySegments } from "@/server/guest/timetable";
import { listLatestDiaries } from "@/server/content/diaries";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 一店一站（计划书 §0.2，2026-12-13）：SITE_SHOP_SLUG 设定后客人端只看得到本站一家店。
 * 种子：小牧/岐阜/名古屋三店；あおい所属小牧，隔日去名古屋応援（seed.crossShopPlan）。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("一店一站（SITE_SHOP_SLUG）", () => {
  let s: SeedResult;
  const saved = process.env.SITE_SHOP_SLUG;
  const range = () => [new Date(`${s.startDate}T00:00:00+09:00`), new Date(`${addDays(s.startDate, 7)}T06:00:00+09:00`)] as const;

  beforeAll(async () => {
    s = await resetTestDatabase();
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.SITE_SHOP_SLUG;
    else process.env.SITE_SHOP_SLUG = saved;
  });
  afterAll(async () => {
    await closePool();
  });

  it("未设定时保持多店：三店都公开，応援标记照常", async () => {
    delete process.env.SITE_SHOP_SLUG;
    const shops = await listPublicShops(s.startDate);
    expect(shops.map((x) => x.slug).sort()).toEqual(["gifu", "komaki", "nagoya"]);
    const [from, to] = range();
    const aoi = await getPublicCastProfile(s.castIds.aoi, from, to);
    expect(aoi?.homeShop.slug).toBe("komaki");
    expect(new Set(aoi?.shifts.map((x) => x.shopSlug))).toEqual(new Set(["komaki", "nagoya"]));
    expect(aoi?.shifts.some((x) => x.isOuen)).toBe(true);
  });

  it("小牧站：只列小牧，其他店的店铺页查不到", async () => {
    process.env.SITE_SHOP_SLUG = "komaki";
    const shops = await listPublicShops(s.startDate);
    expect(shops.map((x) => x.slug)).toEqual(["komaki"]);
    expect(shops[0].showOuenBadge).toBe(false);
    expect(await getPublicShopBySlug("komaki")).not.toBeNull();
    expect(await getPublicShopBySlug("gifu")).toBeNull();
    expect(await getPublicShopBySlug("nagoya")).toBeNull();
  });

  it("小牧站：エリア・駅着陆页只剩小牧相关", async () => {
    delete process.env.SITE_SHOP_SLUG;
    const allAreas = await listAreaPaths();
    const allStations = await listStationPaths();
    process.env.SITE_SHOP_SLUG = "komaki";
    const komaki = (await listPublicShops(s.startDate))[0];
    const areas = await listAreaPaths();
    const stations = await listStationPaths();
    expect(areas.length).toBeGreaterThan(0);
    expect(areas.length).toBeLessThan(allAreas.length);
    for (const a of areas) expect(a.path.startsWith(`/area/${komaki.areaSlug}`)).toBe(true);
    expect(stations.length).toBeLessThanOrEqual(allStations.length);
  });

  it("小牧站：岐阜的女孩个人页查不到；あおい只显示小牧的出勤、无応援标记", async () => {
    process.env.SITE_SHOP_SLUG = "komaki";
    const [from, to] = range();
    expect(await getPublicCastProfile(s.castIds.yui, from, to)).toBeNull();
    const aoi = await getPublicCastProfile(s.castIds.aoi, from, to);
    expect(aoi?.homeShop.slug).toBe("komaki");
    expect(aoi!.shifts.length).toBeGreaterThan(0);
    expect(aoi!.shifts.every((x) => x.shopSlug === "komaki" && !x.isOuen)).toBe(true);
    // 当天出勤分段也只剩小牧
    const segs = await getCastDaySegments(s.castIds.aoi, s.startDate, new Date());
    expect(segs.every((x) => x.shop.slug === "komaki" && !x.shop.isOuen)).toBe(true);
  });

  it("名古屋站：応援来的あおい能看到，但所属显示为名古屋、只有名古屋的出勤", async () => {
    process.env.SITE_SHOP_SLUG = "nagoya";
    const [from, to] = range();
    const aoi = await getPublicCastProfile(s.castIds.aoi, from, to);
    expect(aoi).not.toBeNull();
    expect(aoi!.homeShop.slug).toBe("nagoya");
    expect(aoi!.shifts.length).toBeGreaterThan(0);
    expect(aoi!.shifts.every((x) => x.shopSlug === "nagoya" && !x.isOuen)).toBe(true);
    // 小牧所属、从不来名古屋的女孩查不到
    expect(await getPublicCastProfile(s.castIds.hinata, from, to)).toBeNull();
  });

  it("日记只出本站可见女孩的", async () => {
    process.env.SITE_SHOP_SLUG = "gifu";
    const entries = await listLatestDiaries(undefined, 50);
    const gifuCasts = new Set(Object.entries(s.homeShopOf).filter(([, shop]) => shop === "gifu").map(([key]) => s.castIds[key]));
    for (const e of entries) expect(gifuCasts.has(e.castId)).toBe(true);
  });
});
