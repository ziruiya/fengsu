import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import { closePool, query } from "@/server/db";
import {
  getPublicCastProfile,
  getPublicShopBySlug,
  getSiteShop,
  listPublicShops,
  siteCastCondition,
  siteShopCondition,
} from "@/server/shops";
import { listStationPaths } from "@/server/guest/station";
import { listAreaPaths } from "@/server/guest/area";
import { getCastDaySegments } from "@/server/guest/timetable";
import { getDiary, listLatestDiaries, listSitemapDiaries } from "@/server/content/diaries";
import { approveSubmission, submitDiary, type CastViewer } from "@/server/content/submissions";
import { loadUserById } from "@/server/users";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 单店化 B-3：单店是代码固有形态，本站 = DB 中唯一 is_public 店（getSiteShop fail-closed 解析），
 * 客人端查询按解析出的本站 shop_id 过滤。种子：小牧公开（本站），岐阜/名古屋为非公开演示店。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("单店固有形态（B-3）", () => {
  let s: SeedResult;
  const range = () => [new Date(`${s.startDate}T00:00:00+09:00`), new Date(`${addDays(s.startDate, 7)}T06:00:00+09:00`)] as const;

  beforeAll(async () => {
    s = await resetTestDatabase();
  });
  afterAll(async () => {
    await closePool();
  });

  it("种子即单店：只有小牧公开，本站解析落到小牧，演示店店铺页查不到", async () => {
    const rows = await query<{ slug: string; is_public: boolean }>("SELECT slug, is_public FROM shops ORDER BY slug");
    expect(rows).toEqual([
      { slug: "gifu", is_public: false },
      { slug: "komaki", is_public: true },
      { slug: "nagoya", is_public: false },
    ]);
    expect((await getSiteShop())?.id).toBe(s.shopIds.komaki);
    const shops = await listPublicShops(s.startDate);
    expect(shops.map((x) => x.slug)).toEqual(["komaki"]);
    expect(await getPublicShopBySlug("komaki")).not.toBeNull();
    expect(await getPublicShopBySlug("gifu")).toBeNull();
    expect(await getPublicShopBySlug("nagoya")).toBeNull();
  });

  it("エリア・駅着陆页只剩本站相关", async () => {
    const komaki = (await listPublicShops(s.startDate))[0];
    const areas = await listAreaPaths();
    const stations = await listStationPaths();
    expect(areas.length).toBeGreaterThan(0);
    for (const a of areas) expect(a.path.startsWith(`/area/${komaki.areaSlug}`)).toBe(true);
    const stationPaths = stations.map((x) => x.path);
    expect(stationPaths).toContain("/station/komaki-test");
    for (const demo of ["/station/gifu-test", "/station/nagoya-test", "/station/ichinomiya-test"]) {
      expect(stationPaths).not.toContain(demo);
    }
  });

  it("演示店女孩个人页查不到；本站女孩只显示本站出勤", async () => {
    const [from, to] = range();
    expect(await getPublicCastProfile(s.castIds.yui, from, to)).toBeNull();
    expect(await getPublicCastProfile(s.castIds.nana, from, to)).toBeNull();
    const aoi = await getPublicCastProfile(s.castIds.aoi, from, to);
    expect(aoi?.homeShop.slug).toBe("komaki");
    expect(aoi!.shifts.length).toBeGreaterThan(0);
    expect(aoi!.shifts.every((x) => x.shopSlug === "komaki")).toBe(true);
    const segs = await getCastDaySegments(s.castIds.aoi, s.startDate, new Date());
    expect(segs.length).toBeGreaterThan(0);
    expect(segs.every((x) => x.shop.slug === "komaki")).toBe(true);
    // 演示店女孩即使在本店排了确认出勤，所属店非公开仍不可见（个人页与分段都不出）
    const [shift] = await query<{ id: string }>(
      `INSERT INTO shifts (shop_id, cast_id, period, status, entered_by, host_approved_by, host_approved_at,
                           home_approved_by, home_approved_at)
       VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, $6, now(), $7, now()) RETURNING id`,
      [
        s.shopIds.komaki,
        s.castIds.yui,
        new Date(`${s.startDate}T05:00:00+09:00`),
        new Date(`${s.startDate}T09:00:00+09:00`),
        s.userIds["cast.yui"],
        s.userIds["komaki.manager"],
        s.userIds["gifu.manager"],
      ],
    );
    try {
      expect(await getPublicCastProfile(s.castIds.yui, from, to)).toBeNull();
    } finally {
      await query("DELETE FROM shifts WHERE id = $1", [shift.id]);
    }
  });

  it("演示店女孩的日记客人端不可见（列表/详情/sitemap），本站女孩的可见", async () => {
    const input = { title: "単店テスト日記", body: "架空のテスト本文", consent: true, audience: "public" } as const;
    const yui = (await loadUserById(s.userIds["cast.yui"])) as CastViewer;
    const aoi = (await loadUserById(s.userIds["cast.aoi"])) as CastViewer;
    const reviewer = (await loadUserById(s.userIds["komaki.manager"]))!;
    const demo = await submitDiary(yui, input);
    const own = await submitDiary(aoi, input);
    await approveSubmission(reviewer, demo.submissionId);
    await approveSubmission(reviewer, own.submissionId);
    const entries = await listLatestDiaries(undefined, 50);
    expect(entries.map((e) => e.id)).toContain(own.submissionId);
    expect(entries.map((e) => e.id)).not.toContain(demo.submissionId);
    expect(await getDiary(s.castIds.yui, demo.submissionId)).toBeNull();
    expect(await getDiary(s.castIds.aoi, own.submissionId)).not.toBeNull();
    expect((await listSitemapDiaries()).map((e) => e.id)).not.toContain(demo.submissionId);
  });

  it("SQL 条件构造器：别名与占位符只收白名单（防注入）", () => {
    expect(siteShopCondition("s", "$2")).toBe("(s.is_public AND s.id = $2::uuid)");
    expect(siteCastCondition("c", "sh", "$3")).toContain("_ss_sh.shop_id = $3::uuid");
    expect(() => siteShopCondition("s; DROP", "$1")).toThrow();
    expect(() => siteShopCondition("s", "$1; DROP")).toThrow();
    expect(() => siteCastCondition("c", "sh", "1")).toThrow();
  });

  it("多家公开店 = 配置错误：本站解析 fail-closed 抛错，不静默选一家", async () => {
    await query("UPDATE shops SET is_public = true WHERE slug = 'gifu'");
    try {
      await expect(getSiteShop()).rejects.toThrow(/多家公开店铺/);
      await expect(listPublicShops(s.startDate)).rejects.toThrow(/多家公开店铺/);
    } finally {
      await query("UPDATE shops SET is_public = false WHERE slug = 'gifu'");
    }
    expect((await getSiteShop())?.slug).toBe("komaki");
  });

  it("零家公开且多家店：无法判定本站，抛错不猜", async () => {
    await query("UPDATE shops SET is_public = false WHERE slug = 'komaki'");
    try {
      await expect(getSiteShop()).rejects.toThrow(/没有公开店铺且库中有多家店/);
    } finally {
      await query("UPDATE shops SET is_public = true WHERE slug = 'komaki'");
    }
  });

  // 放最后：把库收成真正的单店（其余用例依赖种子三店）
  it("零家公开但全库仅一家店：管理端可进（解析得到本站），客人端仍不可见", async () => {
    await query("TRUNCATE shops CASCADE");
    await query(
      `INSERT INTO shops (corporation_id, slug, name, genre, prefecture, city, area_label, phone,
                          business_type, open_minute, close_minute, is_public)
       VALUES ($1, 'komaki', '小牧店', 'デリヘル', '愛知県', '小牧市', '小牧', '000-0000-0001',
               'dispatch', 600, 1440, false)`,
      [s.corporationId],
    );
    const site = await getSiteShop();
    expect(site?.slug).toBe("komaki");
    expect(site?.is_public).toBe(false);
    expect(await listPublicShops(s.startDate)).toEqual([]);
    expect(await getPublicShopBySlug("komaki")).toBeNull();
  });
});
