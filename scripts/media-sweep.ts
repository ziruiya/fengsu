import { closePool } from "@/server/db";
import { sweepMedia } from "@/server/content/submissions";

/** 媒体兜底清扫：删除存储里没有「未作废」媒体行对应的文件（1 小时内新写的跳过）。建议每小时跑一次。 */
async function main() {
  const r = await sweepMedia();
  // 只输出个数与存储键（键是随机值，不含个人信息）
  console.log(`media sweep: scanned ${r.scanned}, deleted ${r.deleted.length}`);
  await closePool();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
