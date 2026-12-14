import { readFileSync } from "node:fs";
import { expect, type Browser, type Page } from "@playwright/test";
import { Pool } from "pg";
import { DEV_PASSWORD } from "@/server/seed";
import * as kernel from "@/server/booking/kernel";
import { createPriceQuote } from "@/server/pricing/repo";
import { at, dbUrl, STATE_FILE, type E2EState } from "./fixtures";

let cached: E2EState | null = null;
export function state(): E2EState {
  cached ??= JSON.parse(readFileSync(STATE_FILE, "utf8")) as E2EState;
  return cached;
}

let pool: Pool | null = null;
export function db(): Pool {
  pool ??= new Pool({ connectionString: dbUrl(), max: 4, options: "-c TimeZone=Asia/Tokyo" });
  return pool;
}
export async function closeDb() {
  await pool?.end();
  pool = null;
}

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await db().query(text, params)).rows as T[];
}

/** 以某账号登录，返回已登录的新页面（每个账号独立 context，互不串 cookie） */
export async function loginAs(browser: Browser, loginId: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/login");
  await page.fill("input[name=loginId]", loginId);
  await page.fill("input[name=password]", DEV_PASSWORD);
  await page.locator("form:has(input[name=loginId]) button[type=submit]").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await expect(page.getByRole("button", { name: "ログアウト" })).toBeVisible();
  return page;
}

/** 客人端：通过年龄确认 */
export async function enterSite(page: Page) {
  const gate = page.getByRole("dialog", { name: "年齢確認" });
  // 遮罩在流式渲染里稍后出现：等一小会儿再判断（已确认过的会话里它根本不会出现）
  await gate.waitFor({ state: "visible", timeout: 3000 }).catch(() => {});
  if (await gate.isVisible()) {
    await page.getByRole("button", { name: /ENTER/ }).click();
    await expect(gate).toBeHidden();
  }
}

export async function courseId(shop: string, minutes: number): Promise<string> {
  const [r] = await sql<{ id: string }>(
    "SELECT id FROM courses WHERE shop_id = $1 AND minutes = $2 AND active",
    [state().shopIds[shop], minutes],
  );
  if (!r) throw new Error(`no ${minutes}-minute course at ${shop}`);
  return r.id;
}

export async function coursesOf(shop: string): Promise<{ id: string; name: string; minutes: number }[]> {
  return sql("SELECT id, name, minutes FROM courses WHERE shop_id = $1 AND active ORDER BY sort, minutes", [
    state().shopIds[shop],
  ]);
}

/**
 * 网页仮予約（客人提交）。
 * 〔待测〕客人端 5 步预约画面尚未实现，这里直接调用画面将要调用的同一内核函数（同一事务：计价快照→建单→占枠→待办），
 * 画面完成后应改为在浏览器里走完 5 步。
 */
