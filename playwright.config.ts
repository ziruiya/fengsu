import { defineConfig, devices } from "@playwright/test";
import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";

/**
 * 端到端验收测试（计划书 §11 一期验收 9 条 + §15.6 応援验收 5 条 + 三端冒烟）。
 *
 * 前提：已 `npm run build`。测试会清空并重建 E2E_DATABASE_URL 指向的库（库名须含 e2e 或 test）。
 * 运行：npm run e2e
 */
if (existsSync(".env")) loadEnvFile(".env");

const PORT = Number(process.env.E2E_PORT ?? 3210);
const E2E_DATABASE_URL = process.env.E2E_DATABASE_URL ?? process.env.TEST_DATABASE_URL ?? "";
process.env.E2E_DATABASE_URL = E2E_DATABASE_URL;

export default defineConfig({
  testDir: "e2e",
  // 所有用例共用一次种子数据（各用例使用互不相交的女孩/时段），串行执行最稳
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    trace: "off",
    ...devices["Desktop Chrome"],
    ...(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : {}),
  },
  webServer: [
    {
      command: `npx next start -p ${PORT}`,
      url: `http://localhost:${PORT}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
      // 照片存本地临时目录（不连 S3），用例生成的是纯色虚构测试图
      // SITE_SHOP_SLUG は空で固定：開発 .env の単店指定を主サーバへ漏らさない（主サーバは多店モード）
      env: { DATABASE_URL: E2E_DATABASE_URL, NODE_ENV: "production", MEDIA_ROOT: "test-results/e2e-media", STORAGE_BUCKET: "", STORAGE_PUBLIC_BUCKET: "", SITE_SHOP_SLUG: "" },
    },
    {
      // 単店モード（SITE_SHOP_SLUG=komaki）専用サーバ：単店化 A 档の e2e（single-shop.spec.ts）が使う
      command: `npx next start -p ${PORT + 1}`,
      url: `http://localhost:${PORT + 1}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        DATABASE_URL: E2E_DATABASE_URL,
        NODE_ENV: "production",
        MEDIA_ROOT: "test-results/e2e-media",
        STORAGE_BUCKET: "",
        STORAGE_PUBLIC_BUCKET: "",
        SITE_SHOP_SLUG: "komaki",
      },
    },
  ],
});
