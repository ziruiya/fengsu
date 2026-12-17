import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, query } from "@/server/db";
import { ADMIN_ROLES, canAccessSiteShop, canUseAdmin, canUseCastPortal, hasRole, homePathFor } from "@/server/authz";
import { authenticate, createSession, loadUserById, loadUserBySessionToken } from "@/server/users";
import {
  getMyShifts,
  getSiteShop,
  getPublicCastProfile,
  getPublicShopBySlug,
  getShopById,
  getShopWeekBoard,
  listPublicShops,
} from "@/server/shops";
import { DEV_PASSWORD, type SeedResult } from "@/server/seed";
import { fromBusinessMinutes, addDays } from "@/lib/time/tokyo";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;

d("角色与单店管理端（B-2：角色单店全局）", () => {
  let s: SeedResult;
  beforeAll(async () => {
    s = await resetTestDatabase(new Date("2026-12-12T06:00:00Z"));
  });
  afterAll(closePool);

  const user = async (login: string) => (await loadUserById(s.userIds[login]))!;
  const siteScope = async () => {
    const row = (await getSiteShop())!;
    return { id: row.id, corporationId: row.corporation_id };
  };

  it("登录：正确密码通过，错误密码与不存在的账号都返回 null", async () => {
    expect(await authenticate("komaki.staff", DEV_PASSWORD)).toBe(s.userIds["komaki.staff"]);
    expect(await authenticate("komaki.staff", "wrong")).toBeNull();
    expect(await authenticate("nobody", DEV_PASSWORD)).toBeNull();
  });

  it("会话：令牌可取回用户；过期会话无效；库里不存明文令牌", async () => {
    const { token } = await createSession(s.userIds.hq);
    expect((await loadUserBySessionToken(token))?.id).toBe(s.userIds.hq);
    const leaked = await query("SELECT 1 FROM sessions WHERE encode(token_hash, 'escape') = $1", [token]);
    expect(leaked).toHaveLength(0);
    await query("UPDATE sessions SET expires_at = now() - interval '1 second'");
    expect(await loadUserBySessionToken(token)).toBeNull();
  });

  it("本站解析：SITE_SHOP_SLUG 未设定时确定性落到最早创建的店（种子为小牧）", async () => {
    const saved = process.env.SITE_SHOP_SLUG;
    try {
      delete process.env.SITE_SHOP_SLUG;
      expect((await getSiteShop())?.slug).toBe("komaki");
      process.env.SITE_SHOP_SLUG = "komaki";
      expect((await getSiteShop())?.slug).toBe("komaki");
      expect((await getSiteShop())?.id).toBe(s.shopIds.komaki);
    } finally {
      if (saved === undefined) delete process.env.SITE_SHOP_SLUG;
      else process.env.SITE_SHOP_SLUG = saved;
    }
  });

  it("现有管理员账号全部可进本站管理端（角色不再带店铺维度）", async () => {
    const scope = await siteScope();
    for (const login of [
      "komaki.manager", "komaki.staff", "gifu.manager", "gifu.staff",
      "nagoya.manager", "nagoya.staff", "hq", "finance",
    ]) {
      const u = await user(login);
      expect(canUseAdmin(u), login).toBe(true);
      expect(canAccessSiteShop(u, scope), login).toBe(true);
      expect(hasRole(u, ADMIN_ROLES), login).toBe(true);
    }
  });

  it("角色不足仍被拦：店员进不了店长/本部功能区，本部功能区只给 hq", async () => {
    const scope = await siteScope();
    const staff = await user("komaki.staff");
    expect(canAccessSiteShop(staff, scope, ["manager", "hq"])).toBe(false);
    expect(canAccessSiteShop(staff, scope, ["hq"])).toBe(false);
    const manager = await user("komaki.manager");
    expect(canAccessSiteShop(manager, scope, ["manager", "hq"])).toBe(true);
    expect(canAccessSiteShop(manager, scope, ["hq"])).toBe(false);
    const hq = await user("hq");
    expect(canAccessSiteShop(hq, scope, ["hq"])).toBe(true);
    const finance = await user("finance");
    expect(canAccessSiteShop(finance, scope, ["hq", "finance"])).toBe(true);
    expect(canAccessSiteShop(finance, scope, ["manager", "hq"])).toBe(false);
  });

  it("他法人一律拒绝（即便是本部角色）", async () => {
    const u = await user("hq");
    expect(canAccessSiteShop(u, { corporationId: "00000000-0000-0000-0000-000000000000" })).toBe(false);
  });

  it("女孩账号进不了管理端，只能进女孩端；落地页正确", async () => {
    const cast = await user("cast.aoi");
    expect(canUseAdmin(cast)).toBe(false);
    expect(canUseCastPortal(cast)).toBe(true);
    expect(canAccessSiteShop(cast, await siteScope())).toBe(false);
    expect(homePathFor(cast)).toBe("/cast");
    expect(homePathFor(await user("gifu.staff"))).toBe("/admin");
  });

  it("女孩端只取本人出勤", async () => {
    const from = fromBusinessMinutes(s.startDate, 0);
    const to = fromBusinessMinutes(addDays(s.startDate, 7), 0);
    const mine = await getMyShifts(s.castIds.aoi, from, to);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((m) => m.shopSlug === "komaki")).toBe(true);
    const other = await getMyShifts(s.castIds.yui, from, to);
    expect(other.every((m) => m.shopSlug === "gifu")).toBe(true);
  });

  it("店铺出勤表只含本店女孩", async () => {
    const row = (await getShopById(s.shopIds.gifu))!;
    const board = await getShopWeekBoard(row, s.startDate, 7, { publicOnly: false });
    expect(board.casts.map((c) => c.stageName).sort()).toEqual(["かえで", "ゆい", "りん"]);
    expect(board.dates).toHaveLength(7);
  });

  it("店铺出勤表只列本店班次：别店女孩不出现，所属店照常列出她", async () => {
    const nagoya = await getShopWeekBoard((await getShopById(s.shopIds.nagoya))!, s.startDate, 7, { publicOnly: true });
    expect(nagoya.casts.some((c) => c.stageName === "あおい")).toBe(false);
    const komaki = await getShopWeekBoard((await getShopById(s.shopIds.komaki))!, s.startDate, 7, { publicOnly: true });
    const aoiK = komaki.casts.find((c) => c.stageName === "あおい")!;
    expect(Object.values(aoiK.shifts).flat().length).toBeGreaterThan(0);
    expect(aoiK.shifts[s.startDate]).toHaveLength(1);
  });

  it("个人页：按日期列出她在本店的出勤并标明店铺", async () => {
    const from = fromBusinessMinutes(s.startDate, 0);
    const to = fromBusinessMinutes(addDays(s.startDate, 7), 0);
    const p = (await getPublicCastProfile(s.castIds.aoi, from, to))!;
    expect(p.homeShop.slug).toBe("komaki");
    expect(p.shifts.length).toBeGreaterThan(0);
    expect(p.shifts.every((x) => x.shopSlug === "komaki")).toBe(true);
    const today = p.shifts.filter((x) => x.businessDate === s.startDate);
    expect(today).toHaveLength(1);
    expect(JSON.stringify(p)).not.toContain("実名");
    expect(await getPublicCastProfile("not-a-uuid", from, to)).toBeNull();
  });

  it("业态开关：無店舗型前台不输出地址、改显示派遣エリア；切回即恢复", async () => {
    await query("UPDATE shops SET business_type = 'store' WHERE slug = 'nagoya'");
    const before = (await getPublicShopBySlug("nagoya"))!;
    expect(before.location.mode).toBe("address");
    await query("UPDATE shops SET business_type = 'dispatch' WHERE slug = 'nagoya'");
    const after = (await getPublicShopBySlug("nagoya"))!;
    expect(after.location).toEqual({ mode: "dispatch", areas: ["名古屋市中区", "名古屋市中村区", "名古屋市東区"] });
    expect(JSON.stringify(after)).not.toContain("架空の住所");
    await query("UPDATE shops SET business_type = 'store' WHERE slug = 'nagoya'");
    expect((await getPublicShopBySlug("nagoya"))?.location.mode).toBe("address");
    await query("UPDATE shops SET business_type = 'dispatch' WHERE slug = 'nagoya'");
  });

  it("首页店铺列表：三店、今日出勤人数 > 0、无内部字段", async () => {
    const list = await listPublicShops(s.startDate);
    expect(list).toHaveLength(3);
    expect(list.every((x) => x.todayCastCount > 0)).toBe(true);
    expect(JSON.stringify(list)).not.toContain("corporation");
  });
});
