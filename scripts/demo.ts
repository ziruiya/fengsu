import { closePool, withTransaction } from "@/server/db";
import { seed, truncateAll, DEV_PASSWORD } from "@/server/seed";
import { assertDemoTarget, generateDemo } from "@/server/demo/generate";

/**
 * 演示/压测数据：清空 → 种子（原样）→ 追加演示数据。只灌开发库（见 assertDemoTarget）。
 * 可选环境变量：DEMO_CASTS_PER_SHOP（默认 12）、DEMO_DAYS_BACK（默认 21）、DEMO_DAYS_AHEAD（默认 7）、DEMO_SEED、
 * DEMO_HISTORY_BLOCKS（压测用：把过去 DAYS_BACK 天的已结束单整块复制到更早，复制几块；26×14≈一年）。
 */
async function main() {
  assertDemoTarget(process.env.DATABASE_URL);
  const num = (k: string) => (process.env[k] ? Number(process.env[k]) : undefined);
  const t0 = Date.now();
  const { base, stats } = await withTransaction(async (client) => {
    await truncateAll(client);
    const base = await seed(client);
    const stats = await generateDemo(client, base, {
      castsPerShop: num("DEMO_CASTS_PER_SHOP"),
      daysBack: num("DEMO_DAYS_BACK"),
      daysAhead: num("DEMO_DAYS_AHEAD"),
      seed: num("DEMO_SEED"),
      historyBlocks: num("DEMO_HISTORY_BLOCKS"),
    });
    return { base, stats };
  });
  console.log(`demo data loaded in ${((Date.now() - t0) / 1000).toFixed(1)}s (business date ${base.startDate})`);
  console.log(JSON.stringify(stats, null, 2));
  console.log(`logins (password: ${DEV_PASSWORD}): seed accounts + demo.cast.<shop><nn>`);
  await closePool();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
