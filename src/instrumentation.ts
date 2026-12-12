import type { Instrumentation } from "next";

/**
 * 服务器启动与错误上报的接入点（docs/operations.md §4）。
 *   - register：Node 运行时启动时校验环境变量；预发/生产缺关键配置直接拒绝启动。
 *   - onRequestError：渲染、Route Handler、Server Action 里未处理的错误统一走 reportError
 *     （脱敏后的 JSON 日志；设了 ERROR_WEBHOOK_URL 才外发）。只记路径，不记查询串与请求头。
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { checkEnv, isDeployedEnv } = await import("@/server/ops/env");
  const { log } = await import("@/server/ops/log");
  const { appEnv, issues } = checkEnv();
  for (const i of issues) log(isDeployedEnv() ? "error" : "warn", `env: ${i.key} ${i.message}`, { key: i.key });
  if (issues.length && isDeployedEnv() && process.env.SKIP_ENV_CHECK !== "1") {
    throw new Error(`refusing to start (${appEnv}): ${issues.map((i) => i.key).join(", ")} misconfigured`);
  }
  log("info", "server starting", { appEnv, release: process.env.APP_RELEASE ?? null });
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { pathOnly, reportError } = await import("@/server/ops/log");
  await reportError(err, {
    path: pathOnly(request.path),
    method: request.method,
    routeType: context.routeType,
    routePath: context.routePath,
  });
};