export async function webHold(
  shop: string,
  cast: string,
  start: string,
  minutes: number,
  opts: { date?: string; phone?: string } = {},
) {
  const s = state();
  const date = opts.date ?? s.day;
  const c = await db().connect();
  try {
    await c.query("BEGIN");
    await kernel.setActor(c, { id: null, role: "guest", source: "web" });
    const startsAt = at(date, start);
    const q = await createPriceQuote(
      c,
      s.shopIds[shop],
      { startAt: startsAt, courseId: await courseId(shop, minutes), nomination: "main", castId: s.castIds[cast] },
      {},
    );
    const r = await kernel.createHold(c, {
      shopId: s.shopIds[shop],
      castId: s.castIds[cast],
      startsAt,
      endsAt: new Date(startsAt.getTime() + minutes * 60_000),
      channel: "web",
      phone: opts.phone ?? "09000001234",
      customerName: "E2Eテスト客",
      priceQuoteId: q.id,
    });
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export const bookingUrl = (shop: string, bookingId: string) => `/admin/shops/${state().shopIds[shop]}/bookings/${bookingId}`;

/** 管理端：打开电话入单画面并直接带上内容（与店员在表单里选好后点「料金を計算」等价） */
export async function openPhoneOrder(
  page: Page,
  shop: string,
  cast: string,
  start: string,
  minutes: number,
  opts: { date?: string; nom?: string } = {},
) {
  const s = state();
  const p = new URLSearchParams({
    date: opts.date ?? s.day,
    cast: s.castIds[cast],
    start,
    course: await courseId(shop, minutes),
    nom: opts.nom ?? "main",
    ext: "0",
  });
  await page.goto(`/admin/shops/${s.shopIds[shop]}/bookings/new?${p}`);
  await expect(page.getByRole("heading", { name: "内容の確認" })).toBeVisible();
}

/** 电话入单：复述四项后「予約確定として登録」。返回 { ok, bookingId?, message } */
export async function phoneOrder(
  page: Page,
  shop: string,
  cast: string,
  start: string,
  minutes: number,
  opts: { date?: string; phone?: string; customerName?: string } = {},
): Promise<{ ok: boolean; bookingId?: string; message: string }> {
  await preparePhoneOrder(page, shop, cast, start, minutes, opts);
  return submitPhoneOrder(page);
}

/** 电话入单填到「予約確定として登録」之前（并发用例里与客人端同时按下） */
export async function preparePhoneOrder(
  page: Page,
  shop: string,
  cast: string,
  start: string,
  minutes: number,
  opts: { date?: string; phone?: string; customerName?: string } = {},
) {
  await openPhoneOrder(page, shop, cast, start, minutes, opts);
  const form = page.locator("form", { has: page.getByRole("button", { name: "予約確定として登録" }) });
  await form.locator("input[name=phone]").fill(opts.phone ?? "09000005678");
  await form.locator("input[name=customerName]").fill(opts.customerName ?? "E2E電話客");
  // 無店舗型（dispatch）の店は派遣先が必須：ホテルを選んでホテル名を入れる
  const venueKind = form.locator("select[name=venueKind]");
  if ((await venueKind.count()) > 0) {
    await venueKind.selectOption("hotel");
    await form.locator("input[name=venueName]").fill("E2Eテストホテル");
  }
  for (const k of ["rb_time", "rb_course", "rb_total", "rb_cancel", "rb_venue"]) {
    const box = form.locator(`input[name=${k}]`);
    if ((await box.count()) > 0) await box.check();
  }
}

export async function submitPhoneOrder(page: Page): Promise<{ ok: boolean; bookingId?: string; message: string }> {
  await page.getByRole("button", { name: "予約確定として登録" }).click();
  // サーバーアクション＋クライアント遷移の完了を待つ（networkidle だけだと遷移前に読んで
  // 「成功したのに ok=false・message 空」になる）。成功＝単据 URL、失敗＝main 内の alert 文言。
  await expect
    .poll(
      async () => {
        if (/\/bookings\/[0-9a-f-]{36}(?:\?|$)/.test(page.url())) return true;
        // textContent は要素が無いと待ち続けるので、count で存在を確認してから読む
        const alerts = page.locator("main").getByRole("alert");
        if ((await alerts.count()) === 0) return false;
        const t = await alerts.first().textContent({ timeout: 1000 }).catch(() => null);
        return !!t?.trim();
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  const m = /\/bookings\/([0-9a-f-]{36})(?:\?|$)/.exec(page.url());
  if (m) {
    return { ok: true, bookingId: m[1], message: (await page.getByRole("status").first().textContent()) ?? "" };
  }
  return { ok: false, message: (await page.locator("main").getByRole("alert").first().textContent()) ?? "" };
}

export async function shopSlug(shop: string): Promise<string> {
  const [r] = await sql<{ slug: string }>("SELECT slug FROM shops WHERE id = $1", [state().shopIds[shop]]);
  return r.slug;
}

const yenOf = (t: string | null) => Number((t ?? "").replace(/[^\d-]/g, ""));

/**
 * 客人端 5 步预约：从时间表 ○ 带入的 URL 进入，②コース（默认第一个可选）→③指名（默认第一个）→④电话・昵称→⑤确认。
 * 停在⑤确认（未提交），返回顶部合计与确认表合计。
 */
export async function guestReserveToConfirm(
  page: Page,
  shop: string,
  cast: string,
  start: string,
  opts: { date?: string; phone: string; name: string; dispatchArea?: boolean },
) {
  const s = state();
  const startIso = at(opts.date ?? s.day, start).toISOString();
  const castParam = cast === "free" ? "free" : s.castIds[cast];
  await page.goto(`/reserve?shop=${await shopSlug(shop)}&cast=${castParam}&start=${encodeURIComponent(startIso)}`);
  await enterSite(page);
  await expect(page.getByRole("heading", { name: /ネット予約/ })).toBeVisible();
  // 流式渲染替换前隐藏的 S:n 片段里也有一份：只取可见的
  const total = page.locator("[data-total]:visible");
  const next = page.getByRole("button", { name: "次へ" });
  await expect(total).not.toHaveText("-");
  await next.click(); // ②→③
  await expect(page.getByRole("heading", { name: /3\. 指名/ })).toBeVisible();
  const area = page.locator("select[required]").filter({ has: page.locator("option[value='']") });
  if (opts.dispatchArea) {
    // 無店舗型：派遣エリア必选——不选就停在③并提示
    await next.click();
    await expect(page.locator("#area-err")).toHaveText("派遣エリアを選択してください。");
    await expect(page.getByRole("heading", { name: /3\. 指名/ })).toBeVisible();
  }
  if ((await area.count()) > 0) {
    // 無店舗型の店：派遣エリア＋派遣先（ホテル名まで）が必須。店舗型の店にはこの欄自体がない
    if (!(await area.inputValue())) await area.selectOption({ index: 1 });
    await expect(page.locator("#area-err")).toHaveCount(0);
    const venueKind = page.locator("input[name=venue-kind]").first();
    if ((await venueKind.count()) > 0) {
      await venueKind.check();
      await page.getByLabel("ホテル名・施設名").fill("E2Eテストホテル");
    }
    await expect(total).not.toHaveText("-");
  }
  await next.click(); // ③→④
  await page.locator("#guest-phone").fill(opts.phone);
  await page.getByLabel("お名前（ニックネーム可）").fill(opts.name);
  await next.click(); // ④→⑤
  await expect(page.getByRole("heading", { name: /5\. ご予約内容の確認/ })).toBeVisible();
  const confirmTotal = page.locator("section table tr", { has: page.locator("th", { hasText: "合計" }) }).locator("td");
  await expect(confirmTotal).toBeVisible();
  return { topTotal: yenOf(await total.textContent()), confirmTotal: yenOf(await confirmTotal.textContent()) };
}

/** ⑤确认页按「この内容で仮予約する」。成功→受理页的予約番号；失败→画面上的错误 */
export async function guestSubmit(page: Page): Promise<{ ok: boolean; bookingRef?: string; totalYen?: number; message: string }> {
  await page.getByRole("button", { name: "この内容で仮予約する" }).click();
  const done = page.locator("[data-booking-done]");
  const alert = page.locator("section [role=alert]");
  await expect(done.or(alert)).toBeVisible({ timeout: 15_000 });
  if (await done.isVisible()) {
    const totalRow = done.locator("dt", { hasText: "合計" }).locator("xpath=following-sibling::dd[1]");
    return {
      ok: true,
      bookingRef: ((await done.locator("[data-booking-ref]").textContent()) ?? "").trim(),
      totalYen: yenOf(await totalRow.textContent()),
      message: "",
    };
  }
  return { ok: false, message: (await alert.textContent()) ?? "" };
}

/** 予約番号（booking_no-guest_pin）→ 单据 */
export async function bookingByRef(ref: string) {
  const [no, pin] = ref.split("-");
  const [r] = await sql<{ id: string; status: string; channel: string; price_quote_id: string; total_yen: number }>(
    `SELECT b.id, b.status, b.channel, b.price_quote_id, q.total_yen
       FROM bookings b JOIN price_quotes q ON q.id = b.price_quote_id
      WHERE b.booking_no = $1 AND b.guest_pin = $2`,
    [Number(no), pin],
  );
  return r;
}

/** 单据详情页上的状态徽章文字 */
export async function expectStatus(page: Page, label: string) {
  await expect(page.locator("h1").locator("..")).toContainText(label);
}

export async function bookingRow(bookingId: string) {
  const [r] = await sql<{ status: string; starts_at: Date; ends_at: Date; shop_id: string }>(
    "SELECT status, starts_at, ends_at, shop_id FROM bookings WHERE id = $1",
    [bookingId],
  );
  return r;
}

export async function stageName(cast: string): Promise<string> {
  const [r] = await sql<{ stage_name: string }>("SELECT stage_name FROM casts WHERE id = $1", [state().castIds[cast]]);
  return r.stage_name;
}

/** 某女孩在某店某营业日某开始时刻的班次（最新一条） */
export async function shiftAt(shop: string, cast: string, date: string, from: string) {
  const [r] = await sql<{ id: string; status: string; entered_by: string | null; proxy_reason: string | null }>(
    `SELECT id, status, entered_by, to_jsonb(s)->>'proxy_reason' AS proxy_reason FROM shifts s
      WHERE shop_id = $1 AND cast_id = $2 AND lower(period) = $3 ORDER BY created_at DESC LIMIT 1`,
    [state().shopIds[shop], state().castIds[cast], at(date, from)],
  );
  return r;
}

export const shiftsUrl = (shop: string, week = state().day) => `/admin/shops/${state().shopIds[shop]}/shifts?week=${week}`;

/** 出勤管理画面：代理登録・応援（店长可选勤務店；approveNow 默认勾选，staff 无此项） */
export async function proxyShift(
  page: Page,
  shop: string,
  opts: { cast: string; workingShop?: string; date?: string; from: string; to: string; reason: string; approveNow?: boolean },
) {
  const s = state();
  await page.goto(shiftsUrl(shop, opts.date ?? s.day));
  // 班表直接編集フォーム（castId＋from/to のみ）と区別するため、代理登録フォーム固有の日付欄で絞る
  const form = page
    .locator("form", { has: page.locator("input[name=from]") })
    .filter({ has: page.locator("select[name=castId]") })
    .filter({ has: page.locator("input[name=date]") });
  await form.locator("select[name=castId]").selectOption(s.castIds[opts.cast]);
  if (opts.workingShop) await form.locator("select[name=workingShopId]").selectOption(s.shopIds[opts.workingShop]);
  await form.locator("input[name=date]").fill(opts.date ?? s.day);
  await form.locator("input[name=from]").fill(opts.from);
  await form.locator("input[name=to]").fill(opts.to);
  await form.locator("input[name=reason]").fill(opts.reason);
  const approve = form.locator("input[name=approveNow]");
  if ((await approve.count()) > 0) await approve.setChecked(opts.approveNow ?? true);
  await form.getByRole("button", { name: "登録" }).click();
  await page.waitForURL(/[?&](ok|err)=/);
  return new URL(page.url()).searchParams;
}

/** 出勤管理「承認待ち」里按女孩名＋时段找一条，点承認（side: 勤務店として / 所属店として） */
export async function approveOnShifts(page: Page, shop: string, name: string, side?: "勤務店として" | "所属店として") {
  await page.goto(shiftsUrl(shop));
  let item = page.locator("li", { hasText: name }).filter({ has: page.getByRole("button", { name: "承認" }) });
  if (side) item = item.filter({ hasText: side });
  await item.first().getByRole("button", { name: "承認" }).click();
  await page.waitForURL(/[?&](ok|err)=/);
  return new URL(page.url()).searchParams;
}
