import { expect, test } from "@playwright/test";
import { closeDb, enterSite, sql, state } from "./helpers";

test.afterAll(closeDb);

test("公开入口、条款与分步注册可用，注册后显示零积分和预约记录", async ({ page }) => {
  await page.goto("/member/login");
  await enterSite(page);
  for (const region of [page.locator("header"), page.locator("footer"), page.locator("main")]) {
    await expect(region.getByRole("link", { name: "会員登録", exact: true })).toHaveAttribute("href", "/member/register");
  }
  await page.locator("header").getByRole("link", { name: "会員登録", exact: true }).click();
  await expect(page.locator("main").getByRole("link", { name: "会員ログイン" })).toHaveAttribute("href", "/member/login");
  const progress = page.getByRole("list", { name: "登録の進み具合" });
  await expect(progress.getByRole("listitem")).toHaveCount(5);
  const currentStep = progress.locator('[aria-current="step"]');
  await expect(currentStep).toHaveText("特典と規約");
  await expect(page.getByRole("heading", { name: "入会費・年会費無料" })).toBeVisible();
  await expect(page.getByText("ポイントが貯まる・使える")).toBeVisible();
  for (const [name, path] of [["利用規約", "terms"], ["個人情報の取り扱い", "privacy"]]) {
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("href", `/member/${path}`);
  }
  await page.getByRole("button", { name: "同意して登録へ進む" }).click();
  await expect(currentStep).toHaveText("電話番号");
  // ページ内には会員ログインのフォームも同居する（電話番号・パスワード欄が重複）ため、登録フォームに絞る
  const regForm = page.locator("form", { has: page.getByRole("button", { name: "次へ" }) });
  await expect(page.getByText("パスワード方式で登録します。")).toBeVisible();
  await regForm.getByLabel("電話番号").fill("09070005678");
  await page.getByRole("button", { name: "次へ" }).click();
  await expect(currentStep).toHaveText("基本情報");
  await regForm.getByLabel("パスワード").fill("member-test-password");
  await regForm.getByLabel("お名前").fill("テスト会員");
  await page.getByRole("button", { name: "次へ" }).click();
  await expect(currentStep).toHaveText("確認画面");
  await expect(page.getByText("••••••••")).toBeVisible();
  await expect(page.getByText("member-test-password")).toHaveCount(0);
  await page.getByRole("button", { name: "電話番号に戻る" }).click();
  await expect(regForm.getByLabel("電話番号")).toHaveValue("09070005678");
  await page.getByRole("button", { name: "次へ" }).click();
  await expect(regForm.getByLabel("お名前")).toHaveValue("テスト会員");
  await page.getByRole("button", { name: "次へ" }).click();
  expect(await sql("SELECT id FROM members WHERE phone = $1", ["09070005678"])).toEqual([]);
  await page.getByRole("button", { name: "登録する", exact: true }).click();
  await expect(page).toHaveURL(/\/member$/);
  await expect(page.getByText("利用可能ポイント 0 pt")).toBeVisible();
  await expect(page.getByRole("heading", { name: "私の予約" })).toBeVisible();
  await expect(page.getByText("登録された予約はありません。")).toBeVisible();
});

test("SMS 必須の法人では電話番号の段階で登録を止める", async ({ page }) => {
  const { corporationId } = state();
  await sql("INSERT INTO corporation_member_settings (corporation_id, sms_verification_required) VALUES ($1, true)", [corporationId]);
  try {
    await page.goto("/member/register");
    await enterSite(page);
    await page.getByRole("button", { name: "同意して登録へ進む" }).click();
    await expect(page.locator("main").getByRole("alert").first()).toHaveText("現在このチェーンではSMS認証を利用できないため、会員登録を受け付けていません。");
    await expect(page.getByRole("button", { name: "次へ" })).toBeDisabled();
    const regForm = page.locator("form", { has: page.getByRole("button", { name: "次へ" }) });
    await expect(regForm.getByLabel("パスワード")).toHaveCount(0);
  } finally {
    await sql("DELETE FROM corporation_member_settings WHERE corporation_id = $1", [corporationId]);
  }
});
