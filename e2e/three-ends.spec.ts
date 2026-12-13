import { test, expect } from "@playwright/test";
import {
  bookingByRef,
  bookingUrl,
  closeDb,
  enterSite,
  guestReserveToConfirm,
  guestSubmit,
  loginAs,
  phoneOrder,
  shopSlug,
  sql,
  state,
  webHold,
} from "./helpers";

/** 三端流程冒烟：客人端 / 管理端 / 女孩端 各自走通已实现的主路径。未实现的画面标「待测」。 */

test.afterAll(closeDb);

test.describe("客人端", () => {
  test("年龄确认拦截 → ENTER 后可浏览；正文在 HTML 里（不对爬虫特供）", async ({ page, request }) => {
    await page.goto("/");
    const gate = page.getByRole("dialog", { name: "年齢確認" });
    await expect(gate).toBeVisible();
    await expect(gate).toContainText("18歳未満");
    await enterSite(page);
    await expect(page.getByRole("heading", { name: "店舗一覧" })).toBeVisible();

    // 未带 cookie 的原始 HTML 同样含店名正文与 18 禁标示
    const html = await (await request.get("/")).text();
    for (const name of ["テスト小牧店", "テスト岐阜店", "テスト名古屋店", "18歳未満"]) expect(html).toContain(name);
  });

  test("首页三店 → 店铺页（出勤・料金・店舗情報）→ 女孩页（按店分段出勤）", async ({ page }) => {
    await page.goto("/");
    await enterSite(page);
    for (const name of ["テスト小牧店", "テスト岐阜店", "テスト名古屋店"]) {
      await expect(page.getByRole("link", { name })).toBeVisible();
    }
    await page.getByRole("link", { name: "テスト名古屋店" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("テスト名古屋店");
    for (const h of [/出勤/, /料金/, /店舗情報/]) await expect(page.getByRole("heading", { name: h }).first()).toBeVisible();
    await expect(page.locator("main")).toContainText("住所");

    // 跨店女孩：个人页全连锁一个，出勤按店铺分段
    await page.goto(`/girl/${state().castIds.aoi}`);
    const schedule = page.locator("section", { has: page.getByRole("heading", { name: /出勤予定/ }) });
    await expect(schedule).toContainText("テスト小牧店");
    await expect(schedule).toContainText("テスト名古屋店");
  });

  test("业态开关：岐阜店切到無店舗型 → 不显示住所、改显示派遣エリア；切回恢复", async ({ page }) => {
    const gifu = state().shopIds.gifu;
    try {
      await sql("UPDATE shops SET business_type = 'dispatch' WHERE id = $1", [gifu]);
      await page.goto("/shop/gifu");
      await enterSite(page);
      const info = page.locator("section", { has: page.getByRole("heading", { name: "店舗情報" }) });
      await expect(info).toContainText("派遣エリア");
      await expect(info).not.toContainText("住所");
      await expect(page.locator("body")).not.toContainText("架空の住所");
    } finally {
      await sql("UPDATE shops SET business_type = 'store' WHERE id = $1", [gifu]);
    }
    await page.reload();
    await expect(page.locator("section", { has: page.getByRole("heading", { name: "店舗情報" }) })).toContainText("住所");
  });

  test("5 步网页预约 → 受理页（予約番号・確認期限・お店の電話）→ 另一台设备凭予約番号＋电话下 4 位查询并取消", async ({ page, browser }) => {
    const phone = "09012120004";
    const g = await guestReserveToConfirm(page, "nagoya", "mei", "22:00", { phone, name: "照会取消の客" });
    expect(g.confirmTotal).toBe(g.topTotal);
    const r = await guestSubmit(page);
    expect(r.ok, r.message).toBe(true);
    expect(r.bookingRef).toMatch(/^\d+-\d{4}$/);
    const done = page.locator("[data-booking-done]");
    for (const t of ["確認期限", "お店の電話", "ご予約の確認・キャンセルはこちら"]) await expect(done).toContainText(t);
    // 客人端不回显完整电话以外的他人信息；受理页也不带个人信息进 URL
    expect(page.url()).not.toContain(phone);

    // 换一台设备（无本机令牌）：予約番号＋电话下 4 位
    const other = await browser.newPage();
    await other.goto("/reservation");
    await enterSite(other);
    await other.locator("input[name=ref]").fill(r.bookingRef!);
    await other.locator("input[name=last4]").fill(phone.slice(-4));
    await other.getByRole("button", { name: "照会する" }).click();
    const cancel = other.getByRole("button", { name: "このご予約をキャンセルする" });
    await expect(cancel).toBeVisible();
    await expect(other.locator("main")).toContainText("テスト名古屋店");
    await cancel.click();
    await expect(other.getByRole("status")).toContainText("キャンセルしました。");
    expect((await bookingByRef(r.bookingRef!)).status).toBe("cancelled_by_customer");

    // 电话下 4 位不对 → 查不到
    await other.goto("/reservation");
    await other.locator("input[name=ref]").fill(r.bookingRef!);
    await other.locator("input[name=last4]").fill("0000");
    await other.getByRole("button", { name: "照会する" }).click();
    await expect(other.getByRole("alert")).toBeVisible();
    await other.close();
  });

  test("女の子一覧的状态徽章、店铺 30 分时间表（◎○△TEL-）与图例", async ({ page }) => {
    const slug = await shopSlug("komaki");
    await page.goto(`/shop/${slug}/girls`);
    await enterSite(page);
    await expect(page.locator("main")).toContainText(/次回 \d{1,2}:\d{2}〜|ご案内中|受付終了|次回出勤|出勤予定なし|お電話でお問い合わせ/);
    await page.goto(`/shop/${slug}/schedule?d=${state().ouenDay}`);
    const grid = page.locator("[data-timetable=shop]").first();
    await expect(grid.locator("li[data-mark]").first()).toBeVisible();
    await expect(page.locator("main")).toContainText("◎ 4名以上");
    // 种子第 6 天小牧有多人出勤：应有可约格，点进去是「可约的女孩」列表
    await grid.locator("li[data-mark=some] a, li[data-mark=many] a, li[data-mark=few] a").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("ご予約可能な女の子");
  });

  test("中文切换：/zh 下界面为简体中文，hreflang 双向", async ({ page, request }) => {
    await page.goto("/zh");
    const gate = page.getByRole("dialog");
    await gate.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
    if (await gate.isVisible()) await gate.getByRole("button").first().click();
    await expect(page.getByRole("heading", { name: "店铺列表" })).toBeVisible();
    const html = await (await request.get("/")).text();
    expect(html).toMatch(/hreflang="zh-Hans"/i);
  });
});

test.describe("管理端", () => {
  test("未登录访问管理端 → 去登录页", async ({ page }) => {
    await page.goto("/admin");
    await page.waitForURL(/\/login/);
    await expect(page.getByRole("heading", { name: /ログイン/ })).toBeVisible();
  });

  test("网页仮予約进入台账「電話確認待ち」；号码默认遮盖，查看完整号码留痕", async ({ browser }) => {
    const h = await webHold("komaki", "sakura", "17:00", 60, { phone: "09033334444" });
    const staff = await loginAs(browser, "komaki.staff");
    await staff.goto(`/admin/shops/${state().shopIds.komaki}/ledger`);
    const waiting = staff.locator("section", { has: staff.getByRole("heading", { name: /電話確認待ち/ }) });
    await expect(waiting).toContainText("さくら");
    await expect(waiting).toContainText("090-****-4444");
    await expect(staff.locator("main")).not.toContainText("09033334444");

    await staff.goto(bookingUrl("komaki", h.bookingId));
    await staff.getByRole("button", { name: /番号を表示/ }).click();
    await expect(staff.locator("main")).toContainText(/090-?3333-?4444/);
    const logs = await sql("SELECT 1 FROM audit_logs WHERE action = 'booking.phone_reveal' AND target_id = $1", [h.bookingId]);
    expect(logs.length).toBeGreaterThan(0);
  });

  test("电话入单 → 派单看板可见；日报可打开", async ({ browser }) => {
    const staff = await loginAs(browser, "gifu.staff");
    const o = await phoneOrder(staff, "gifu", "yui", "18:00", 70, { customerName: "三端テスト客" });
    expect(o.ok, o.message).toBe(true);
    await staff.goto(`/admin/shops/${state().shopIds.gifu}/dispatch`);
    await expect(staff.locator("main")).toBeVisible();
    await staff.goto(`/admin/shops/${state().shopIds.gifu}/reports/daily`);
    await expect(staff.getByRole("heading", { name: /日報/ })).toBeVisible();
  });

  test("出勤管理・掲載審査・料金画面可打开（店长），他店一律 404，掲載審査店员进不去", async ({ browser }) => {
    const s = state().shopIds;
    const mgr = await loginAs(browser, "komaki.manager");
    for (const sub of ["shifts", "review", "prices"]) {
      const res = await mgr.goto(`/admin/shops/${s.komaki}/${sub}`);
      expect(res?.status(), sub).toBe(200);
      await expect(mgr.getByRole("heading", { level: 1 })).toBeVisible();
      // 鉴权在 Suspense 内，流式渲染下 HTTP 状态为 200，正文是 404 页（与台账/单据页同一做法）
      await mgr.goto(`/admin/shops/${s.nagoya}/${sub}`);
      await expect(mgr.locator("body"), `他店 ${sub}`).toContainText("404");
      await expect(mgr.locator("body"), `他店 ${sub}`).not.toContainText("テスト名古屋店");
    }
    const staff = await loginAs(browser, "komaki.staff");
    await staff.goto(`/admin/shops/${s.komaki}/review`);
    await expect(staff.locator("body")).toContainText("404");
  });

  test.fixme("〔待测〕班表画面全流程：出勤双控（女孩申请→店员确认）・代打・応援双店长审批（画面已上 main，流程用例待补）", async () => {});
  test.fixme("〔待测〕资料/照片审核后发布全流程（画面已上 main，需上传虚构测试图，用例待补）", async () => {});
  test.fixme("〔待测〕价格维护全流程：草稿→预览→发布→客人端/女孩页同步（画面已上 main，用例待补）", async () => {});
});

test.describe("女孩端", () => {
  test("女孩登录 → 今日任务／出勤表／报酬明细可打开；进不了管理端", async ({ browser }) => {
    const cast = await loginAs(browser, "cast.hinata");
    expect(new URL(cast.url()).pathname).toBe("/cast");
    await cast.goto("/cast/schedule");
    await expect(cast.getByRole("heading", { name: "わたしの出勤表" })).toBeVisible();
    await cast.goto("/cast/earnings");
    await expect(cast.locator("main")).toBeVisible();
    await cast.goto("/admin");
    await expect(cast.locator("body")).toContainText("404");
  });

  test("女孩端不显示客人完整电话", async ({ browser }) => {
    const staff = await loginAs(browser, "nagoya.staff");
    const o = await phoneOrder(staff, "nagoya", "nana", "18:30", 60, { phone: "09055556666", customerName: "女孩端テスト客" });
    expect(o.ok, o.message).toBe(true);
    const cast = await loginAs(browser, "cast.nana");
    for (const path of ["/cast", `/cast/schedule?from=${state().day}`]) {
      await cast.goto(path);
      await expect(cast.locator("body")).not.toContainText("09055556666");
      await expect(cast.locator("body")).not.toContainText("5555-6666");
    }
  });
});
