/**
 * 负载测试（开发库，先跑 npm run db:demo）。直接调用服务端模块，测的是数据库路径的真实开销（不经 Next 缓存）。
 *
 *   1. 高峰同时预约：
 *      a) 抢同一格：N 个客人同一瞬间抢同一女孩同一时段 → 必须恰好 1 单成功，其余「slot_taken」；
 *      b) 分散下单：M 个客人以并发 C 往各演示女孩未来空档下网上仮予約，统计延迟与成功率；
 *      结束后核对：同一人有效占用区间两两不重叠。
 *   2. 时间表与后台查询：客人端店铺时间表、女孩个人页时间表、台账、日报、收款汇总、バック明细，混合并发。
 *   3. 慢查询：若库里装了 pg_stat_statements，开跑前清零，结束后按平均耗时列出前几名。
 *
 * 会改开发库：临时把三店的店员值班时段放宽到全天（网上仮予約需要有人回电），结束后恢复；
 * 压测建的仮予約结束时以「店舗都合キャンセル（負荷テスト）」收尾，不留在台账待办里。想要干净的演示数据就再跑一次 db:demo。
 *
 * 用法：npm run loadtest [-- --guests 400 --concurrency 40 --reads 600]
 */
import { randomBytes } from "node:crypto";
import { assertDemoTarget } from "@/server/demo/generate";
import { closePool, query, withTransaction } from "@/server/db";
import { BookingError, createHold, setActor } from "@/server/booking/kernel";
import { createPriceQuote } from "@/server/pricing/repo";
import { getShopById } from "@/server/shops";
import { getCastDaySegments, getShopDayTimetable } from "@/server/guest/timetable";
import { getLedger, shopScope } from "@/server/admin/ledger";
import { getDailyReport } from "@/server/admin/reports";
import { getPaymentSummary } from "@/server/settlement/payments";
import { listCastBackSummary } from "@/server/settlement/backs";
import { loadUserById } from "@/server/users";
import { addDays, businessDateOf, fromBusinessMinutes } from "@/lib/time/tokyo";

const arg = (name: string, dflt: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : dflt;
};
const GUESTS = arg("guests", 300);
const CONCURRENCY = arg("concurrency", 30);
const RACERS = arg("racers", 50);
const READS = arg("reads", 600);

const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const fmt = (xs: number[]) =>
  `n=${xs.length} p50=${pct(xs, 50).toFixed(1)}ms p95=${pct(xs, 95).toFixed(1)}ms max=${Math.max(0, ...xs).toFixed(1)}ms`;

