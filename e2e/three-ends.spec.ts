import { test, expect } from "@playwright/test";
import sharp from "sharp";
import {
  bookingByRef,
  bookingUrl,
  closeDb,
  coursesOf,
  enterSite,
  guestReserveToConfirm,
  guestSubmit,
  loginAs,
  openPhoneOrder,
  phoneOrder,
  approveOnShifts,
  proxyShift,
  shiftAt,
  shiftsUrl,
  shopSlug,
  stageName,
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
    // 首页 h1 是封面标题（旧「店舗一覧」見出しは封面に統合済み；文案は店舗ブランチで差し替え可）
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // 未带 cookie 的原始 HTML 同样含店名正文与 18 禁标示
    const html = await (await request.get("/")).text();
    for (const name of ["小牧店", "岐阜店", "名古屋店", "18歳未満"]) expect(html).toContain(name);
  });

  test("首页三店 → 店铺页（出勤・料金・店舗情報）→ 女孩页（按店分段出勤）", async ({ page }) => {
    await page.goto("/");
    await enterSite(page);
    for (const name of ["小牧店", "岐阜店", "名古屋店"]) {
      await expect(page.getByRole("link", { name })).toBeVisible();
    }
    // 封面の店名リンクは首页内の各店セクションへのアンカー。セクションから店舗ページへ進む
    await page.getByRole("link", { name: "名古屋店", exact: true }).click();
    const nagoyaSection = page.locator("section[aria-label='名古屋店']");
    await expect(nagoyaSection).toBeVisible();
    await nagoyaSection.getByRole("link", { name: /店舗ページへ/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("名古屋店");
    for (const h of [/出勤/, /料金/, /店舗情報/]) await expect(page.getByRole("heading", { name: h }).first()).toBeVisible();
    // 名古屋店は無店舗型（dispatch）：住所は出さず派遣エリアを表示する
    await expect(page.locator("main")).toContainText("派遣エリア");
    await expect(page.locator("main")).not.toContainText("住所");

    // 跨店女孩：个人页全连锁一个，出勤按店铺分段
    await page.goto(`/girl/${state().castIds.aoi}`);
    const schedule = page.locator("section", { has: page.getByRole("heading", { name: /出勤予定/ }) });
    await expect(schedule).toContainText("小牧店");
    await expect(schedule).toContainText("名古屋店");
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
    await other.locator("form", { has: other.locator("input[name=ref]") }).getByRole("button", { name: "照会する" }).click();
    const cancel = other.getByRole("button", { name: "このご予約をキャンセルする" });
    await expect(cancel).toBeVisible();
    await expect(other.locator("main")).toContainText("名古屋店");
    await cancel.click();
    await expect(other.getByRole("status")).toContainText("キャンセルしました。");
    expect((await bookingByRef(r.bookingRef!)).status).toBe("cancelled_by_customer");

    // 电话下 4 位不对 → 查不到
    await other.goto("/reservation");
    await other.locator("input[name=ref]").fill(r.bookingRef!);
    await other.locator("input[name=last4]").fill("0000");
    await other.locator("form", { has: other.locator("input[name=ref]") }).getByRole("button", { name: "照会する" }).click();
    await expect(other.locator("main").getByRole("alert").first()).toBeVisible();
    await other.close();
  });

  test("無店舗型：派遣エリア未选不能进下一步；选后预约成功，单据带派遣エリア", async ({ page }) => {
    const gifu = state().shopIds.gifu;
    try {
      await sql("UPDATE shops SET business_type = 'dispatch' WHERE id = $1", [gifu]);
      const g = await guestReserveToConfirm(page, "gifu", "yui", "16:30", { phone: "09012120006", name: "派遣エリアの客", dispatchArea: true });
      expect(g.confirmTotal).toBe(g.topTotal);
      const r = await guestSubmit(page);
      expect(r.ok, r.message).toBe(true);
      const [b] = await sql<{ dispatch_area_id: string | null; shop_id: string }>(
        "SELECT dispatch_area_id, shop_id FROM bookings WHERE id = $1",
        [(await bookingByRef(r.bookingRef!)).id],
      );
      expect(b.shop_id).toBe(gifu);
      expect(b.dispatch_area_id).not.toBeNull();
    } finally {
      await sql("UPDATE shops SET business_type = 'store' WHERE id = $1", [gifu]);
    }
  });

  test("フリー预约（女孩おまかせ）：只能选能接这一格的女孩，成单后落到本店出勤中的某位", async ({ page }) => {
    const s = state();
    const g = await guestReserveToConfirm(page, "komaki", "free", "19:00", { phone: "09012120007", name: "フリーの客" });
    await expect(page.locator("main")).toContainText("フリー（おまかせ）");
    expect(g.confirmTotal).toBe(g.topTotal);
    const r = await guestSubmit(page);
    expect(r.ok, r.message).toBe(true);
    const b = await bookingByRef(r.bookingRef!);
    const [row] = await sql<{ cast_id: string; shop_id: string }>("SELECT cast_id, shop_id FROM bookings WHERE id = $1", [b.id]);
    expect(row.shop_id).toBe(s.shopIds.komaki);
    // 场景日 19:00 小牧只有 hinata/sakura 在班；sakura 18:30 已被占，只能落到 hinata
    expect(row.cast_id).toBe(s.castIds.hinata);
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

  test("旧中文路径 /zh 已删除（404），首页 hreflang 只剩日语", async ({ request }) => {
    const res = await request.get("/zh");
    expect(res.status()).toBe(404);
    const html = await (await request.get("/")).text();
    expect(html).not.toMatch(/hreflang="zh-Hans"/i);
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
      await expect(mgr.locator("body"), `他店 ${sub}`).not.toContainText("名古屋店");
    }
    const staff = await loginAs(browser, "komaki.staff");
    await staff.goto(`/admin/shops/${s.komaki}/review`);
    await expect(staff.locator("body")).toContainText("404");
  });

  test("出勤双控：女孩申请→店员不能批、店长批准才确定；店员代理登録（理由必填）→店长批准；応援需两店店长各批一次", async ({ browser }) => {
    const s = state();
    const mio = await stageName("mio");
    const saki = await stageName("saki");

    // ① 女孩本人申请（所属店小牧）
    const cast = await loginAs(browser, "cast.mio");
    await cast.goto(`/cast/schedule?from=${s.day}`);
    const req = cast.locator("form", { has: cast.locator("select[name=businessDate]") });
    await req.locator("select[name=shopId]").selectOption(s.shopIds.komaki);
    await req.locator("select[name=businessDate]").selectOption(s.day);
    await req.locator("select[name=start]").selectOption("12:00");
    await req.locator("select[name=end]").selectOption("16:00");
    await req.getByRole("button", { name: "申請する" }).click();
    await expect.poll(async () => (await shiftAt("komaki", "mio", s.day, "12:00"))?.status).toBe("requested");

    // 店员：看得到承認待ち，但没有承認按钮
    const staff = await loginAs(browser, "komaki.staff");
    await staff.goto(shiftsUrl("komaki"));
    const pending = staff.locator("li", { hasText: mio }).filter({ hasText: "出勤申請" });
    await expect(pending.first()).toBeVisible();
    await expect(staff.locator("main")).toContainText("承認・却下は店長のみ操作できます。");
    await expect(pending.first().getByRole("button", { name: "承認" })).toHaveCount(0);

    // 店长批准 → 确定
    const mgr = await loginAs(browser, "komaki.manager");
    expect((await approveOnShifts(mgr, "komaki", mio)).get("ok")).toBe("shift_approved");
    expect((await shiftAt("komaki", "mio", s.day, "12:00")).status).toBe("confirmed");

    // ② 店员代理登録（代打）：理由必填，待店长批准
    const proxy = await proxyShift(staff, "komaki", { cast: "mio", from: "18:00", to: "22:00", reason: "電話で本人から依頼（E2E）" });
    expect(proxy.get("ok")).toBe("shift_entered");
    const p = await shiftAt("komaki", "mio", s.day, "18:00");
    expect(p.status).toBe("requested");
    expect(p.entered_by).toBe(s.userIds["komaki.staff"]);
    expect(p.proxy_reason).toContain("E2E");
    await staff.goto(shiftsUrl("komaki"));
    await expect(staff.locator("tr", { hasText: "18:00〜22:00" }).filter({ hasText: mio })).toContainText("代理：");
    expect((await approveOnShifts(mgr, "komaki", mio)).get("ok")).toBe("shift_approved");
    expect((await shiftAt("komaki", "mio", s.day, "18:00")).status).toBe("confirmed");

    // ③ 応援受入：岐阜店长借名古屋所属的女孩 → 岐阜侧同时批准，仍待名古屋店长
    const gifu = await loginAs(browser, "gifu.manager");
    const ouen = await proxyShift(gifu, "gifu", { cast: "saki", from: "14:00", to: "18:00", reason: "応援要請（E2E）" });
    expect(ouen.get("ok")).toBe("ouen_requested");
    expect((await shiftAt("gifu", "saki", s.day, "14:00")).status).toBe("requested");
    const nagoya = await loginAs(browser, "nagoya.manager");
    expect((await approveOnShifts(nagoya, "nagoya", saki, "所属店として")).get("ok")).toBe("shift_approved");
    expect((await shiftAt("gifu", "saki", s.day, "14:00")).status).toBe("confirmed");
    // 名古屋的出勤一览里显示为「他店へ応援」
    await nagoya.goto(shiftsUrl("nagoya"));
    await expect(nagoya.locator("tr", { hasText: saki }).filter({ hasText: "14:00〜18:00" })).toContainText("他店へ応援");
  });
  test("掲載審査：女孩投稿照片 → 店长看私有预览后承認公开 → 客人端女孩页出现 → 取り下げ后公开地址 404；另一张却下后本人看到理由", async ({ browser, request }) => {
    const s = state();
    const kaede = await stageName("kaede"); // 岐阜所属
    // 纯色虚构测试图（不用任何真实照片）
    const png = (r: number, g: number, b: number) =>
      sharp({ create: { width: 640, height: 800, channels: 3, background: { r, g, b } } }).png().toBuffer();

    const cast = await loginAs(browser, "cast.kaede");
    const submit = async (buf: Buffer, caption: string) => {
      await cast.goto("/cast/profile");
      const form = cast.locator("form", { has: cast.locator("input[name=photo]") });
      await form.locator("input[name=photo]").setInputFiles({ name: "e2e.png", mimeType: "image/png", buffer: buf });
      await form.locator("input[name=caption]").fill(caption);
      await form.locator("input[name=consent]").check();
      await form.getByRole("button", { name: "投稿する" }).click();
      await expect(cast.locator("main")).toContainText(caption);
    };
    await submit(await png(200, 80, 120), "E2E公開テスト");
    await submit(await png(60, 120, 200), "E2E却下テスト");
    const subs = await sql<{ id: string; status: string; caption: string }>(
      "SELECT id, status, payload->>'caption' AS caption FROM content_submissions WHERE cast_id = $1 AND kind = 'photo' ORDER BY submitted_at",
      [s.castIds.kaede],
    );
    expect(subs.map((x) => x.status)).toEqual(["pending", "pending"]);

    // 店长：审核队列里有两张，私有预览能显示
    const mgr = await loginAs(browser, "gifu.manager");
    await mgr.goto(`/admin/shops/${s.shopIds.gifu}/review`);
    const item = (caption: string) => mgr.locator("article", { hasText: caption });
    await expect(item("E2E公開テスト")).toContainText(kaede);
    const preview = item("E2E公開テスト").locator("img").first();
    await expect.poll(() => preview.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);

    // 承認して公開
    await item("E2E公開テスト").getByRole("button", { name: "承認して公開" }).click();
    await mgr.waitForURL(/[?&](ok|err)=/);
    expect(new URL(mgr.url()).searchParams.get("ok")).toBe("sub_approved");
    // 却下（理由必填，本人可见）
    await item("E2E却下テスト").locator("input[name=reason]").fill("顔がはっきり写っていないため（E2E）");
    await item("E2E却下テスト").getByRole("button", { name: "却下" }).click();
    await mgr.waitForURL(/ok=sub_rejected/);

    // 客人端女孩页出现公开图，地址可取
    const guest = await browser.newPage();
    await guest.goto(`/girl/${s.castIds.kaede}`);
    await enterSite(guest);
    const img = guest.locator("main img").first();
    await expect(img).toBeVisible();
    const src = (await img.getAttribute("src"))!;
    const res = await request.get(src);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/webp");

    // 本人看到却下理由
    await cast.goto("/cast/profile");
    await expect(cast.locator("main")).toContainText("顔がはっきり写っていないため（E2E）");

    // 取り下げ → 公开地址 404
    await mgr.goto(`/admin/shops/${s.shopIds.gifu}/review`);
    const pub = mgr.locator("li", { hasText: "E2E公開テスト" }).filter({ has: mgr.getByRole("button", { name: "取り下げ" }) });
    await pub.locator("input[name=reason]").fill("掲載期間終了（E2E）");
    await pub.getByRole("button", { name: "取り下げ" }).click();
    await mgr.waitForURL(/ok=sub_taken_down/);
    expect((await request.get(src)).status()).toBe(404);
    await guest.close();
  });
  test("料金：店长建草稿改价 → 发布前客人端不变、预览已变 → 发布后客人端女孩页＝预览，新入单用新价，旧单价格快照不变", async ({ browser, page }) => {
    const s = state();
    const yui = await stageName("yui"); // 岐阜所属
    const course = (await coursesOf("gifu"))[0];
    const norm = (t: string) => t.replace(/\s+/g, "");
    const guestTable = async () => {
      await page.goto(`/girl/${s.castIds.yui}`);
      await enterSite(page);
      const tb = page.locator("section", { has: page.getByRole("heading", { name: "料金" }) }).locator("table tbody").first();
      await expect(tb.locator("tr").first()).toBeVisible();
      return norm((await tb.textContent()) ?? "");
    };
    // 改价前先有一张旧单（价格快照）
    const oldHold = await webHold("gifu", "yui", "13:30", course.minutes, { phone: "09012120005" });
    const [old] = await sql<{ id: string; total_yen: number }>(
      "SELECT b.id, q.total_yen FROM bookings b JOIN price_quotes q ON q.id = b.price_quote_id WHERE b.id = $1",
      [oldHold.bookingId],
    );
    const before = await guestTable();

    const mgr = await loginAs(browser, "gifu.manager");
    await mgr.goto(`/admin/shops/${s.shopIds.gifu}/prices`);
    await mgr.getByRole("button", { name: "最新版から草稿を作成" }).click();
    await mgr.waitForURL(/ok=created/);
    const bookId = new URL(mgr.url()).searchParams.get("book")!;
    const amt = mgr.locator(`input[name="c_amt_${course.id}"]`);
    const oldAmount = Number(await amt.inputValue());
    await amt.fill(String(oldAmount + 1000));
    await mgr.getByRole("button", { name: "草稿を保存" }).click();
    await mgr.waitForURL(/ok=saved/);

    // 发布前：客人端不变；预览（同一计算）已反映新价
    expect(await guestTable()).toBe(before);
    await mgr.goto(`/admin/shops/${s.shopIds.gifu}/prices?book=${bookId}&preview=${s.castIds.yui}`);
    const pv = mgr
      .locator("section", { has: mgr.getByRole("heading", { name: /プレビュー/ }) })
      .locator("div", { has: mgr.locator("h3", { hasText: yui }) })
      .locator("table tbody")
      .first();
    await expect(pv.locator("tr").first()).toBeVisible();
    const previewText = norm((await pv.textContent()) ?? "");
    expect(previewText).not.toBe(before);

    // 发布（不勾确认会被拒）
    const pub = mgr.locator("form", { has: mgr.getByRole("button", { name: "発行する" }) });
    await pub.getByRole("button", { name: "発行する" }).click();
    await mgr.waitForURL(/err=CONFIRM/);
    await pub.locator("input[name=confirm]").check();
    await pub.getByRole("button", { name: "発行する" }).click();
    await mgr.waitForURL(/ok=published/);

    // 客人端女孩页 = 预览
    expect(await guestTable()).toBe(previewText);
    // 新入单报价用新价（コース行）
    const staff = await loginAs(browser, "gifu.staff");
    await openPhoneOrder(staff, "gifu", "yui", "19:00", course.minutes);
    const row = staff.locator("h2:has-text('内容の確認') ~ table").first().locator("tr", { hasText: course.name });
    await expect(row).toContainText((oldAmount + 1000).toLocaleString("ja-JP"));
    // 旧单价格快照不变
    const [after] = await sql<{ total_yen: number }>(
      "SELECT q.total_yen FROM bookings b JOIN price_quotes q ON q.id = b.price_quote_id WHERE b.id = $1",
      [old.id],
    );
    expect(after.total_yen).toBe(old.total_yen);
  });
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
