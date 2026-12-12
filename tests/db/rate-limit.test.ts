import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { query, closePool } from "@/server/db";
import { clearHits, isLimited, recordHit, type RateLimitRule } from "@/server/security/rate-limit";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/** 通用限流（0013）：窗口内计数、按 bucket+key 隔离、key 不落明文、null 来源不限 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("rate_limit_hits", () => {
  const rule: RateLimitRule = { bucket: "login_account", max: 3, windowSeconds: 900 };
  beforeAll(async () => {
    await resetTestDatabase(new Date());
  });
  afterAll(closePool);

  it("达到上限即限流，其他 key 不受影响；清除后恢复", async () => {
    for (let i = 0; i < 3; i++) {
      expect(await isLimited(rule, "hq")).toBe(false);
      await recordHit(rule, "hq");
    }
    expect(await isLimited(rule, "hq")).toBe(true);
    expect(await isLimited(rule, "komaki.staff")).toBe(false);
    expect(await isLimited({ ...rule, bucket: "login_client" }, "hq")).toBe(false);
    await clearHits(rule, "hq");
    expect(await isLimited(rule, "hq")).toBe(false);
  });

  it("窗口外的记录不计；来源未知（null）不限流；库里不存明文", async () => {
    await recordHit(rule, "old");
    await query(`UPDATE rate_limit_hits SET at = at - interval '1 hour'`);
    await recordHit(rule, "old");
    await recordHit(rule, "old");
    expect(await isLimited(rule, "old")).toBe(false);
    await recordHit(rule, null);
    expect(await isLimited(rule, null)).toBe(false);
    const rows = await query<{ k: string }>(`SELECT encode(key, 'escape') AS k FROM rate_limit_hits`);
    expect(rows.some((r) => r.k.includes("old"))).toBe(false);
  });
});
