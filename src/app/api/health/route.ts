import { connection } from "next/server";
import { query } from "@/server/db";
import { describeError, log } from "@/server/ops/log";

/**
 * 健康检查（负载均衡/外形监控用）。只回答「活着吗、库连得上吗、迁移到哪了」，不含任何业务数据或配置值。
 * 库不通返回 503。
 */
export async function GET() {
  await connection();
  const started = Date.now();
  try {
    const [row] = await query<{ last: string | null }>(`SELECT max(name) AS last FROM schema_migrations`);
    return Response.json(
      { status: "ok", db: "ok", dbLatencyMs: Date.now() - started, migration: row?.last ?? null, release: process.env.APP_RELEASE ?? null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    log("error", "health check failed", { error: describeError(err) });
    return Response.json({ status: "error", db: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
