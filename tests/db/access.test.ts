import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, query } from "@/server/db";
import { canAccessShop, canUseAdmin, canUseCastPortal, homePathFor } from "@/server/authz";
import { authenticate, createSession, listAccessibleShops, loadUserById, loadUserBySessionToken } from "@/server/users";
import {
  getMyShifts,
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

d("角色与店铺隔离", () => {
  let s: SeedResult;
  beforeAll(async () => {
    s = await resetTestDatabase(new Date("2026-12-12T06:00:00Z"));
  });
  afterAll(closePool);

  const user = async (login: string) => (await loadUserById(s.userIds[login]))!;
  const shop = async (slug: string) => {
    const row = (await getShopById(s.shopIds[slug]))!;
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

  it("小牧店长只能进小牧，进不了岐阜/名古屋", async () => {
    const u = await user("komaki.manager");
    expect(canAccessShop(u, await shop("komaki"))).toBe(true);
    expect(canAccessShop(u, await shop("gifu"))).toBe(false);
    expect(canAccessShop(u, await shop("nagoya"))).toBe(false);
    expect((await listAccessibleShops(u)).map((x) => x.slug)).toEqual(["komaki"]);
  });

  it("本部与经理可见本法人全部三店", async () => {
    for (const login of ["hq", "finance"]) {
      const u = await user(login);
      expect((await listAccessibleShops(u)).map((x) => x.slug)).toEqual(["gifu", "komaki", "nagoya"]);
      expect(canAccessShop(u, await shop("nagoya"))).toBe(true);
    }
  });

  it("他法人的店一律拒绝（即便是本部角色）", async () => {
    const u = await user("hq");
    expect(canAccessShop(u, { id: s.shopIds.komaki, corporationId: "00000000-0000-0000-0000-000000000000" })).toBe(false);
  });

  it("女孩账号进不了管理端，只能进女孩端；落地页正确", async () => {
    const cast = await user("cast.aoi");
    expect(canUseAdmin(cast)).toBe(false);
    expect(canUseCastPortal(cast)).toBe(true);
    expect(canAccessShop(cast, await shop("komaki"))).toBe(false);
    expect(homePathFor(cast)).toBe("/cast");
    expect(homePathFor(await user("gifu.staff"))).toBe("/admin");
  });

  it("女孩端只取本人出勤，跨店合并显示", async () => {
    const from = fromBusinessMinutes(s.startDate, 0);
    const to = fromBusinessMinutes(addDays(s.startDate, 7), 0);
    const mine = await getMyShifts(s.castIds.aoi, from, to);
    expect(new Set(mine.map((m) => m.shopSlug))).toEqual(new Set(["komaki", "nagoya"]));
    expect(mine.filter((m) => m.isOuen).every((m) => m.shopSlug === "nagoya")).toBe(true);
    const other = await getMyShifts(s.castIds.yui, from, to);
    expect(other.every((m) => m.shopSlug === "gifu")).toBe(true);
  });

  it("店铺出勤表只含本店女孩", async () => {
    const row = (await getShopById(s.shopIds.gifu))!;
    const board = await getShopWeekBoard(row, s.startDate, 7, { publicOnly: false });
    expect(board.casts.map((c) => c.stageName).sort()).toEqual(["かえで", "ゆい", "りん"]);
    expect(board.dates).toHaveLength(7);
  });

  it("§15.3 応援女孩出现在勤務店的出勤表（标応援），班次只显示该店的；所属店照常列出她", async () => {
    const nagoya = await getShopWeekBoard((await getShopById(s.shopIds.nagoya))!, s.startDate, 7, { publicOnly: true });
    const aoiN = nagoya.casts.find((c) => c.stageName === "あおい")!;
    expect(aoiN.ouenHere).toBe(true);
    expect(Object.values(aoiN.shifts).flat().every((x) => x.isOuen)).toBe(true);
    const komaki = await getShopWeekBoard((await getShopById(s.shopIds.komaki))!, s.startDate, 7, { publicOnly: true });
    const aoiK = komaki.casts.find((c) => c.stageName === "あおい")!;
    expect(aoiK.ouenHere).toBe(false);
    expect(Object.values(aoiK.shifts).flat().every((x) => !x.isOuen)).toBe(true);
    // 同一营业日两店的班次各在各店的表里
    expect(aoiK.shifts[s.startDate]).toHaveLength(1);
    expect(aoiN.shifts[s.startDate]).toHaveLength(1);
  });

  it("§15.3 个人页全连锁一个：按日期列出她在各店的出勤并标明店铺", async () => {
    const from = fromBusinessMinutes(s.startDate, 0);
    const to = fromBusinessMinutes(addDays(s.startDate, 7), 0);
    const p = (await getPublicCastProfile(s.castIds.aoi, from, to))!;
    expect(p.homeShop.slug).toBe("komaki");
    const today = p.shifts.filter((x) => x.businessDate === s.startDate);
    expect(today.map((x) => x.shopSlug)).toEqual(["komaki", "nagoya"]); // 上午小牧、晚上名古屋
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
