import { Pool } from "pg";
import { migrate } from "@/server/migrate";
import { seed, type SeedResult } from "@/server/seed";

/**
 * 集成测试用：把 TEST_DATABASE_URL 指向的库清成空 schema → 迁移 → 种子。
 * 绝不允许指向开发库以外的「看起来像生产」的库：库名必须含 test。
 */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

export async function resetTestDatabase(now = new Date()): Promise<SeedResult> {
  if (!TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is not set");
  if (!/test/i.test(new URL(TEST_DATABASE_URL).pathname)) {
    throw new Error("TEST_DATABASE_URL must point to a database whose name contains 'test'");
  }
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  const admin = new Pool({ connectionString: TEST_DATABASE_URL, max: 1 });
  try {
    await admin.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await migrate(admin);
    const client = await admin.connect();
    try {
      await client.query("BEGIN");
      const result = await seed(client, now);
      await client.query("COMMIT");
      return result;
    } finally {
      client.release();
    }
  } finally {
    await admin.end();
  }
}
