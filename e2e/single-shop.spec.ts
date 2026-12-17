import { test, expect } from "@playwright/test";
import { enterSite, sql, state } from "./helpers";

/**
 * 単店化 A 档（2026-12-17）の e2e：SITE_SHOP_SLUG=komaki の第 2 サーバ（PORT+1）で検証する。
 * - 旧 /shop/komaki 系 7 パスの 301
 * - 根パス店舗ページ（/girls・/schedule・/price・/info・/coupons）の表示
 * - 検索結果の表示三要素（favicon・WebSite JSON-LD・og:site_name・description）
 * - sitemap に旧パスが無いこと
 * - 業態開関（店舗情報の住所/派遣エリア出し分け、旧 three-ends の岐阜店ケースを小牧店で継続）
 */
const SINGLE_PORT = Number(process.env.E2E_PORT ?? 3210) + 1;
test.use({ baseURL: `http://localhost:${SINGLE_PORT}` });

test.describe("単店モード（komaki）", () => {
  test("旧店舗パス 7 件は根パスへ 301（クエリ引き継ぎ）", async ({ request }) => {
    const cases: [string, string][] = [
      ["/shop/komaki", "/"],
      ["/shop/komaki/girls", "/girls"],
      ["/shop/komaki/schedule?d=2026-12-20", "/schedule?d=2026-12-20"],
      ["/shop/komaki/price", "/price"],
      ["/shop/komaki/info", "/info"],
      ["/shop/komaki/available", "/available"],
      ["/shop/komaki/coupons", "/coupons"],
    ];
    for (const [from, to] of cases) {
      const res = await request.get(from, { maxRedirects: 0 });
      expect(res.status(), from).toBe(301);
      const loc = new URL(res.headers()["location"], "http://localhost:" + SINGLE_PORT);
      expect(loc.pathname + loc.search, from).toBe(to);
    }
  });

  test("ホーム：表示三要素＋LocalBusiness はちょうど 1 件", async ({ request }) => {
    const res = await request.get("/");
    expect(res.status()).toBe(200);
    const html = await res.text();
    expect(html).toContain('rel="icon"');
    expect(html).toContain('property="og:site_name"');
    expect(html).toMatch(/<meta name="description" content="[^"]{20,}"/);
    expect(html).toMatch(/<meta property="og:description" content="[^"]{20,}"/);
    const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const types = ldBlocks.map((b) => (JSON.parse(b) as { "@type": string })["@type"]);
    expect(types.filter((t) => t === "LocalBusiness")).toHaveLength(1);
    expect(types.filter((t) => t === "WebSite")).toHaveLength(1);
    const website = ldBlocks.map((b) => JSON.parse(b)).find((b) => b["@type"] === "WebSite") as { name: string };
    expect(website.name.length).toBeGreaterThan(0);
    const fav = await request.get("/favicon.ico");
    expect(fav.status()).toBe(200);
    const body = await fav.body();
    const count = body.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => body[6 + i * 16] || 256);
    expect(sizes.some((s) => s >= 48 && s % 48 === 0)).toBe(true);
  });

  test("sitemap に旧パスが無く、根パス店舗ページが載る", async ({ request }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    expect(xml).not.toContain("/shop/");
    for (const p of ["/girls", "/schedule", "/price", "/info"]) expect(xml).toContain(p);
  });

  test("女の子一覧・30 分时间表（旧 three-ends から移設）", async ({ page }) => {
    await page.goto("/girls");
    await enterSite(page);
    await expect(page.locator("main")).toContainText(/次回 \d{1,2}:\d{2}〜|ご案内中|受付終了|次回出勤|出勤予定なし|お電話でお問い合わせ/);
    await page.goto(`/schedule?d=${state().seedDay}`);
    const grid = page.locator("[data-timetable=shop]").first();
    await expect(grid.locator("li[data-mark]").first()).toBeVisible();
    await expect(page.locator("main")).toContainText("◎ 4名以上");
    await grid.locator("li[data-mark=some] a, li[data-mark=many] a, li[data-mark=few] a").first().click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("ご予約可能な女の子");
  });

  test("料金・店舗情報・クーポンの各ページが開く", async ({ page }) => {
    await page.goto("/price");
    await enterSite(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/料金/);
    await page.goto("/info");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("店舗情報");
    await expect(page.locator("main")).toContainText("小牧店");
    await page.goto("/coupons");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("业态开关：小牧店を店舗型にすると住所、無店舗型では派遣エリア（旧岐阜店ケースの継続）", async ({ page }) => {
    const komaki = state().shopIds.komaki;
    try {
      await sql("UPDATE shops SET business_type = 'store' WHERE id = $1", [komaki]);
      await page.goto("/info");
      await enterSite(page);
      await expect(page.locator("main")).toContainText("住所");
      await expect(page.locator("main")).toContainText("架空の住所");
    } finally {
      await sql("UPDATE shops SET business_type = 'dispatch' WHERE id = $1", [komaki]);
    }
    await page.reload();
    await expect(page.locator("main")).toContainText("派遣エリア");
    await expect(page.locator("body")).not.toContainText("架空の住所");
  });
});
