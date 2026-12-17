import { afterEach, describe, expect, it } from "vitest";
import { siteCastCondition, siteShopCondition, siteShopPinned } from "@/server/shops";

/**
 * SITE_SHOP_SLUG 固定インスタンスの可視条件（豊田・三好店 正式公開準備批 2026-12-17）。
 * - 無指定（本番 1819nagoya.com）：条件文字列は従来と完全一致（回帰防止）。
 * - 固定時：本站については is_public を問わない。他店については公開＋本店出勤の従来条件を維持。
 */
const saved = process.env.SITE_SHOP_SLUG;
afterEach(() => {
  if (saved === undefined) delete process.env.SITE_SHOP_SLUG;
  else process.env.SITE_SHOP_SLUG = saved;
});

describe("siteShopPinned / 可視条件", () => {
  it("無指定時は従来条件と完全一致", () => {
    delete process.env.SITE_SHOP_SLUG;
    expect(siteShopPinned()).toBe(false);
    expect(siteShopCondition("s", "$2")).toBe("(s.is_public AND s.id = $2::uuid)");
    expect(siteCastCondition("c", "home", "$1")).toBe(
      "(home.is_public AND (home.id = $1::uuid OR EXISTS (\n" +
        "      SELECT 1 FROM shifts _ss_sh\n" +
        "       WHERE _ss_sh.cast_id = c.id AND _ss_sh.status = 'confirmed' AND _ss_sh.shop_id = $1::uuid\n" +
        "         AND upper(_ss_sh.period) > now() - interval '30 days')))",
    );
  });

  it("固定時は本站の is_public を問わない", () => {
    process.env.SITE_SHOP_SLUG = "nukihime";
    expect(siteShopPinned()).toBe(true);
    expect(siteShopCondition("s", "$2")).toBe("(s.id = $2::uuid)");
    const cast = siteCastCondition("c", "home", "$1");
    expect(cast.startsWith("((home.id = $1::uuid) OR (home.is_public AND EXISTS (")).toBe(true);
    expect(cast).toContain("_ss_sh.shop_id = $1::uuid");
  });
});
