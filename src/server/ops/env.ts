import { z } from "zod";

/**
 * 三套环境（development / test / production）的配置校验（docs/operations.md §环境）。
 * APP_ENV 决定是哪套；NODE_ENV 只管 Next.js 的构建模式（staging 也是 NODE_ENV=production）。
 * 生产缺关键配置时启动即失败（instrumentation.ts 调用），而不是带病运行。
 */

export const APP_ENVS = ["development", "test", "staging", "production"] as const;
export type AppEnv = (typeof APP_ENVS)[number];

const pgUrl = z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL");
const flag = z.enum(["true", "false", ""]).optional();

const base = z.object({
  APP_ENV: z.enum(APP_ENVS).default("development"),
  DATABASE_URL: pgUrl,
  APP_BASE_URL: z.string().optional(),
  MEDIA_ROOT: z.string().optional(),
  STORAGE_ENDPOINT: z.string().optional(),
  STORAGE_BUCKET: z.string().optional(),
  STORAGE_PUBLIC_BUCKET: z.string().optional(),
  STORAGE_REGION: z.string().optional(),
  STORAGE_FORCE_PATH_STYLE: flag,
  SITE_INDEXABLE: flag,
  TRUSTED_PROXY_HOPS: z.string().regex(/^\d*$/).optional(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", ""]).optional(),
  ERROR_WEBHOOK_URL: z.union([z.literal(""), z.url({ protocol: /^https$/ })]).optional(),
  BACKUP_DIR: z.string().optional(),
});

export type EnvIssue = { key: string; message: string };

export function checkEnv(env: Record<string, string | undefined> = process.env): { appEnv: AppEnv; issues: EnvIssue[] } {
  const parsed = base.safeParse(env);
  const issues: EnvIssue[] = [];
  if (!parsed.success) {
    for (const i of parsed.error.issues) issues.push({ key: String(i.path[0] ?? "?"), message: i.message });
    const appEnv = (APP_ENVS as readonly string[]).includes(env.APP_ENV ?? "") ? (env.APP_ENV as AppEnv) : "development";
    return { appEnv, issues };
  }
  const e = parsed.data;
  const deployed = e.APP_ENV === "production" || e.APP_ENV === "staging";
  if (deployed) {
    if (!e.APP_BASE_URL || !/^https:\/\/[^/]+/.test(e.APP_BASE_URL)) {
      issues.push({ key: "APP_BASE_URL", message: "deployed environments need an https:// base URL" });
    }
    if (/localhost|127\.0\.0\.1|fengsu:fengsu@/.test(e.DATABASE_URL)) {
      issues.push({ key: "DATABASE_URL", message: "points at a local/dev database or uses the dev password" });
    }
    if (!/sslmode=(require|verify-ca|verify-full)/.test(e.DATABASE_URL) && !/@[^/]*\.internal|@\/|host=\//.test(e.DATABASE_URL)) {
      issues.push({ key: "DATABASE_URL", message: "add sslmode=require (or verify-full) for a managed database" });
    }
    if (!e.MEDIA_ROOT && !e.STORAGE_BUCKET) {
      issues.push({ key: "STORAGE_BUCKET", message: "set STORAGE_BUCKET (S3) or MEDIA_ROOT (persistent volume)" });
    }
    if (e.STORAGE_BUCKET && env.STORAGE_ACCESS_KEY) {
      issues.push({ key: "STORAGE_ACCESS_KEY", message: "use the ECS task role on AWS; static keys are for local S3-compatible services only" });
    }
    for (const k of ["TEST_DATABASE_URL", "E2E_DATABASE_URL"]) {
      if (env[k]) issues.push({ key: k, message: "must not be set outside development/test (tests DROP that database)" });
    }
  }
  // 单店化 B-3：本站由 DB 中唯一 is_public 店解析（shops.ts getSiteShop），不再用环境变量指定店铺。
  if (e.APP_ENV === "staging" && e.SITE_INDEXABLE === "true") {
    issues.push({ key: "SITE_INDEXABLE", message: "staging must never be indexable" });
  }
  if (e.APP_ENV === "test" && !/test/i.test(e.DATABASE_URL.split("/").pop() ?? "")) {
    issues.push({ key: "DATABASE_URL", message: "test environment database name must contain 'test'" });
  }
  return { appEnv: e.APP_ENV, issues };
}

export function isDeployedEnv(env: Record<string, string | undefined> = process.env): boolean {
  return env.APP_ENV === "production" || env.APP_ENV === "staging";
}
