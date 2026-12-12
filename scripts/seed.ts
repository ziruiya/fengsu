import { closePool, withTransaction } from "@/server/db";
import { DEV_PASSWORD, seed, truncateAll } from "@/server/seed";

async function main() {
  // 防呆：生产环境绝不跑种子（种子会清空全部业务表）
  if (process.env.NODE_ENV === "production" || process.env.APP_ENV === "production") {
    console.error("refusing to seed: production environment");
    process.exit(1);
  }

  const result = await withTransaction(async (client) => {
    await truncateAll(client);
    return seed(client);
  });
  console.log(`seeded 3 pilot shops from business date ${result.startDate}`);
  console.log(`logins (password: ${DEV_PASSWORD}): ${Object.keys(result.userIds).join(", ")}`);
  await closePool();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
