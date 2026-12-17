import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SeedResult } from "@/server/seed";
import { authenticate, loadUserById } from "@/server/users";
import { closePool, withTransaction } from "@/server/db";
import type { SessionUser } from "@/server/authz";
import { masterErrorCode } from "@/server/admin/master-common";
import {
  createArea,
  getCorporationMaster,
  deleteArea,
  getShopMaster,
  linkStation,
  unlinkStation,
  updateArea,
  updateBookingSettings,
  updateShopProfile,
  type ShopProfile,
} from "@/server/admin/master-shops";
import {
  addContract,
  createCast,
  getCastMaster,
  getCastPlayItemEditor,
  listShopCasts,
  saveCastPrices,
  saveCastPlayItems,
  updateCastProfile,
  type CastProfile,
} from "@/server/admin/master-casts";
import {
  createCastLogin,
  createStaffUser,
  grantRole,
  listAdminUsers,
  resetPassword,
  revokeRole,
  setUserActive,
} from "@/server/admin/master-staff";
import { masterFlashText, masterMessages } from "@/i18n/messages/master";
import { previewQuote } from "@/server/admin/operations";
import { createPriceQuote, loadEffectivePriceBook } from "@/server/pricing/repo";
import { savePlayItem } from "@/server/admin/master-play-items";
import { getPublicCastPlayItems } from "@/server/guest/play-items";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 管理端主数据录入（店铺・エリア/駅・女孩档案/合同・员工账号）：权限范围、校验、中文栏空→NULL 由画面保证，
 * 这里验服务端的权限（单店化 B-2：角色单店全局，店员/经理仍被拦）、法人隔离、错误码、审计与触发器联动（会话失效）。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("管理端・主数据录入", () => {
  let s: SeedResult;
  let pool: Pool;
  const u: Record<string, SessionUser> = {};
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => masterErrorCode(e),
    );
  const lastAudit = async (action: string) =>
    (await pool.query(`SELECT * FROM audit_logs WHERE action = $1 ORDER BY id DESC LIMIT 1`, [action])).rows[0];

  beforeAll(async () => {
    s = await resetTestDatabase();
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 4 });
    for (const login of ["komaki.staff", "komaki.manager", "nagoya.manager", "gifu.manager", "hq", "finance"]) {
      u[login] = (await loadUserById(s.userIds[login]))!;
    }
  });
  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  async function profileOf(shop: string): Promise<ShopProfile> {
    return (await getShopMaster(u.hq, s.shopIds[shop]))!.profile;
  }

  it("个别价格：所属店保存后立即用于台帐与快照，清空后恢复店铺价", async () => {
    const shopId = s.shopIds.komaki;
    const manager = u["komaki.manager"];
    const castId = (await listShopCasts(manager, shopId))![0].id;
    const book = (await loadEffectivePriceBook(pool, shopId, new Date()))!;
    const courseId = book.courses[0].courseId;
    const startsAt = new Date();
    const draft = { castId, startsAt, courseId, nomination: "main" as const, optionIds: [], extensionMinutes: 0,
      dispatchAreaId: null, firstVisit: false };
    const preview = () => previewQuote(pool, shopId, draft);
    const prices = async () => (await preview()).lines.filter((line) => ["course", "nomination"].includes(line.kind));
    const original = await prices();
    const courseKey = `course_${courseId}`;
    const form = new FormData();
    form.set(courseKey, "23456");
    form.set("nomination_main", "3210");
    form.set("special_fee", "4567");

    expect(await code(saveCastPrices(u["komaki.staff"], shopId, castId, form))).toBe("forbidden");
    await saveCastPrices(manager, shopId, castId, form);
    expect((await lastAudit("master.cast_prices_save")).detail).toMatchObject({
      courses: { [courseId]: [null, 23456] },
      nominations: { main: [null, 3210] },
      specialFee: { amountYen: 4567 },
    });
    const pick = (lines: Awaited<ReturnType<typeof preview>>["lines"]) =>
      lines.filter((line) => ["course", "nomination", "cast_fee"].includes(line.kind)).map((line) => line.amountYen);
    expect(pick((await preview()).lines)).toEqual([23456, 3210, 4567]);
    const saved = await withTransaction((client) => createPriceQuote(client, shopId, { ...draft, startAt: startsAt }));
    expect(pick(saved.lines)).toEqual([23456, 3210, 4567]);
    const [snapshot] = (await pool.query(
      `SELECT f.amount_yen FROM price_quotes q JOIN cast_special_fees f ON f.id = q.cast_special_fee_id WHERE q.id = $1`,
      [saved.id],
    )).rows;
    expect(snapshot.amount_yen).toBe(4567);

    form.set(courseKey, "");
    form.set("nomination_main", "");
    form.set("special_fee", "");
    await saveCastPrices(manager, shopId, castId, form);
    expect(await prices()).toEqual(original);
    expect((await pool.query("SELECT 1 FROM cast_course_prices WHERE cast_id = $1", [castId])).rows).toEqual([]);
    expect((await pool.query("SELECT 1 FROM cast_nomination_fees WHERE cast_id = $1", [castId])).rows).toEqual([]);
    expect((await preview()).lines.find((line) => line.kind === "cast_fee")?.amountYen).toBe(4567);
  });

  it("HQ 新项目进入女孩矩阵，保存后的可否与价格反映到公开页和报价快照", async () => {
    const shopId = s.shopIds.komaki;
    const manager = u["komaki.manager"];
    const [cast] = (await listShopCasts(manager, shopId))!;
    const now = new Date();
    const editor = () => getCastPlayItemEditor(manager, shopId, cast.id);
    const publicItems = () => getPublicCastPlayItems(cast.id, shopId, now);
    const name = "矩阵测试项目";
    const master = new FormData();
    master.set("name", name);
    master.set("name_zh", "矩阵测试项目");
    master.set("sort", "1");
    master.set("active", "on");
    expect(await code(savePlayItem(manager, master))).toBe("forbidden");
    expect((await editor()).some((item) => item.name === name)).toBe(false);
    await savePlayItem(u.hq, master);
    const rows = await editor();
    const item = rows.find((row) => row.name === name)!;
    expect(item).toMatchObject({ available: false, price_yen: null });
    expect(await publicItems()).toEqual([]);

    const base = (await loadEffectivePriceBook(pool, shopId, now))!;
    const option = base.options.find((o) => o.includedFromCourseMinutes === null)!;
    await pool.query("UPDATE options SET play_item_id = $1 WHERE id = $2", [item.id, option.optionId]);
    try {
      expect((await loadEffectivePriceBook(pool, shopId, now, cast.id))!.options
        .some((o) => o.optionId === option.optionId)).toBe(false);

      const matrix = new FormData();
      for (const row of rows) matrix.set(`price_${row.id}`, "");
      matrix.set(`available_${item.id}`, "on");
      expect(await code(saveCastPlayItems(u["komaki.staff"], shopId, cast.id, matrix))).toBe("forbidden");
      await saveCastPlayItems(manager, shopId, cast.id, matrix);
      expect(await publicItems()).toMatchObject([{ id: item.id, price_yen: option.amountYen }]);

      matrix.set(`price_${item.id}`, "0");
      await saveCastPlayItems(manager, shopId, cast.id, matrix);
      expect(await publicItems()).toMatchObject([{ id: item.id, price_yen: 0 }]);
      expect((await lastAudit("cast.play_items.save")).detail.items).toContainEqual({
        play_item_id: item.id, available: true, price_yen: 0,
      });
      const snapshot = await withTransaction((client) => createPriceQuote(client, shopId, {
        castId: cast.id, startAt: now, courseId: base.courses[0].courseId,
        nomination: "main", optionIds: [option.optionId],
      }, { at: now }));
      expect(snapshot.lines.find((line) => line.refId === option.optionId)?.amountYen).toBe(0);

      matrix.delete(`available_${item.id}`);
      await saveCastPlayItems(manager, shopId, cast.id, matrix);
      expect(await publicItems()).toEqual([]);
    } finally {
      await pool.query("UPDATE options SET play_item_id = NULL WHERE id = $1", [option.optionId]);
    }
  });

  it("店铺资料：店长（单店全局）可改，店员/经理不可；改业态为無店舗型不要地址，店舗型必须有地址", async () => {
    const original = await profileOf("komaki");
    const p = { ...original, business_type: "store" as const };
    expect(await code(updateShopProfile(u["nagoya.manager"], s.shopIds.komaki, p))).toBe("ok");
    expect(await code(updateShopProfile(u["komaki.staff"], s.shopIds.komaki, p))).toBe("forbidden");
    expect(await code(updateShopProfile(u.finance, s.shopIds.komaki, p))).toBe("forbidden");
    expect(await code(updateShopProfile(u.hq, s.shopIds.komaki, p))).toBe("ok");
    expect(await code(updateShopProfile(u["komaki.manager"], s.shopIds.komaki, { ...p, public_address: null }))).toBe(
      "invalid.address_required",
    );
    expect(
      await code(
        updateShopProfile(u["komaki.manager"], s.shopIds.komaki, {
          ...p,
          business_type: "dispatch",
          public_address: null,
          name_zh: "小牧测试店",
        }),
      ),
    ).toBe("ok");
    const after = await profileOf("komaki");
    expect(after.business_type).toBe("dispatch");
    expect(after.name_zh).toBe("小牧测试店");
    const a = await lastAudit("master.shop_update");
    expect(a.actor_user_id).toBe(u["komaki.manager"].id);
    expect(a.detail.business_type).toEqual(["store", "dispatch"]);
    await updateShopProfile(u.hq, s.shopIds.komaki, original);
  });

  it("营业时间：必须在切换时刻起 24h 内；slug 只有本部能改", async () => {
    const p = await profileOf("gifu");
    const m = u["gifu.manager"];
    expect(await code(updateShopProfile(m, s.shopIds.gifu, { ...p, day_cutoff_hour: 6, open_minute: 5 * 60 }))).toBe(
      "invalid.hours_cutoff",
    );
    expect(await code(updateShopProfile(m, s.shopIds.gifu, { ...p, open_minute: 1200, close_minute: 1100 }))).toBe(
      "invalid.hours",
    );
    expect(await code(updateShopProfile(m, s.shopIds.gifu, { ...p, slot_minutes: 20 }))).toBe("invalid.slot");
    expect(await code(updateShopProfile(m, s.shopIds.gifu, p, { slug: "gifu-x", area_slug: null, genre_slug: null }))).toBe(
      "forbidden",
    );
    expect(await code(updateShopProfile(u.hq, s.shopIds.gifu, p, { slug: "komaki", area_slug: null, genre_slug: null }))).toBe(
      "dup.slug",
    );
  });

  it("予約運用设定：督促顺序、值守时间成对", async () => {
    const m = (await getShopMaster(u.hq, s.shopIds.nagoya))!;
    const nm = u["nagoya.manager"];
    expect(
      await code(updateBookingSettings(nm, s.shopIds.nagoya, { ...m.settings, first_call_minutes: 12, second_call_minutes: 8 })),
    ).toBe("invalid.call_order");
    expect(
      await code(
        updateBookingSettings(nm, s.shopIds.nagoya, { ...m.settings, staffed_from_minute: 600, staffed_to_minute: null }),
      ),
    ).toBe("invalid.staffed");
    expect(await code(updateBookingSettings(nm, s.shopIds.nagoya, { ...m.settings, hold_minutes: 25 }))).toBe("ok");
    expect((await getShopMaster(u.hq, s.shopIds.nagoya))!.settings.hold_minutes).toBe(25);
    expect((await lastAudit("master.booking_settings")).detail.hold_minutes[1]).toBe(25);
  });

  it("派遣エリア：增改删；同名重复 → dup.area；别店的エリア id → not_found", async () => {
    const m = u["komaki.manager"];
    const id = await createArea(m, s.shopIds.komaki, {
      name: "テスト東エリア",
      name_zh: null,
      travel_buffer_minutes: 10,
      sort: 90,
    });
    expect(
      await code(createArea(m, s.shopIds.komaki, { name: "テスト東エリア", name_zh: null, travel_buffer_minutes: 0, sort: 0 })),
    ).toBe("dup.area");
    await updateArea(m, s.shopIds.komaki, id, {
      name: "テスト東エリア",
      name_zh: "测试东区",
      travel_buffer_minutes: 15,
      sort: 90,
    });
    const row = (await pool.query(`SELECT name_zh, travel_buffer_minutes FROM shop_dispatch_areas WHERE id = $1`, [id])).rows[0];
    expect(row).toEqual({ name_zh: "测试东区", travel_buffer_minutes: 15 });
    expect(await code(deleteArea(u["nagoya.manager"], s.shopIds.nagoya, id))).toBe("not_found");
    expect(await code(deleteArea(m, s.shopIds.komaki, id))).toBe("ok");
  });

  it("最寄り駅：挂上/摘下；本部之外不能建车站", async () => {
    const [st] = (
      await pool.query(
        `SELECT id FROM stations WHERE id NOT IN (SELECT station_id FROM shop_stations WHERE shop_id = $1) LIMIT 1`,
        [s.shopIds.gifu],
      )
    ).rows;
    if (st) {
      expect(await code(linkStation(u["gifu.manager"], s.shopIds.gifu, st.id, { walk_minutes: 5, sort: 0 }))).toBe("ok");
      expect(await code(linkStation(u["gifu.manager"], s.shopIds.gifu, st.id, { walk_minutes: 5, sort: 0 }))).toBe(
        "dup.shop_station",
      );
      expect(await code(linkStation(u["gifu.manager"], s.shopIds.gifu, st.id, { walk_minutes: 99, sort: 0 }))).toBe(
        "invalid.walk",
      );
      expect(await code(unlinkStation(u["gifu.manager"], s.shopIds.gifu, st.id))).toBe("ok");
    }
    const { createStation } = await import("@/server/admin/master-shops");
    const input = {
      slug: "test-eki",
      name: "テスト駅",
      name_zh: null,
      prefecture: "愛知県",
      prefecture_zh: null,
      city: "小牧市",
      city_zh: null,
      sort: 0,
    };
    expect(await code(createStation(u["komaki.manager"], input))).toBe("forbidden");
    expect(await code(createStation(u.hq, input))).toBe("ok");
  });

  it("法人主数据（原 HQ master 并入设置区）：只含法人名与车站总表，无店铺列表；店长不可见", async () => {
    const corp = await getCorporationMaster(u.hq);
    expect(corp).not.toBeNull();
    expect(corp).not.toHaveProperty("shops");
    expect(corp!.stations.length).toBeGreaterThan(0);
    expect(await getCorporationMaster(u["komaki.manager"])).toBeNull();
  });

  const newCast = (stage: string): CastProfile => ({
    legal_name: "架空 花子",
    stage_name: stage,
    age: 22,
    height_cm: 155,
    bust_cm: null,
    cup: "C",
    waist_cm: null,
    hip_cm: null,
    catch_copy: "テスト",
    catch_copy_zh: "测试",
    shop_comment: null,
    shop_comment_zh: null,
    appeal_comment: null,
    appeal_comment_zh: null,
    profile_public: false,
    status: "active",
    sort: 0,
    is_pickup: false,
    pickup_sort: 0,
  });

  it("女孩档案：店长/本部可登记；店员不可；源氏名全连锁唯一；审计不留实名", async () => {
    expect(await code(createCast(u["komaki.staff"], s.shopIds.komaki, newCast("テストA")))).toBe("forbidden");
    const id = await createCast(u["komaki.manager"], s.shopIds.komaki, newCast("テストA"));
    expect(await code(createCast(u["gifu.manager"], s.shopIds.gifu, newCast("テストA")))).toBe("dup.stage_name");
    expect(await code(createCast(u["komaki.manager"], s.shopIds.komaki, { ...newCast("テストB"), age: 17 }))).toBe("invalid.age");
    expect(await getCastMaster(u["komaki.staff"], s.shopIds.komaki, id)).toBeNull();
    expect(await getCastMaster(u["nagoya.manager"], s.shopIds.komaki, id)).not.toBeNull();
    expect(await getCastMaster(u["komaki.manager"], s.shopIds.nagoya, id)).toBeNull();
    expect((await listShopCasts(u["komaki.manager"], s.shopIds.komaki))!.some((c) => c.id === id)).toBe(true);
    expect(await listShopCasts(u["komaki.staff"], s.shopIds.komaki)).toBeNull();
    await updateCastProfile(u["komaki.manager"], id, { ...newCast("テストA"), legal_name: "架空 次郎", shop_comment: "明るい" });
    const a = await lastAudit("master.cast_update");
    expect(JSON.stringify(a.detail)).not.toContain("架空");
    expect(a.detail.legal_name).toEqual(["***", "***"]);
  });

  it("退店：有未完结预约的女孩不能设为退店", async () => {
    const [b] = (
      await pool.query(
        `SELECT cast_id FROM bookings WHERE status IN ('hold_awaiting_call','calling','confirmed','dispatched','in_service') LIMIT 1`,
      )
    ).rows;
    if (!b) return;
    const m = (await pool.query(`SELECT home_shop_id FROM casts WHERE id = $1`, [b.cast_id])).rows[0];
    const cm = (await getCastMaster(u.hq, m.home_shop_id, b.cast_id))!;
    expect(await code(updateCastProfile(u.hq, b.cast_id, { ...cm.profile, status: "retired" }))).toBe(
      "invalid.retire_has_bookings",
    );
  });

  it("合同：只追加、生效时刻不能是过去、至少一项；新版本可见", async () => {
    const id = await createCast(u["komaki.manager"], s.shopIds.komaki, newCast("テストD"));
    const m = u["komaki.manager"];
    const future = new Date(Date.now() + 3600_000);
    const rules = [
      { lineKind: "course" as const, rateBp: 5000, fixedYen: 0 },
      { lineKind: "nomination" as const, rateBp: 0, fixedYen: 1000 },
      { lineKind: "option" as const, rateBp: 0, fixedYen: 0 },
    ];
    expect(await code(addContract(m, id, { effectiveFrom: new Date(Date.now() - 86400_000), note: null, rules }))).toBe(
      "invalid.contract_past",
    );
    expect(await code(addContract(m, id, { effectiveFrom: future, note: null, rules: [rules[2]] }))).toBe(
      "invalid.contract_empty",
    );
    expect(await code(addContract(m, id, { effectiveFrom: future, note: null, rules: [{ ...rules[0], rateBp: 10001 }] }))).toBe(
      "invalid.rate",
    );
    expect(await code(addContract(u["komaki.staff"], id, { effectiveFrom: future, note: null, rules }))).toBe("forbidden");
    await addContract(m, id, { effectiveFrom: future, note: "テスト", rules });
    const cm = (await getCastMaster(m, s.shopIds.komaki, id))!;
    expect(cm.contracts).toHaveLength(1);
    expect(cm.contracts[0].current).toBe(false);
    expect(cm.contracts[0].rules).toEqual([
      { line_kind: "course", rate_bp: 5000, fixed_yen: 0 },
      { line_kind: "nomination", rate_bp: 0, fixed_yen: 1000 },
    ]);
    expect(await code(addContract(m, id, { effectiveFrom: future, note: null, rules }))).toBe("dup.contract_time");
  });

  it("女孩登录账号：开通后能登录；重设密码使旧会话失效", async () => {
    const id = await createCast(u["komaki.manager"], s.shopIds.komaki, newCast("テストE"));
    const userId = await createCastLogin(u["komaki.manager"], id, "cast.test-e", "kasou-pass-1234");
    expect(await authenticate("cast.test-e", "kasou-pass-1234")).toBe(userId);
    expect(await code(createCastLogin(u["komaki.manager"], id, "cast.test-e2", "kasou-pass-1234"))).toBe("dup.cast_login");
    const cu = (await loadUserById(userId))!;
    expect(cu.castId).toBe(id);
    expect(cu.roles).toEqual([{ role: "cast" }]);
    await pool.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('\\x01', $1, now() + interval '1 hour')`, [
      userId,
    ]);
    expect(await code(resetPassword(u["komaki.staff"], userId, "another-pass-99"))).toBe("forbidden");
    await resetPassword(u["komaki.manager"], userId, "another-pass-99");
    expect((await pool.query(`SELECT 1 FROM sessions WHERE user_id = $1`, [userId])).rowCount).toBe(0);
    expect(await authenticate("cast.test-e", "another-pass-99")).toBe(userId);
  });

  it("员工账号：店长只能建/授店员、管不了店长/本部；本部可授全部角色；不能动自己", async () => {
    const m = u["komaki.manager"];
    const siteShopId = s.shopIds.komaki;
    const base = { displayName: "テスト店員", password: "kasou-pass-1234" };
    expect(
      await code(createStaffUser(m, { ...base, loginId: "t.mgr", grants: [{ role: "manager" }] }, siteShopId)),
    ).toBe("forbidden");
    expect(
      await code(createStaffUser(m, { ...base, loginId: "t.hq", grants: [{ role: "hq" }] }, siteShopId)),
    ).toBe("forbidden");
    expect(
      await code(createStaffUser(m, { ...base, loginId: "T!", grants: [{ role: "staff" }] }, siteShopId)),
    ).toBe("invalid.login_id");
    expect(
      await code(
        createStaffUser(m, {
          ...base,
          loginId: "t.short",
          password: "short",
          grants: [{ role: "staff" }],
        }, siteShopId),
      ),
    ).toBe("invalid.password");
    const id = await createStaffUser(m, { ...base, loginId: "t.staff", grants: [{ role: "staff" }] }, siteShopId);
    // DB 列保留到 C 档：staff 的 shop_id 填本站（满足 CHECK），授权判定不读它
    const staffGrant = (await pool.query(`SELECT shop_id FROM user_roles WHERE user_id = $1 AND role = 'staff'`, [id])).rows[0];
    expect(staffGrant.shop_id).toBe(siteShopId);
    expect(
      await code(createStaffUser(m, { ...base, loginId: "t.staff", grants: [{ role: "staff" }] }, siteShopId)),
    ).toBe("dup.login");
    const rows = await listAdminUsers(m);
    expect(rows.find((r) => r.id === id)?.manageable).toBe(true);
    expect(rows.find((r) => r.id === m.id)?.manageable).toBe(false);
    // 原 HQ 本部/经理账号并入员工区一览；店长只能看、不能管
    expect(rows.find((r) => r.id === s.userIds.hq)?.manageable).toBe(false);
    expect(rows.find((r) => r.id === s.userIds.finance)?.manageable).toBe(false);
    expect(await code(setUserActive(m, m.id, false))).toBe("self_lock");
    expect(await code(setUserActive(m, s.userIds["komaki.manager"], false))).toBe("self_lock");
    // 本部授店长后，店长就管不了他了
    await grantRole(u.hq, id, { role: "manager" }, siteShopId);
    const mgrGrant = (await pool.query(`SELECT id, shop_id FROM user_roles WHERE user_id = $1 AND role = 'manager'`, [id])).rows[0];
    expect(mgrGrant.shop_id).toBe(siteShopId);
    expect(await code(setUserActive(m, id, false))).toBe("forbidden");
    expect(await code(revokeRole(m, id, mgrGrant.id))).toBe("forbidden");
    await revokeRole(u.hq, id, mgrGrant.id);
    await setUserActive(m, id, false);
    expect(await authenticate("t.staff", base.password)).toBeNull();
    // 本部可授 hq（DB shop_id 为空）；重复授予 staff → dup.role
    await grantRole(u.hq, id, { role: "hq" }, siteShopId);
    const hqGrant = (await pool.query(`SELECT id, shop_id FROM user_roles WHERE user_id = $1 AND role = 'hq'`, [id])).rows[0];
    expect(hqGrant.shop_id).toBeNull();
    await revokeRole(u.hq, id, hqGrant.id);
    expect(await code(grantRole(u.hq, id, { role: "staff" }, siteShopId))).toBe("dup.role");
    const audit = await lastAudit("master.user_create");
    expect(JSON.stringify(audit.detail)).not.toContain("kasou");
  });

  it("结果码都有文案", () => {
    for (const locale of ["ja"] as const) {
      const t = masterMessages[locale];
      for (const c of ["invalid.hours_cutoff", "dup.slug", "forbidden", "in_use", "self_lock", "invalid.contract_past"]) {
        expect(masterFlashText(t, undefined, c).err).not.toBe(t.err.unknown);
      }
      expect(masterFlashText(t, undefined, "invalid.zzz").err).toBe(t.err.unknown);
      expect(masterFlashText(t, "cast_created").ok).toBeTruthy();
      expect(masterFlashText(t, "nope").ok).toBeNull();
    }
  });
});
