import { test, expect } from "@playwright/test";
import type { PoolClient } from "pg";
import * as kernel from "@/server/booking/kernel";
import { decideShiftCancel, requestShiftCancel } from "@/server/dispatch/shifts";
import { at } from "./fixtures";
import {
  bookingUrl,
  closeDb,
  db,
  enterSite,
  expectStatus,
  guestReserveToConfirm,
  guestSubmit,
  loginAs,
  phoneOrder,
  approveOnShifts,
  proxyShift,
  shiftAt,
  shiftsUrl,
  shopSlug,
  stageName,
  sql,
  state,
} from "./helpers";

/**
 * 计划书 v1.2 §15.6 跨店派遣（応援）验收 ①〜⑤。
 * 场景：あおい 所属小牧；场景日 小牧 14:00–18:00、名古屋（応援）20:00–24:00（e2e/fixtures.ts）。
 */

test.afterAll(closeDb);

async function asSystem<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await db().connect();
  try {
    await c.query("BEGIN");
    await kernel.setActor(c, { id: null, role: "system", source: "system" });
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

test.describe("§15.6 応援验收", () => {
  test("① 同日 A 店 14–18、B 店 20–24 两段可建；中间移动缓冲内不可申请、不可约", async ({ browser }) => {
    const s = state();
    const cast = await loginAs(browser, "cast.aoi");
    await cast.goto(`/cast/schedule?from=${s.day}`);
    const main = cast.locator("main");
    await expect(main).toContainText("14:00〜18:00");
    await expect(main).toContainText("20:00〜24:00");
    await expect(main).toContainText("テスト名古屋店");

    // 缓冲内（小牧 18:00 结束后 60 分钟内）申请名古屋班次 → 被拒
    await cast.locator("select[name=shopId]").selectOption(s.shopIds.nagoya);
    await cast.locator("select[name=businessDate]").selectOption(s.day);
    await cast.locator("select[name=start]").selectOption("18:30");
    await cast.locator("select[name=end]").selectOption("19:30");
    await cast.getByRole("button", { name: "申請する" }).click();
    await expect(cast.getByRole("alert")).toBeVisible();

    // 缓冲内的时段在名古屋不可约
    const staff = await loginAs(browser, "nagoya.staff");
    const r = await phoneOrder(staff, "nagoya", "aoi", "19:00", 60);
    expect(r.ok).toBe(false);
  });

  test("② 她在 A 店被约走的时段，B 店不可约", async ({ browser }) => {
    const komaki = await loginAs(browser, "komaki.staff");
    const a = await phoneOrder(komaki, "komaki", "aoi", "17:00", 60, { customerName: "小牧の応援検証客" });
    expect(a.ok, a.message).toBe(true);
    const nagoya = await loginAs(browser, "nagoya.staff");
    const b = await phoneOrder(nagoya, "nagoya", "aoi", "17:00", 60);
    expect(b.ok).toBe(false);
    // 全连锁一本账：库里该时段只有小牧那一单
    const [{ n }] = await sql<{ n: number }>(
      `SELECT count(*)::int AS n FROM bookings WHERE cast_id = $1 AND tstzrange(starts_at, ends_at) && tstzrange($2, $3)
         AND status NOT IN ('expired_no_contact','expired_store_unhandled','invalid_number','cancelled_by_customer','cancelled_by_store','rejected')`,
      [state().castIds.aoi, at(state().day, "17:00"), at(state().day, "18:00")],
    );
    expect(n).toBe(1);
  });

  test("②' 客人端：她在 A 店被网上约走后，个人页 A 店该格变「-」、同格不能再约；B 店分段照常显示", async ({ page, browser }) => {
    // 种子第 6 天：あおい 小牧 12–17 ／ 名古屋（応援）19–25
    const s = state();
    const [komakiSlug, nagoyaSlug] = await Promise.all([shopSlug("komaki"), shopSlug("nagoya")]);
    const cell = (shop: string, label: string) => page.locator(`[data-segment-shop="${shop}"] li`, { hasText: label }).first();
    await page.goto(`/girl/${s.castIds.aoi}?d=${s.ouenDay}`);
    await enterSite(page);
    await expect(page.locator(`[data-segment-shop="${nagoyaSlug}"]`).first()).toBeVisible();
    await expect(cell(komakiSlug, "13:00")).toHaveAttribute("data-mark", "open");

    await guestReserveToConfirm(page, "komaki", "aoi", "13:00", { date: s.ouenDay, phone: "09012120003", name: "応援網頁客" });
    const r = await guestSubmit(page);
    expect(r.ok, r.message).toBe(true);

    await page.goto(`/girl/${s.castIds.aoi}?d=${s.ouenDay}`);
    await expect(cell(komakiSlug, "13:00")).not.toHaveAttribute("data-mark", "open");
    await expect(page.locator(`[data-segment-shop="${nagoyaSlug}"]`).first()).toBeVisible();
    // 直接用同一格的预约 URL 进来也不行（店员电话单同样被拒）
    const again = await browser.newPage();
    await again.goto(`/reserve?shop=${komakiSlug}&cast=${s.castIds.aoi}&start=${encodeURIComponent(at(s.ouenDay, "13:00").toISOString())}`);
    await enterSite(again);
    await expect(again.getByRole("button", { name: "次へ" })).toHaveCount(0);
    await again.close();
  });

  test("③ 応援单：营收进勤務店日报、バック进本人明细、所属店报表可查応援人次", async ({ browser }) => {
    const s = state();
    const nagoya = await loginAs(browser, "nagoya.staff");
    const o = await phoneOrder(nagoya, "nagoya", "aoi", "21:00", 60, { customerName: "応援売上の客" });
    expect(o.ok, o.message).toBe(true);
    await nagoya.goto(bookingUrl("nagoya", o.bookingId!));
    await expect(nagoya.locator("main")).toContainText("応援");
    await nagoya.getByRole("button", { name: "派遣する" }).click();
    await expectStatus(nagoya, "派遣中");
    await nagoya.getByRole("button", { name: "対応開始" }).click();
    await expectStatus(nagoya, "対応中");
    // 画面上「対応完了」不允许未来时刻（场景日在一周后），这里用画面调用的同一内核函数记完了，实际结束 22:00
    await asSystem((c) => kernel.complete(c, o.bookingId!, at(s.day, "22:00")));
    await nagoya.reload();
    await expectStatus(nagoya, "対応完了");

    // 勤務店（名古屋）日报：该单计入、标応援
    const manager = await loginAs(browser, "nagoya.manager");
    await manager.goto(`/admin/shops/${s.shopIds.nagoya}/reports/daily?date=${s.day}`);
    await expect(manager.locator("main")).toContainText("あおい");
    await expect(manager.locator("main")).toContainText("応援");

    // 所属店（小牧）报表：能单独查到派出応援人次
    const home = await loginAs(browser, "komaki.manager");
    await home.goto(`/admin/shops/${s.shopIds.komaki}/reports/daily?date=${s.day}`);
    const ouenOut = home.locator("section, div", { has: home.getByText("当店所属キャストの他店応援") }).last();
    await expect(ouenOut).toContainText("テスト名古屋店");

    // 女孩本人报酬明细：出现名古屋的这一单
    const cast = await loginAs(browser, "cast.aoi");
    await cast.goto(`/cast/earnings?month=${s.day.slice(0, 7)}`);
    await expect(cast.locator("main")).toContainText("テスト名古屋店");

    // 营收记勤務店、バック按本人合同（完了时计提）
    const acc = await sql<{ working_shop_id: string; home_shop_id: string; is_ouen: boolean; back_yen: number | null }>(
      "SELECT working_shop_id, home_shop_id, is_ouen, back_yen FROM booking_settlements WHERE booking_id = $1 AND entry_kind = 'accrual'",
      [o.bookingId],
    );
    expect(acc).toHaveLength(1);
    expect(acc[0]).toMatchObject({ working_shop_id: s.shopIds.nagoya, home_shop_id: s.shopIds.komaki, is_ouen: true });
    expect(acc[0].back_yen).not.toBeNull();
  });

  test("④ 受入店账号看不到她在其他店的订单与报酬", async ({ browser }) => {
    const s = state();
    const komaki = await loginAs(browser, "komaki.staff");
    const a = await phoneOrder(komaki, "komaki", "aoi", "14:00", 60, { customerName: "小牧だけの客" });
    expect(a.ok, a.message).toBe(true);

    const nagoya = await loginAs(browser, "nagoya.manager");
    await nagoya.goto(bookingUrl("komaki", a.bookingId!));
    await expect(nagoya.locator("body")).toContainText("404");
    await nagoya.goto(`/admin/shops/${s.shopIds.nagoya}/bookings/${a.bookingId}`);
    await expect(nagoya.locator("body")).toContainText("404");
    await nagoya.goto(`/admin/shops/${s.shopIds.nagoya}/ledger`);
    await expect(nagoya.locator("main")).toContainText("予約台帳");
    await expect(nagoya.locator("main")).not.toContainText("小牧だけの客");
    // 女孩报酬画面只对本人开放
    await nagoya.goto("/cast/earnings");
    await expect(nagoya.locator("body")).toContainText("404");
  });

  test("⑤ 応援班次取消后，受影响订单全部生成店员待办", async ({ browser }) => {
    const s = state();
    const date = s.ouenDay; // 种子：あおい 小牧 12–17 / 名古屋 19–25
    const staff = await loginAs(browser, "nagoya.staff");
    const x = await phoneOrder(staff, "nagoya", "aoi", "20:00", 60, { date, customerName: "影響を受ける客A" });
    const y = await phoneOrder(staff, "nagoya", "aoi", "23:00", 60, { date, customerName: "影響を受ける客B" });
    expect(x.ok && y.ok, `${x.message} / ${y.message}`).toBe(true);

    const [shift] = await sql<{ id: string }>(
      "SELECT id FROM shifts WHERE cast_id = $1 AND shop_id = $2 AND status = 'confirmed' AND period @> $3::timestamptz",
      [s.castIds.aoi, s.shopIds.nagoya, at(date, "20:00")],
    );
    expect(shift).toBeTruthy();
    // 〔待测〕管理端班表/応援审批画面未实现：取消申请与双店长批准经同一服务端函数执行
    await asSystem(async (c) => {
      const req = await requestShiftCancel(c, shift.id, s.userIds["cast.aoi"], "E2E：体調不良");
      await decideShiftCancel(c, req.requestId, s.userIds["nagoya.manager"], true);
      await decideShiftCancel(c, req.requestId, s.userIds["komaki.manager"], true);
    });

    const tasks = await sql<{ booking_id: string }>(
      "SELECT booking_id FROM booking_followup_tasks WHERE booking_id = ANY($1) AND closed_at IS NULL",
      [[x.bookingId, y.bookingId]],
    );
    expect(new Set(tasks.map((t) => t.booking_id))).toEqual(new Set([x.bookingId, y.bookingId]));

    // 名古屋看板：「お客様への連絡待ち」计数含这两单
    await staff.goto(`/admin/shops/${s.shopIds.nagoya}`);
    await expect(staff.locator("main")).toContainText("お客様への連絡待ち");
  });

  test("⑤' 画面：応援借用（两店店长批准）→ 有预约时申请取消 → 两店店长批准 → 受入店「お客様への連絡待ち」→ 店员联系后对应済み", async ({ browser }) => {
    const s = state();
    const rin = await stageName("rin"); // 岐阜所属
    const nagoyaMgr = await loginAs(browser, "nagoya.manager");
    const gifuMgr = await loginAs(browser, "gifu.manager");

    // 名古屋店长借岐阜的 rin：名古屋侧同时批准，岐阜店长再批
    expect((await proxyShift(nagoyaMgr, "nagoya", { cast: "rin", from: "13:00", to: "17:00", reason: "応援要請（E2E⑤'）" })).get("ok")).toBe(
      "ouen_requested",
    );
    expect((await approveOnShifts(gifuMgr, "gifu", rin, "所属店として")).get("ok")).toBe("shift_approved");
    expect((await shiftAt("nagoya", "rin", s.day, "13:00")).status).toBe("confirmed");

    // 名古屋店员接到 rin 14:00 的电话单
    const staff = await loginAs(browser, "nagoya.staff");
    const b = await phoneOrder(staff, "nagoya", "rin", "14:00", 60, { customerName: "応援取消の客" });
    expect(b.ok, b.message).toBe(true);

    // 店员在出勤一览申请取消 → 待两店店长
    await staff.goto(shiftsUrl("nagoya"));
    const row = staff.locator("tr", { hasText: rin }).filter({ hasText: "13:00〜17:00" });
    await row.locator("input[name=reason]").fill("本人体調不良（E2E）");
    await row.getByRole("button", { name: "取消申請" }).click();
    await staff.waitForURL(/[?&](ok|err)=/);
    expect(new URL(staff.url()).searchParams.get("ok")).toBe("cancel_requested");
    expect((await shiftAt("nagoya", "rin", s.day, "13:00")).status).toBe("confirmed");

    expect((await approveOnShifts(nagoyaMgr, "nagoya", rin)).get("ok")).toBe("shift_approved_partial");
    expect((await shiftAt("nagoya", "rin", s.day, "13:00")).status).toBe("confirmed");
    expect((await approveOnShifts(gifuMgr, "gifu", rin)).get("ok")).toBe("shift_cancelled");
    expect((await shiftAt("nagoya", "rin", s.day, "13:00")).status).toBe("cancelled");

    // 受入店（名古屋）出现连络待办；所属店（岐阜）看不到这单
    const [{ booking_no }] = await sql<{ booking_no: string }>("SELECT booking_no FROM bookings WHERE id = $1", [b.bookingId]);
    await staff.goto(shiftsUrl("nagoya"));
    const task = staff.locator("#followups li", { hasText: `No.${booking_no}` });
    await expect(task).toContainText("応援出勤取消");
    await gifuMgr.goto(shiftsUrl("gifu"));
    await expect(gifuMgr.locator("#followups")).not.toContainText(`No.${booking_no}`);

    await task.locator("input[name=note]").fill("お客様に連絡し、別の女の子へ変更（E2E）");
    await task.getByRole("button", { name: "対応済みにする" }).click();
    await staff.waitForURL(/[?&](ok|err)=/);
    expect(new URL(staff.url()).searchParams.get("ok")).toBe("followup_closed");
    const [t] = await sql<{ closed_at: Date | null; reason: string }>(
      "SELECT closed_at, reason FROM booking_followup_tasks WHERE booking_id = $1",
      [b.bookingId],
    );
    expect(t.reason).toBe("ouen_shift_cancelled");
    expect(t.closed_at).not.toBeNull();
  });
});
