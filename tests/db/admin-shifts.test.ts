import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import * as k from "@/server/booking/kernel";
import { createPriceQuote } from "@/server/pricing/repo";
import { approveShift, DISPATCH_ERRORS, DispatchError, listPendingApprovals, requestShift } from "@/server/dispatch/shifts";
import { getCastFreeRanges } from "@/server/dispatch/availability";
import { loadUserById } from "@/server/users";
import { closePool } from "@/server/db";
import type { SessionUser } from "@/server/authz";
import type { ShopScope } from "@/server/admin/ledger";
import { AdminError } from "@/server/admin/operations";
import {
  approveShiftAt,
  closeFollowupAt,
  decideCancelAt,
  editConfirmedShiftAt,
  shiftErrorCode,
  enterProxyShift,
  liftAbsenceAt,
  listAbsences,
  listFollowups,
  listShopShifts,
  registerAbsenceAt,
  rejectShiftAt,
  requestCancelAt,
  resubmitFrozenAt,
  withdrawShiftAt,
} from "@/server/admin/shifts";
import { adminErrorText, adminMessages } from "@/i18n/messages/admin";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 管理端出勤管理（docs/admin-console.md §出勤）：代理登録、店长确认、応援借用/派出的双店长确认、
 * 取消审批链与受影响订单待办、请假冻结与再申请、店铺范围隔离。规则本身在 0006，这里验管理端的权限与范围。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("管理端・出勤管理", () => {
  let s: SeedResult;
  let pool: Pool;
  let dayNo = 10;
  const nextDate = () => addDays(s.startDate, dayNo++);
  const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));
  const system: k.Actor = { id: null, role: "system", source: "system" };
  const users: Record<string, SessionUser> = {};
  const scopes: Record<string, ShopScope> = {};
  let course60: Record<string, string> = {};

  async function tx<T>(actor: k.Actor, fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await k.setActor(c, actor);
      const r = await fn(c);
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }

  const proxy = (
    shop: string,
    cast: string,
    date: string,
    from: string,
    to: string,
    extra: Partial<{ working: string; approveNow: boolean; reason: string }> = {},
  ) => ({
    castId: s.castIds[cast],
    workingShopId: s.shopIds[extra.working ?? shop],
    from: at(date, from),
    to: at(date, to),
    reason: extra.reason ?? "本人から電話で依頼",
    approveNow: extra.approveNow ?? false,
  });

  async function expectCode(p: Promise<unknown>, code: string) {
    const e = await p.then(
      () => null,
      (x: unknown) => x,
    );
    if (e instanceof AdminError) expect((e.detail as { code: string }).code).toBe(code);
    else if (e instanceof DispatchError) expect(e.code).toBe(code);
    else throw new Error(`expected ${code}, got ${String(e)}`);
  }

  const window = (date: string) => [at(date, "06:00"), at(addDays(date, 1), "06:00")] as const;

  beforeAll(async () => {
    s = await resetTestDatabase();
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 10, options: "-c TimeZone=Asia/Tokyo" });
    for (const login of ["komaki.staff", "komaki.manager", "nagoya.staff", "nagoya.manager", "gifu.manager", "hq"]) {
      users[login] = (await loadUserById(s.userIds[login]))!;
    }
    const shops = (await pool.query("SELECT id, slug, corporation_id, day_cutoff_hour FROM shops")).rows;
    for (const sh of shops) scopes[sh.slug] = { id: sh.id, corporationId: sh.corporation_id, dayCutoffHour: sh.day_cutoff_hour };
    const rows = (
      await pool.query(
        `SELECT DISTINCT ON (s.slug) s.slug, c.id FROM courses c JOIN shops s ON s.id = c.shop_id ORDER BY s.slug, c.minutes`,
      )
    ).rows as { slug: string; id: string }[];
    course60 = Object.fromEntries(rows.map((r) => [r.slug, r.id]));
    await pool.query("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
  });

  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("勤務店直接编辑応援班次：即时更新可用性、逐次审计、禁止所属店越权", async () => {
    const date = nextDate();
    const host = scopes.nagoya;
    const staff = users["nagoya.staff"];
    const castId = s.castIds.aoi;
    const initial = { from: at(date, "18:00"), to: at(date, "23:00") };
    const updated = { from: at(date, "19:00"), to: at(date, "24:00") };
    const availability = () => getCastFreeRanges(castId, host.id, ...window(date));
    expect(await availability()).toEqual([]);

    const shiftId = await editConfirmedShiftAt(staff, host, { kind: "create", castId, ...initial });
    const readShift = async () =>
      (await pool.query(
        `SELECT status, period::text, home_shop_id, is_ouen, entered_by, proxy_reason,
                host_approved_at, home_approved_at
           FROM shifts WHERE id = $1`,
        [shiftId],
      )).rows[0];
    const logs = async () =>
      (await pool.query(
        `SELECT action, detail, actor_user_id, shop_id
           FROM audit_logs WHERE target_type = 'shift' AND target_id = $1 ORDER BY id`,
        [shiftId],
      )).rows;
    const auditEntry = (action: string, before: string | null, after: string | null) => ({
      action: `shift.${action}`, detail: { period: [before, after] }, actor_user_id: staff.id, shop_id: host.id,
    });

    const created = await readShift();
    expect(created).toMatchObject({
      status: "confirmed", home_shop_id: scopes.komaki.id, is_ouen: true,
      entered_by: staff.id, proxy_reason: "店舗による調整", host_approved_at: null, home_approved_at: null,
    });
    expect(await availability()).toEqual([initial]);
    const createLog = auditEntry("create", null, created.period);
    expect(await logs()).toEqual([createLog]);

    await expectCode(editConfirmedShiftAt(users["komaki.staff"], host, { kind: "update", shiftId, ...updated }), "forbidden");
    await expectCode(
      editConfirmedShiftAt(users["komaki.staff"], scopes.komaki, { kind: "update", shiftId, ...updated }),
      "not_found",
    );
    await expectCode(editConfirmedShiftAt(users["komaki.staff"], scopes.komaki, { kind: "delete", shiftId }), "not_found");
    await expectCode(editConfirmedShiftAt(staff, host, { kind: "create", castId, ...updated }), "shift_overlap");
    expect(await logs()).toEqual([createLog]);

    await editConfirmedShiftAt(staff, host, { kind: "update", shiftId, ...updated });
    const changed = await readShift();
    expect(changed).toEqual({ ...created, period: changed.period });
    expect(await availability()).toEqual([updated]);
    const updateLog = auditEntry("update", created.period, changed.period);
    expect(await logs()).toEqual([createLog, updateLog]);

    const cancel = await requestCancelAt(staff, host, shiftId, "時間変更のため");
    await editConfirmedShiftAt(staff, host, { kind: "delete", shiftId });
    expect(await readShift()).toEqual({ ...changed, status: "cancelled" });
    expect(await availability()).toEqual([]);
    expect(await logs()).toEqual([createLog, updateLog, auditEntry("delete", changed.period, null)]);
    expect((await listPendingApprovals(pool, host.id)).some((a) => a.cancelRequestId === cancel.requestId)).toBe(false);
  });

  it("代理登録：理由必須；店员登记后申請中，店员不能确认，店长确认后生效；一览显示代理人与理由", async () => {
    const date = nextDate();
    await expectCode(
      enterProxyShift(users["komaki.staff"], scopes.komaki, proxy("komaki", "hinata", date, "18:00", "26:00", { reason: " " })),
      "invalid",
    );
    const r = await enterProxyShift(users["komaki.staff"], scopes.komaki, proxy("komaki", "hinata", date, "18:00", "26:00"));
    expect(r.status).toBe("requested");
    await expectCode(approveShiftAt(users["komaki.staff"], scopes.komaki, r.shiftId), "forbidden");
    expect(await approveShiftAt(users["komaki.manager"], scopes.komaki, r.shiftId)).toBe("confirmed");
    const list = (await listShopShifts(users["komaki.staff"], scopes.komaki, ...window(date)))!;
    const row = list.find((x) => x.id === r.shiftId)!;
    expect(row).toMatchObject({
      status: "confirmed",
      direction: "here",
      isOuen: false,
      enteredByCast: false,
      proxyReason: "本人から電話で依頼",
    });
    expect(row.enteredByName).toBeTruthy();
  });

  it("応援借用：受入店店长登记并本侧确认 → 所属店店长的承認待ちに出る → 所属店确认后生效；所属店一览只看到派出方向", async () => {
    const date = nextDate();
    // ななは名古屋所属 → 小牧で応援
    const r = await enterProxyShift(
      users["komaki.manager"],
      scopes.komaki,
      proxy("komaki", "nana", date, "18:00", "24:00", { approveNow: true }),
    );
    expect(r).toMatchObject({ isOuen: true, status: "requested" });
    const pending = await listPendingApprovals(pool, scopes.nagoya.id);
    expect(pending.find((p) => p.shiftId === r.shiftId)).toMatchObject({ action: "activate", side: "home" });
    // 第三店（岐阜）的店长碰不到
    await expectCode(approveShiftAt(users["gifu.manager"], scopes.gifu, r.shiftId), "not_found");
    expect(await approveShiftAt(users["nagoya.manager"], scopes.nagoya, r.shiftId)).toBe("confirmed");
    const nagoya = (await listShopShifts(users["nagoya.staff"], scopes.nagoya, ...window(date)))!;
    expect(nagoya.find((x) => x.id === r.shiftId)).toMatchObject({ direction: "out", shopId: s.shopIds.komaki });
  });

  it("応援派出：只有店长、且只能派本店所属的女孩；对方店确认前不生效", async () => {
    const date = nextDate();
    await expectCode(
      enterProxyShift(
        users["komaki.staff"],
        scopes.komaki,
        proxy("komaki", "mio", date, "18:00", "24:00", { working: "nagoya" }),
      ),
      "forbidden",
    );
    await expectCode(
      enterProxyShift(
        users["komaki.manager"],
        scopes.komaki,
        proxy("komaki", "nana", date, "18:00", "24:00", { working: "gifu" }),
      ),
      "forbidden",
    );
    const r = await enterProxyShift(
      users["komaki.manager"],
      scopes.komaki,
      proxy("komaki", "mio", date, "18:00", "24:00", { working: "nagoya", approveNow: true }),
    );
    expect(r.status).toBe("requested");
    const nagoya = (await listShopShifts(users["nagoya.staff"], scopes.nagoya, ...window(date)))!;
    expect(nagoya.find((x) => x.id === r.shiftId)).toMatchObject({ direction: "here", homeApproved: true, hostApproved: false });
    await rejectShiftAt(users["nagoya.manager"], scopes.nagoya, r.shiftId, "当日は枠が埋まっている");
    const after = (await listShopShifts(users["komaki.manager"], scopes.komaki, ...window(date)))!;
    expect(after.find((x) => x.id === r.shiftId)).toMatchObject({ status: "rejected", rejectedNote: "当日は枠が埋まっている" });
  });

  it("范围隔离：别店账号看不到/动不了本店班次；本部只读", async () => {
    const date = nextDate();
    const r = await enterProxyShift(users["komaki.staff"], scopes.komaki, proxy("komaki", "sakura", date, "18:00", "24:00"));
    expect(await listShopShifts(users["nagoya.staff"], scopes.komaki, ...window(date))).toBeNull();
    await expectCode(withdrawShiftAt(users["nagoya.staff"], scopes.nagoya, r.shiftId), "not_found");
    await expectCode(withdrawShiftAt(users["nagoya.staff"], scopes.komaki, r.shiftId), "forbidden");
    expect(await listShopShifts(users.hq, scopes.komaki, ...window(date))).not.toBeNull();
    await expectCode(withdrawShiftAt(users.hq, scopes.komaki, r.shiftId), "forbidden");
    await withdrawShiftAt(users["komaki.staff"], scopes.komaki, r.shiftId);
    const list = (await listShopShifts(users["komaki.staff"], scopes.komaki, ...window(date)))!;
    expect(list.find((x) => x.id === r.shiftId)?.status).toBe("cancelled");
  });

  it("取消已生效班次：店员申请 → 店长批准 → 已有订单进入「お客様への連絡待ち」；处理须写内容", async () => {
    const date = nextDate();
    const r = await enterProxyShift(
      users["komaki.manager"],
      scopes.komaki,
      proxy("komaki", "hinata", date, "18:00", "26:00", { approveNow: true }),
    );
    expect(r.status).toBe("confirmed");
    const hold = await tx({ id: null, role: "guest", source: "web" }, async (c) => {
      const startsAt = at(date, "20:00");
      const q = await createPriceQuote(c, s.shopIds.komaki, {
        startAt: startsAt,
        courseId: course60.komaki,
        nomination: "main",
        castId: s.castIds.hinata,
      });
      return k.createHold(c, {
        shopId: s.shopIds.komaki,
        castId: s.castIds.hinata,
        startsAt,
        endsAt: new Date(startsAt.getTime() + q.courseMinutes * 60_000),
        channel: "web",
        phone: "09000001111",
        priceQuoteId: q.id,
      });
    });
    await expectCode(requestCancelAt(users["komaki.staff"], scopes.komaki, r.shiftId, ""), "invalid");
    const req = await requestCancelAt(users["komaki.staff"], scopes.komaki, r.shiftId, "体調不良");
    expect(req.status).toBe("pending");
    const list = (await listShopShifts(users["komaki.staff"], scopes.komaki, ...window(date)))!;
    expect(list.find((x) => x.id === r.shiftId)?.pendingCancel).toMatchObject({ reason: "体調不良" });
    expect(await decideCancelAt(users["komaki.manager"], scopes.komaki, req.requestId, true, null)).toBe("approved");

    const tasks = (await listFollowups(users["komaki.staff"], scopes.komaki))!;
    const task = tasks.find((t) => t.bookingId === hold.bookingId)!;
    expect(task).toMatchObject({ reason: "shift_cancelled", stageName: "ひなた" });
    expect(await listFollowups(users["nagoya.staff"], scopes.komaki)).toBeNull();
    await expectCode(closeFollowupAt(users["nagoya.staff"], scopes.nagoya, task.id, "x"), "not_found");
    await expectCode(closeFollowupAt(users["komaki.staff"], scopes.komaki, task.id, " "), "invalid");
    await closeFollowupAt(users["komaki.staff"], scopes.komaki, task.id, "お客様に連絡し翌日に変更");
    expect((await listFollowups(users["komaki.staff"], scopes.komaki))!.some((t) => t.id === task.id)).toBe(false);
  });

  it("休み：只有所属店能登记；未确认班次冻结，解除后可再申请", async () => {
    const date = nextDate();
    const r = await enterProxyShift(users["komaki.staff"], scopes.komaki, proxy("komaki", "mio", date, "18:00", "24:00"));
    const absence = {
      castId: s.castIds.mio,
      kind: "leave" as const,
      from: at(date, "06:00"),
      to: at(addDays(date, 1), "06:00"),
      reason: "私用",
    };
    await expectCode(registerAbsenceAt(users["nagoya.manager"], scopes.nagoya, absence), "forbidden");
    const abs = await registerAbsenceAt(users["komaki.staff"], scopes.komaki, absence);
    const list = (await listShopShifts(users["komaki.staff"], scopes.komaki, ...window(date)))!;
    expect(list.find((x) => x.id === r.shiftId)?.status).toBe("frozen");
    const absences = (await listAbsences(users["komaki.staff"], scopes.komaki, ...window(date)))!;
    const row = absences.find((a) => a.castId === s.castIds.mio)!;
    expect(row).toMatchObject({ kind: "leave", reason: "私用" });
    expect(abs).toBeTruthy();
    await expectCode(resubmitFrozenAt(users["komaki.staff"], scopes.komaki, r.shiftId), "cast_absent");
    await expectCode(liftAbsenceAt(users["nagoya.manager"], scopes.nagoya, row.id), "forbidden");
    await liftAbsenceAt(users["komaki.staff"], scopes.komaki, row.id);
    await resubmitFrozenAt(users["komaki.staff"], scopes.komaki, r.shiftId);
    const again = (await listShopShifts(users["komaki.staff"], scopes.komaki, ...window(date)))!;
    expect(again.find((x) => x.id === r.shiftId)?.status).toBe("requested");
  });

  it("同一女孩跨店移动缓冲：管理端登记时由数据库拒绝，并给出日语提示", async () => {
    const date = nextDate();
    await tx(system, async (c) => {
      const x = await requestShift(c, {
        castId: s.castIds.aoi,
        shopId: s.shopIds.komaki,
        startsAt: at(date, "12:00"),
        endsAt: at(date, "17:00"),
        enteredBy: s.userIds["cast.aoi"],
      });
      await approveShift(c, x.shiftId, s.userIds["komaki.manager"]);
    });
    const e = await enterProxyShift(users["nagoya.manager"], scopes.nagoya, proxy("nagoya", "aoi", date, "17:30", "22:00")).then(
      () => null,
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(DispatchError);
    expect(shiftErrorCode(e)).toBe("dispatch.travel_buffer_violated");
  });

  it("错误码：每个出勤错误码在中日两种语言都有文案", () => {
    for (const code of Object.values(DISPATCH_ERRORS)) {
      for (const locale of ["ja", "zh"] as const) {
        const t = adminMessages[locale];
        expect(adminErrorText(t, shiftErrorCode(new DispatchError(code, "X", "")))).not.toBe(t.err.unknown);
      }
    }
    expect(shiftErrorCode(new AdminError({ code: "forbidden" }))).toBe("forbidden");
    expect(() => shiftErrorCode(new Error("boom"))).toThrow("boom");
  });
});
