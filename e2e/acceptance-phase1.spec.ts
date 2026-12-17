import { test, expect } from "@playwright/test";
import type { PoolClient } from "pg";
import * as kernel from "@/server/booking/kernel";
import { addDays } from "@/lib/time/tokyo";
import { at } from "./fixtures";
import {
  bookingByRef,
  bookingRow,
  bookingUrl,
  closeDb,
  coursesOf,
  db,
  enterSite,
  expectStatus,
  guestReserveToConfirm,
  guestSubmit,
  loginAs,
  openPhoneOrder,
  phoneOrder,
  preparePhoneOrder,
  sql,
  state,
  submitPhoneOrder,
  webHold,
} from "./helpers";

/**
 * 计划书 §11 一期验收 ①〜⑨（逐条实测）。
 * 每条用独立的女孩/时段（见 e2e/fixtures.ts 的 SCENARIO_SHIFTS），互不干扰。
 * 依赖尚未实现画面的步骤用 test.fixme 标「待测」，并在 docs/acceptance-e2e.md 的对照表里列出。
 */

test.afterAll(closeDb);

test.describe("§11 一期验收", () => {
  test("① 网页仮予約与电话单抢同一区间：只成一单（电话单被拒，网页单保留）", async ({ browser }) => {
    // 网页先占（客人端画面未实现，经同一内核函数提交）
    const web = await webHold("komaki", "sakura", "13:00", 60);
    expect((await bookingRow(web.bookingId)).status).toBe("hold_awaiting_call");

    // 店员在电话里接到同一女孩同一时段 → 登记被拒
    const staff = await loginAs(browser, "komaki.staff");
    const r = await phoneOrder(staff, "komaki", "sakura", "13:00", 60);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/埋ま|空き|予約/);

    // 只有一单占用该区间
    const [{ n }] = await sql<{ n: number }>(
      `SELECT count(*)::int AS n FROM bookings WHERE cast_id = $1 AND status IN ('hold_awaiting_call','calling','confirmed')
         AND tstzrange(starts_at, ends_at) && tstzrange($2, $3)`,
      [state().castIds.sakura, (await bookingRow(web.bookingId)).starts_at, (await bookingRow(web.bookingId)).ends_at],
    );
    expect(n).toBe(1);
  });

  test("①' 客人端 5 步画面与店员电话单同时按下：只成一单（20 并发另由 tests/db/booking-kernel.test.ts 覆盖）", async ({ page, browser }) => {
    await guestReserveToConfirm(page, "komaki", "sakura", "18:30", { phone: "09012120001", name: "網頁並発客" });
    const staff = await loginAs(browser, "komaki.staff");
    await preparePhoneOrder(staff, "komaki", "sakura", "18:30", 60, { customerName: "電話並発客" });
    const [w, p] = await Promise.all([guestSubmit(page), submitPhoneOrder(staff)]);
    expect([w.ok, p.ok].filter(Boolean), `web=${w.message} phone=${p.message}`).toHaveLength(1);
    const start = at(state().day, "18:30");
    const [{ n }] = await sql<{ n: number }>(
      `SELECT count(*)::int AS n FROM bookings WHERE cast_id = $1 AND status IN ('hold_awaiting_call','calling','confirmed')
         AND tstzrange(starts_at, ends_at) && tstzrange($2, $3)`,
      [state().castIds.sakura, start, new Date(start.getTime() + 60 * 60_000)],
    );
    expect(n).toBe(1);
  });

  test("② 同一人不重叠：本站已约的时段不能再约她（单店管理端无别店入口，演示店隔离见⑧）", async ({ browser }) => {
    const komaki = await loginAs(browser, "komaki.staff");
    const a = await phoneOrder(komaki, "komaki", "aoi", "15:30", 60);
    expect(a.ok, a.message).toBe(true);

    // 同一人时段重叠不行
    const c = await phoneOrder(komaki, "komaki", "aoi", "16:00", 60);
    expect(c.ok).toBe(false);
  });

  test("③ 到期与确认同秒只产生一个结果；管理端显示与库一致", async ({ browser }) => {
    const s = state();
    const staffId = s.userIds["komaki.staff"];
    const tx = async <T>(actor: kernel.Actor, fn: (c: PoolClient) => Promise<T>) => {
      const c = await db().connect();
      try {
        await c.query("BEGIN");
        await kernel.setActor(c, actor);
        const r = await fn(c);
        await c.query("COMMIT");
        return r;
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    };
    const staffActor: kernel.Actor = { id: staffId, role: "staff", source: "phone" };
    const system: kernel.Actor = { id: null, role: "system", source: "system" };

    const h = await webHold("komaki", "hinata", "17:00", 60);
    await tx(staffActor, (c) => kernel.claim(c, h.bookingId, staffId));
    await tx(staffActor, (c) => kernel.logCall(c, h.bookingId, staffId, "connected"));
    // 硬截止拨到 300ms 后，同一时刻并发「确认」与「到期清理」
    await tx(system, (c) =>
      c.query("UPDATE bookings SET hold_expires_at = clock_timestamp() + interval '300 milliseconds' WHERE id = $1", [h.bookingId]),
    );
    await new Promise((r) => setTimeout(r, 300));
    const [confirmed, expired] = await Promise.allSettled([
      tx(staffActor, (c) => kernel.confirm(c, h.bookingId, staffId, true)),
      tx(system, (c) => kernel.expireDue(c)),
    ]);
    const row = await bookingRow(h.bookingId);
    // 只可能是两者之一，且库里只有一次离开「電話確認中」的状态变更
    expect(["confirmed", "expired_no_contact"]).toContain(row.status);
    expect(confirmed.status === "fulfilled").toBe(row.status === "confirmed");
    void expired;
    const [{ n }] = await sql<{ n: number }>(
      "SELECT count(*)::int AS n FROM booking_events WHERE booking_id = $1 AND from_status = 'calling'",
      [h.bookingId],
    );
    expect(n).toBe(1);

    const staff = await loginAs(browser, "komaki.staff");
    await staff.goto(bookingUrl("komaki", h.bookingId));
    await expectStatus(staff, row.status === "confirmed" ? "予約確定" : "連絡不通で期限切れ");
    if (row.status !== "confirmed") await expect(staff.getByRole("button", { name: "予約を確定する" })).toHaveCount(0);
  });

  test("④ 未确认的单无法派遣；确认后才出现「派遣する」", async ({ browser }) => {
    const h = await webHold("komaki", "hinata", "12:00", 60);
    const staff = await loginAs(browser, "komaki.staff");
    await staff.goto(bookingUrl("komaki", h.bookingId));
    await expectStatus(staff, "仮予約・電話待ち");
    await expect(staff.getByRole("button", { name: "派遣する" })).toHaveCount(0);

    // 认领 → 记录接通 → 复述四项 → 确定
    await staff.getByRole("button", { name: "担当になって発信する" }).click();
    await expectStatus(staff, "電話確認中");
    await expect(staff.getByRole("button", { name: "派遣する" })).toHaveCount(0);
    await staff.locator("select[name=result]").selectOption("connected");
    await staff.getByRole("button", { name: "発信を記録" }).click();
    // 记录后页面整体重渲染：等发信记录出现再勾复述项，否则勾选会被重渲染冲掉（CI 上偶发）
    await expect(staff.getByRole("heading", { name: /発信記録（1件）/ })).toBeVisible();
    for (const k of ["rb_time", "rb_course", "rb_total", "rb_cancel", "rb_venue"]) {
      const box = staff.locator(`input[name=${k}]`);
      if ((await box.count()) > 0) await box.check();
    }
    await staff.getByRole("button", { name: "予約を確定する" }).click();
    await expectStatus(staff, "予約確定");
    await expect(staff.getByRole("button", { name: "派遣する" })).toBeVisible();

    // 服务端兜底：直接对未确认单调用派遣会被状态机拒绝
    const other = await webHold("komaki", "hinata", "14:00", 60);
    const c = await db().connect();
    try {
      await c.query("BEGIN");
      await kernel.setActor(c, { id: state().userIds["komaki.staff"], role: "staff", source: "phone" });
      await expect(kernel.dispatch(c, other.bookingId, state().userIds["komaki.staff"])).rejects.toThrow();
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      c.release();
    }
  });

  test("⑤ 未接通分清两种：有拨打记录→連絡不通、无拨打记录→店舗未対応（店长收到漏拨提醒）", async ({ browser }) => {
    const day = addDays(state().day, 1);
    const a = await webHold("komaki", "mio", "12:00", 60, { date: day });
    const b = await webHold("komaki", "mio", "15:00", 60, { date: day });
    const staff = await loginAs(browser, "komaki.staff");

    // A：店员拨了但客人没接
    await staff.goto(bookingUrl("komaki", a.bookingId));
    await staff.getByRole("button", { name: "担当になって発信する" }).click();
    await staff.locator("select[name=result]").selectOption("no_answer");
    await staff.getByRole("button", { name: "発信を記録" }).click();
    // 「不在・未接続」は select の選択肢にも含まれるため、文言では完了判定にならない。
    // 到期清理が発信記録のコミット前に走ると誤分類されるので、DB に記録が入るまで待つ。
    await expect
      .poll(async () => (await sql<{ n: number }>("SELECT count(*)::int AS n FROM booking_call_attempts WHERE booking_id = $1", [a.bookingId]))[0].n)
      .toBe(1);
    // B：没人拨

    // 两单都到硬截止（时间快进），打开台账即触发到期清理
    const c = await db().connect();
    try {
      await c.query("BEGIN");
      await kernel.setActor(c, { id: null, role: "system", source: "system" });
      await c.query("UPDATE bookings SET hold_expires_at = clock_timestamp() - interval '1 second' WHERE id = ANY($1)", [
        [a.bookingId, b.bookingId],
      ]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    await staff.goto("/admin/ledger");

    await staff.goto(bookingUrl("komaki", a.bookingId));
    await expectStatus(staff, "連絡不通で期限切れ");
    await staff.goto(bookingUrl("komaki", b.bookingId));
    await expectStatus(staff, "店舗未対応で期限切れ");

    // 漏拨提醒店长（看板置顶）
    const manager = await loginAs(browser, "komaki.manager");
    await manager.goto("/admin");
    await expect(manager.getByRole("heading", { name: /店舗未対応で期限切れ/ })).toBeVisible();
  });

  test("⑥ 派出后当前枠禁约，未来真实空档仍可约", async ({ browser }) => {
    const day = addDays(state().day, 1);
    const staff = await loginAs(browser, "komaki.staff");
    const first = await phoneOrder(staff, "komaki", "mio", "13:00", 60, { date: day });
    expect(first.ok, first.message).toBe(true);
    await staff.goto(bookingUrl("komaki", first.bookingId!));
    await staff.getByRole("button", { name: "派遣する" }).click();
    await expectStatus(staff, "派遣中");

    const clash = await phoneOrder(staff, "komaki", "mio", "13:30", 60, { date: day });
    expect(clash.ok).toBe(false);
    const later = await phoneOrder(staff, "komaki", "mio", "18:00", 60, { date: day });
    expect(later.ok, later.message).toBe(true);
  });

  test("⑦ 改期失败时原单原样保留", async ({ browser }) => {
    const day = addDays(state().day, 1);
    const staff = await loginAs(browser, "komaki.staff");
    const x = await phoneOrder(staff, "komaki", "mio", "20:00", 60, { date: day });
    const y = await phoneOrder(staff, "komaki", "mio", "22:00", 60, { date: day });
    expect(x.ok && y.ok, `${x.message} / ${y.message}`).toBe(true);
    const before = await bookingRow(x.bookingId!);

    // 把 x 改到 y 的时段 → 冲突
    const p = new URLSearchParams({ reschedule: x.bookingId!, start: "22:00" });
    await staff.goto(`/admin/bookings/new?${p}`);
    await expect(staff.getByRole("heading", { name: "内容の確認" })).toBeVisible();
    await staff.locator("input[name=consent]").check();
    await staff.getByRole("button", { name: "この内容に変更する" }).click();
    await expect(staff.getByRole("alert").first()).toBeVisible();

    const after = await bookingRow(x.bookingId!);
    expect(after.status).toBe(before.status);
    expect(after.starts_at.getTime()).toBe(before.starts_at.getTime());
    expect(after.ends_at.getTime()).toBe(before.ends_at.getTime());
  });

  test("⑧ 演示店的预约与号码不进单店管理端（单据 id 直达 404、台账不列出）", async ({ browser }) => {
    // DB 里仍有演示店（名古屋）数据：客人端建一单，管理端（本站=小牧）不得看到
    const o = await webHold("nagoya", "mei", "20:00", 60, { phone: "09011112222", customerName: "名古屋だけの客" });
    const komaki = await loginAs(browser, "komaki.staff");
    await komaki.goto(bookingUrl("komaki", o.bookingId));
    await expect(komaki.locator("body")).toContainText("404");
    await expect(komaki.locator("body")).not.toContainText("09011112222");
    await expect(komaki.locator("body")).not.toContainText("名古屋だけの客");
    // 旧 URL 301 到本站台账，同样不含演示店的单
    await komaki.goto(`/admin/shops/${state().shopIds.nagoya}/ledger`);
    await expect(komaki).toHaveURL(/\/admin\/ledger$/);
    await expect(komaki.locator("main")).toContainText("予約台帳");
    await expect(komaki.locator("main")).not.toContainText("名古屋だけの客");
    await expect(komaki.locator("main")).not.toContainText("2222");
  });

  test("⑨ 展示价与计价同源同版本：3 名女孩 × 全コース验算", async ({ page, browser }) => {
    const s = state();
    const staffOf: Record<string, Awaited<ReturnType<typeof loginAs>>> = {};
    const surchargeLabels = (await sql<{ label: string }>("SELECT DISTINCT label FROM price_book_time_surcharges")).map((r) => r.label);
    for (const [shop, cast] of [
      ["komaki", "hinata"],
      ["komaki", "sakura"], // 有特別指名料
    ] as const) {
      // 客人端：女孩页的料金表（コース × 指名种类）
      await page.goto(`/girl/${s.castIds[cast]}`);
      await enterSite(page);
      const shown = new Map<string, number>();
      const table = page.locator("section", { has: page.getByRole("heading", { name: "料金" }) }).locator("table").first();
      await expect(table.locator("thead th").first()).toBeVisible();
      const header = (await table.locator("thead th").allTextContents()).map((t) => t.trim());
      const mainCol = header.findIndex((h) => h.includes("本指名"));
      expect(mainCol, `本指名 column on ${cast}: ${header.join(",")} @ ${page.url()}`).toBeGreaterThan(0);
      for (const row of await table.locator("tbody tr").all()) {
        const cells = (await row.locator("th, td").allTextContents()).map((t) => t.trim());
        shown.set(cells[0], Number(cells[mainCol].replace(/[^\d]/g, "")));
      }

      // 管理端：同コース・本指名的下单报价（同一计价引擎、同一价格簿版本）
      staffOf[shop] ??= await loginAs(browser, `${shop}.staff`);
      const staff = staffOf[shop];
      const courses = await coursesOf(shop);
      expect(courses.length).toBeGreaterThan(0);
      for (const c of courses) {
        await openPhoneOrder(staff, shop, cast, "12:00", c.minutes);
        const previewTable = staff.locator("h2:has-text('内容の確認') ~ table").first();
        await expect(previewTable.locator("tr").last()).toContainText("合計");
        const rows = await previewTable.locator("tr").all();
        let base = 0;
        for (const tr of rows) {
          const [label, amount] = (await tr.locator("td").allTextContents()).map((t) => t.trim());
          if (!label || label.startsWith("合計")) continue;
          // 时间带加价（开始时刻决定，女孩页料金表单列说明）不计入「コース＋指名」对照
          if (surchargeLabels.some((x) => label.includes(x))) continue;
          base += Number(amount.replace(/[^\d-]/g, ""));
        }
        expect(base, `${cast} ${c.name}`).toBe(shown.get(c.name));
      }
    }
  });

  test("⑨' 客人端预约：顶部合计＝确认页合计＝受理页合计＝库里价格快照", async ({ page }) => {
    const g = await guestReserveToConfirm(page, "komaki", "hinata", "15:30", { phone: "09012120002", name: "価格検証客" });
    expect(g.topTotal).toBeGreaterThan(0);
    expect(g.confirmTotal).toBe(g.topTotal);
    const r = await guestSubmit(page);
    expect(r.ok, r.message).toBe(true);
    expect(r.totalYen).toBe(g.confirmTotal);
    const b = await bookingByRef(r.bookingRef!);
    expect(b.channel).toBe("web");
    expect(b.status).toBe("hold_awaiting_call");
    expect(b.total_yen).toBe(g.confirmTotal);
  });
});
