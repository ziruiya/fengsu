import { afterEach, describe, expect, it } from "vitest";
import { homeNavLabel, isSingleShopSite, publicCastSql, publicShopSql, siteShopSlug } from "@/server/site-shop";

/** 一店一站（计划书 §0.2）：SITE_SHOP_SLUG 的解析与 SQL 片段 */
describe("site-shop 配置", () => {
  const saved = process.env.SITE_SHOP_SLUG;
  afterEach(() => {
    if (saved === undefined) delete process.env.SITE_SHOP_SLUG;
    else process.env.SITE_SHOP_SLUG = saved;
  });

  it("未设定：多店站，条件与原来一样只看 is_public", () => {
    delete process.env.SITE_SHOP_SLUG;
    expect(siteShopSlug()).toBeNull();
    expect(isSingleShopSite()).toBe(false);
    expect(publicShopSql("s")).toBe("s.is_public");
    expect(publicCastSql("c", "sh")).toBe("sh.is_public");
    expect(homeNavLabel({ shops: "店舗一覧", top: "トップ" })).toBe("店舗一覧");
  });

  it("空白值等同未设定", () => {
    process.env.SITE_SHOP_SLUG = "  ";
    expect(siteShopSlug()).toBeNull();
  });

  it("设定后：店铺条件锁到本站 slug，导航改叫トップ", () => {
    process.env.SITE_SHOP_SLUG = "komaki";
    expect(siteShopSlug()).toBe("komaki");
    expect(publicShopSql("s")).toBe("(s.is_public AND s.slug = 'komaki')");
    const cast = publicCastSql("c", "sh");
    expect(cast).toContain("sh.slug = 'komaki'");
    expect(cast).toContain("_ss_sh.cast_id = c.id");
    expect(homeNavLabel({ shops: "店舗一覧", top: "トップ" })).toBe("トップ");
  });

  it("不合法的 slug 直接报错（防 SQL 注入、防配置错静默变多店）", () => {
    for (const bad of ["Komaki", "komaki'--", "a b", "-x", "小牧"]) {
      process.env.SITE_SHOP_SLUG = bad;
      expect(() => siteShopSlug()).toThrow(/SITE_SHOP_SLUG/);
    }
  });

  it("别名也只收白名单", () => {
    delete process.env.SITE_SHOP_SLUG;
    expect(() => publicShopSql("s; DROP")).toThrow();
  });
});
