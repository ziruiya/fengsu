import { writeFileSync } from "node:fs";
import { Pool } from "pg";
import { migrate } from "@/server/migrate";
import { seed } from "@/server/seed";
import { applyScenario, dbUrl, STATE_FILE } from "./fixtures";

/** 清空 E2E 库 → 迁移 → 试点三店种子 → 用例场景班次；把 id 映射写到 e2e/.state.json 供用例读取。 */
export default async function globalSetup() {
  const pool = new Pool({ connectionString: dbUrl(), max: 2, options: "-c TimeZone=Asia/Tokyo" });
  try {
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await migrate(pool);
    const c = await pool.connect();
    let seeded;
    try {
      await c.query("BEGIN");
      seeded = await seed(c);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    const state = await applyScenario(pool, seeded);
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } finally {
    await pool.end();
  }
}
