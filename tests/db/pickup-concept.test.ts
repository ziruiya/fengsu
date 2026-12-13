import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closePool, query } from "@/server/db";
import { getPickupCasts, shopBySlug } from "@/server/guest/pages";
import type { SeedResult } from "@/server/seed";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("店舗コンセプト＋ピックアップ枠（0025）", () => {
  const now = new Date("2026-12-13T03:00:00Z");
  let s: SeedResult;

  beforeAll(async () => {
    s = await resetTestDatabase(now);
  });

  afterAll(async () => {
    await closePool();
  });

  it("コンセプトは種データから前台ビューに載る（日中）", async () => {
    const ja = await shopBySlug("komaki", "ja");
    const zh = await shopBySlug("komaki", "zh");
    expect(ja?.concept).toBeTruthy();
    expect(ja?.concept).toContain("出張専門店");
    expect(zh?.concept).toBeTruthy();
    expect(zh?.concept).not.toBe(ja?.concept);
  });

  it("ピックアップ未設定時は先頭カードで代替し空にならない", async () => {
    const shop = await shopBySlug("komaki");
    const picked = await getPickupCasts(shop!, now);
    expect(picked.length).toBeGreaterThan(0);
    expect(picked.length).toBeLessThanOrEqual(4);
  });

  it("is_pickup を立てると pickup_sort 順に返る", async () => {
    const shopId = s.shopIds.komaki;
    const rows = await query<{ id: string; stage_name: string }>(
      `SELECT id, stage_name FROM casts WHERE home_shop_id = $1 AND profile_public ORDER BY sort, stage_name LIMIT 3`,
      [shopId],
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
    // 逆順に pickup_sort を振る：2番目を先頭に
    await query(`UPDATE casts SET is_pickup = true, pickup_sort = 2 WHERE id = $1`, [rows[0].id]);
    await query(`UPDATE casts SET is_pickup = true, pickup_sort = 1 WHERE id = $1`, [rows[1].id]);
    const shop = await shopBySlug("komaki");
    const picked = await getPickupCasts(shop!, now);
    const names = picked.map((c) => c.stageName);
    expect(names[0]).toBe(rows[1].stage_name);
    expect(names).toContain(rows[0].stage_name);
    await query(`UPDATE casts SET is_pickup = false, pickup_sort = 0 WHERE home_shop_id = $1`, [shopId]);
  });
});
