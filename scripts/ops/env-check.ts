import { checkEnv } from "@/server/ops/env";

/** 部署前/启动前检查环境变量：npm run env:check。有问题退出码 1，只输出键名与原因，不输出值。 */
const { appEnv, issues } = checkEnv();
if (issues.length === 0) {
  console.log(`env ok (${appEnv})`);
} else {
  for (const i of issues) console.error(`✗ ${i.key}: ${i.message}`);
  console.error(`${issues.length} problem(s) for APP_ENV=${appEnv}`);
  process.exit(1);
}
