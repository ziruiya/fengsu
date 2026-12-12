import { Pool, type PoolClient, type QueryResultRow } from "pg";

/**
 * PostgreSQL 连接。全进程共享一个 Pool（开发热重载时挂在 globalThis 上避免泄漏）。
 * 会话时区固定为 Asia/Tokyo，便于 SQL 里直接按营业日计算；应用层传入/取出的仍是绝对时刻。
 */
const globalForPool = globalThis as unknown as { __fengsuPool?: Pool };

export function getPool(): Pool {
  if (!globalForPool.__fengsuPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    const pool = new Pool({ connectionString, max: 10, options: "-c TimeZone=Asia/Tokyo" });
    globalForPool.__fengsuPool = pool;
  }
  return globalForPool.__fengsuPool;
}

export async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await getPool().query<T>(text, params);
  return res.rows;
}

/** 事务包装：预约占位等写操作必须走这里，失败自动回滚。 */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (globalForPool.__fengsuPool) {
    await globalForPool.__fengsuPool.end();
    globalForPool.__fengsuPool = undefined;
  }
}