async function pool<T>(items: T[], c: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(c, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

type Slot = { shopId: string; castId: string; start: Date; courseId: string; minutes: number };

async function main() {
  assertDemoTarget(process.env.DATABASE_URL);
  const now = new Date();
  const today = businessDateOf(now);
  const loadtestPhone = (n: number) => `000999${String(n).padStart(5, "0")}`;

  const hasPgss =
    (await query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_extension WHERE extname = 'pg_stat_statements'`))[0].n > 0;
  if (hasPgss) await query(`SELECT pg_stat_statements_reset()`);

  const saved = await query<{ shop_id: string; f: number | null; t: number | null }>(
    `SELECT shop_id, staffed_from_minute AS f, staffed_to_minute AS t FROM booking_shop_settings`,
  );
  await query(`UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800`);
  const created: string[] = [];

  try {
    // ── 候选空档：演示女孩未来 1〜6 天的班次内，以最短コース切格 ──
    // 已有预约占着的格子（含前后缓冲）先排除，剩下的才是真空档
    const rows = await query<{ shop_id: string; cast_id: string; start: Date; course_id: string; minutes: number }>(
      `SELECT sh.shop_id, sh.cast_id, g.t AS start, co.id AS course_id, co.minutes
         FROM shifts sh JOIN casts c ON c.id = sh.cast_id
         JOIN booking_shop_settings st ON st.shop_id = sh.shop_id
         JOIN LATERAL (SELECT id, minutes FROM courses WHERE shop_id = sh.shop_id ORDER BY minutes LIMIT 1) co ON true
         CROSS JOIN LATERAL generate_series(lower(sh.period), upper(sh.period) - make_interval(mins => co.minutes),
                                            interval '30 minutes') AS g(t)
        WHERE sh.status = 'confirmed' AND c.sort >= 100
          AND lower(sh.period) >= $1 AND lower(sh.period) < $2
          AND NOT EXISTS (
            SELECT 1 FROM bookings b
             WHERE b.cast_id = sh.cast_id AND booking_status_occupies(b.status)
               AND b.occupied && tstzrange(g.t - make_interval(mins => st.pre_buffer_minutes),
                                           g.t + make_interval(mins => co.minutes + st.post_buffer_minutes), '[)'))`,
      [fromBusinessMinutes(addDays(today, 1), 0), fromBusinessMinutes(addDays(today, 7), 0)],
    );
    const slots: Slot[] = rows.map((x) => ({
      shopId: x.shop_id,
      castId: x.cast_id,
      start: x.start,
      courseId: x.course_id,
      minutes: x.minutes,
    }));
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    console.log(`candidate slots: ${slots.length}`);

    let phoneNo = 0;
    const attempt = async (s: Slot) => {
      const t0 = performance.now();
      try {
        const id = await withTransaction(async (c) => {
          await setActor(c, { id: null, role: "guest", source: "web" });
          const q = await createPriceQuote(c, s.shopId, {
            startAt: s.start,
            courseId: s.courseId,
            nomination: "net",
            castId: s.castId,
          });
          const h = await createHold(c, {
            shopId: s.shopId,
            castId: s.castId,
            startsAt: s.start,
            endsAt: new Date(s.start.getTime() + s.minutes * 60_000),
            channel: "web",
            phone: loadtestPhone(++phoneNo),
            priceQuoteId: q.id,
            idempotencyKey: `loadtest-${randomBytes(8).toString("hex")}`,
          });
          return h.bookingId;
        });
        created.push(id);
        return { ok: true as const, ms: performance.now() - t0 };
      } catch (e) {
        return { ok: false as const, ms: performance.now() - t0, code: e instanceof BookingError ? e.code : String(e) };
      }
    };

    // 1a. 抢同一格
    const hot = slots.pop()!;
    const raceResults = await Promise.all(Array.from({ length: RACERS }, () => attempt(hot)));
    const raceOk = raceResults.filter((r) => r.ok).length;
    const raceCodes = new Map<string, number>();
    for (const r of raceResults) if (!r.ok) raceCodes.set(r.code, (raceCodes.get(r.code) ?? 0) + 1);
    console.log(`\n[1a] ${RACERS} guests race for one slot: ok=${raceOk} ${JSON.stringify(Object.fromEntries(raceCodes))}`);
    console.log(`     ${fmt(raceResults.map((r) => r.ms))}`);
    if (raceOk !== 1) throw new Error(`race: expected exactly 1 success, got ${raceOk}`);

    // 1b. 分散下单
    const targets = slots.slice(0, GUESTS);
    const lat: number[] = [];
    const codes = new Map<string, number>();
    let ok = 0;
    const t0 = performance.now();
    await pool(targets, CONCURRENCY, async (s) => {
      const r = await attempt(s);
      lat.push(r.ms);
      if (r.ok) ok++;
      else codes.set(r.code, (codes.get(r.code) ?? 0) + 1);
    });
    const secs = (performance.now() - t0) / 1000;
    console.log(`\n[1b] ${targets.length} web holds, concurrency ${CONCURRENCY}: ok=${ok} rejected=${JSON.stringify(Object.fromEntries(codes))}`);
    console.log(`     ${fmt(lat)}  throughput=${(targets.length / secs).toFixed(0)}/s`);

    const [{ n: overlaps }] = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM bookings a JOIN bookings b
         ON a.cast_id = b.cast_id AND a.id < b.id AND a.occupied && b.occupied
        WHERE booking_status_occupies(a.status) AND booking_status_occupies(b.status)`,
    );
    console.log(`     overlapping live bookings for the same cast: ${overlaps}`);
    if (overlaps !== 0) throw new Error("overlap detected");

    // 2. 时间表与后台查询
    const shops = (await query<{ id: string }>(`SELECT id FROM shops ORDER BY slug`)).map((x) => x.id);
    const shopRows = await Promise.all(shops.map((id) => getShopById(id)));
    const demoCasts = (await query<{ id: string }>(`SELECT id FROM casts WHERE sort >= 100`)).map((x) => x.id);
    const hq = (await loadUserById((await query<{ id: string }>(`SELECT id FROM users WHERE login_id = 'hq'`))[0].id))!;
    const finance = (await loadUserById((await query<{ id: string }>(`SELECT id FROM users WHERE login_id = 'finance'`))[0].id))!;
    const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
    const kinds: Record<string, () => Promise<unknown>> = {
      shopTimetable: () => getShopDayTimetable(pick(shopRows)!, addDays(today, Math.floor(Math.random() * 7)), now),
      castTimetable: () => getCastDaySegments(pick(demoCasts), addDays(today, Math.floor(Math.random() * 7)), now),
      ledger: () => getLedger(hq, shopScope(pick(shopRows)!), addDays(today, Math.floor(Math.random() * 3))),
      dailyReport: () => getDailyReport(hq, shopScope(pick(shopRows)!), addDays(today, -1 - Math.floor(Math.random() * 20))),
      paymentSummary: () => getPaymentSummary(hq, shopScope(pick(shopRows)!), addDays(today, -1 - Math.floor(Math.random() * 20))),
      backSummary: () => listCastBackSummary(finance, pick(shopRows)!.id, addDays(today, -20), today),
    };
    const weights: [string, number][] = [
      ["shopTimetable", 35],
      ["castTimetable", 35],
      ["ledger", 12],
      ["dailyReport", 8],
      ["paymentSummary", 5],
      ["backSummary", 5],
    ];
    const plan = Array.from({ length: READS }, () => {
      let x = Math.random() * 100;
      for (const [k, w] of weights) if ((x -= w) < 0) return k;
      return "shopTimetable";
    });
    const byKind = new Map<string, number[]>();
    const r0 = performance.now();
    await pool(plan, CONCURRENCY, async (k) => {
      const t = performance.now();
      await kinds[k]();
      byKind.set(k, [...(byKind.get(k) ?? []), performance.now() - t]);
    });
    console.log(`\n[2] ${READS} mixed reads, concurrency ${CONCURRENCY}: ${(READS / ((performance.now() - r0) / 1000)).toFixed(0)}/s`);
    for (const [k] of weights) console.log(`     ${k.padEnd(15)} ${fmt(byKind.get(k) ?? [])}`);

    // 3. 慢查询
    if (hasPgss) {
      const top = await query<{ calls: number; mean: number; total: number; q: string }>(
        `SELECT calls::int, round(mean_exec_time::numeric, 2)::float AS mean, round(total_exec_time::numeric, 0)::float AS total,
                regexp_replace(left(query, 160), '\\s+', ' ', 'g') AS q
           FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
          ORDER BY total_exec_time DESC LIMIT 12`,
      );
      console.log(`\n[3] top statements by total time (pg_stat_statements):`);
      for (const t of top) console.log(`     ${String(t.total).padStart(6)}ms total  ${String(t.mean).padStart(7)}ms avg  ×${t.calls}  ${t.q}`);
    } else {
      console.log(`\n[3] pg_stat_statements not installed: skipped slow-query ranking`);
    }
  } finally {
    // 收尾：压测仮予約取消、值班时段复原
    if (created.length) {
      await withTransaction(async (c) => {
        await setActor(c, { id: null, role: "system", source: "system" });
        await c.query(
          `UPDATE bookings SET status = 'cancelled_by_store'
            WHERE id = ANY($1::uuid[]) AND status IN ('hold_awaiting_call', 'calling')`,
          [created],
        );
      });
    }
    for (const s of saved) {
      await query(`UPDATE booking_shop_settings SET staffed_from_minute = $2, staffed_to_minute = $3 WHERE shop_id = $1`, [
        s.shop_id,
        s.f,
        s.t,
      ]);
    }
    await closePool();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
