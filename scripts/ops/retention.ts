import { closePool } from "@/server/db";
import { runRetention } from "@/server/ops/retention";
import { log, reportError } from "@/server/ops/log";

/** 个人信息保存期限的定期处理（建议每天 04:00 JST 一次）。只输出件数。 */
async function main() {
  const r = await runRetention();
  log("info", "retention run", { ...r });
  await closePool();
}

main().catch(async (err) => {
  await reportError(err, { job: "retention" });
  process.exit(1);
});
