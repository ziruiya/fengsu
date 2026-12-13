import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import { createPriceQuote } from "@/server/pricing/repo";
import type { NominationCode } from "@/server/pricing/engine";
import { hashPassword } from "@/server/password";
import { DEFAULT_CONTRACT_RULES, DEV_PASSWORD, type SeedResult } from "@/server/seed";

/**
 * 演示 / 压测用的虚构数据（全部虚构，不含任何真实客户信息）。
 *
 * 在 seed() 之上**追加**，种子本身一行不改：
 *   - 种子的三店、账号、10 名女孩及其未来 7 天班次原样保留（端到端验收依赖它们）；
 *   - 新增的「演示女孩」登录名一律 demo.cast.*；过去 N 周与未来几天的班次、预约、完成、收款
 *     只挂在演示女孩身上，种子女孩的时间段一单都不占。
 *
 * 写入走与正式业务相同的数据库约束与触发器：预约先以「仮予約」插入、再按合法状态迁移逐步推进
 * （状态守卫、报价一致性、同人不重叠排他约束、完成时自动计提バック、收款守卫都照常生效）。
 * 只有「过去的时间」绕过了建单函数里「不能早于现在」的检查——那是给真实下单用的。
 * 状态事件（booking_events）的时间戳是灌数据当时的时间，演示足够，不用于审计口径。
 *
 * 电话号码一律 000 开头的不可拨号码；客人名「デモ客」+ 编号或空。
 */

export type DemoOptions = {
  /** 每店新增的演示女孩数（默认 12 → 三店共 36 人，加种子 10 人） */
  castsPerShop?: number;
  /** 从今天往前几天的历史（默认 21；种子价格簿从 30 天前生效、下单最早在开始前 3 天，故上限 26） */
  daysBack?: number;
  /** 从今天往后几天（默认 7） */
  daysAhead?: number;
  /**
   * 压测用：把「过去 daysBack 天（不含今天）」的已结束单整块复制到更早的时间，复制 N 块
   * （例：daysBack 26 × 14 块 ≈ 一年）。只复制预约・报价快照・收款，走同样的状态迁移与触发器。
   */
  historyBlocks?: number;
  /** 随机种子：同一种子 + 同一天 → 同样的数据形状 */
  seed?: number;
  now?: Date;
};

export type DemoStats = {
  casts: number;
  ouenCasts: number;
  shifts: number;
  ouenShifts: number;
  bookings: number;
  byStatus: Record<string, number>;
  byChannel: Record<string, number>;
  payments: number;
};

/** 演示女孩的源氏名（虚构，避开种子里的名字） */
const NAMES = [
  "ゆな", "まりあ", "えま", "ここな", "りお", "あいり", "かのん", "しずく", "つむぎ", "のあ",
  "ひかり", "ふうか", "みく", "もえ", "やよい", "らん", "るな", "れいな", "わかな", "あんな",
  "いろは", "うた", "えりか", "かすみ", "きらら", "くるみ", "こはる", "さら", "しおり", "すず",
  "せな", "そら", "ちひろ", "なぎさ", "にこ", "ねね", "はるか", "ほのか", "まどか", "みずき",
  "ゆめ", "らら", "りさ", "れん", "あすか", "かれん", "ちなつ", "まひろ", "みれい", "ゆうか",
];

/** 中日成对的虚构文案（中文不得为空，0010 的 fs_zh_ok） */
const CATCH: [string, string][] = [
  ["笑顔が自慢の癒し系（デモ）", "以笑容为傲的治愈系（演示）"],
  ["おっとり聞き上手（デモ）", "温柔又善于倾听（演示）"],
  ["明るく元気な新人（デモ）", "开朗有活力的新人（演示）"],
  ["落ち着いた大人の雰囲気（デモ）", "沉稳成熟的气质（演示）"],
  ["会話が楽しいと評判（デモ）", "公认聊天很愉快（演示）"],
  ["丁寧な接客が人気（デモ）", "细致周到的接待很受欢迎（演示）"],
];
const SHOP_COMMENT: [string, string][] = [
  ["店長おすすめのデモ用キャストです。", "店长推荐的演示用女孩。"],
  ["リピーターの多いデモ用キャストです。", "回头客很多的演示用女孩。"],
  ["初めての方にも安心のデモ用キャストです。", "初次光临也可以放心的演示用女孩。"],
];
const APPEAL: [string, string][] = [
  ["ゆっくりお話ししましょう（デモ）。", "让我们慢慢聊吧（演示）。"],
  ["お会いできるのを楽しみにしています（デモ）。", "期待与您见面（演示）。"],
];

/** 每店班次模板（30 小时制），与种子同一营业时间内 */
const PATTERNS: Record<string, { start: string; end: string }[]> = {
  komaki: [
    { start: "10:00", end: "16:00" },
    { start: "12:00", end: "20:00" },
    { start: "16:00", end: "24:00" },
  ],
  gifu: [
    { start: "11:00", end: "17:00" },
    { start: "13:00", end: "21:00" },
    { start: "17:00", end: "25:00" },
  ],
  nagoya: [
    { start: "12:00", end: "18:00" },
    { start: "15:00", end: "23:00" },
    { start: "20:00", end: "29:00" },
  ],
};
/** 应援去向：小牧↔名古屋、岐阜→名古屋 */
const OUEN_TO: Record<string, string> = { komaki: "nagoya", gifu: "nagoya", nagoya: "komaki" };

/** mulberry32：可复现的伪随机 */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    chance: (p: number) => next() < p,
    pick: <T,>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)],
    weighted: <T,>(xs: readonly [T, number][]) => {
      const total = xs.reduce((s, [, w]) => s + w, 0);
      let r = next() * total;
      for (const [x, w] of xs) {
        r -= w;
        if (r < 0) return x;
      }
      return xs[xs.length - 1][0];
    },
  };
}

const MIN = 60_000;

/** 只允许灌入开发库：生产环境、或库名含 test / e2e 的库一律拒绝（那些库只跑 seed()） */
export function assertDemoTarget(
  databaseUrl: string | undefined,
  env: Record<string, string | undefined> = process.env,
): void {
  if (env.NODE_ENV === "production" || env.APP_ENV === "production") {
    throw new Error("refusing to load demo data: production environment");
  }
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  const db = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (/test|e2e|prod/i.test(db)) {
    throw new Error(`refusing to load demo data into database "${db}" (test/e2e/prod databases use seed() only)`);
  }
}

export async function generateDemo(client: PoolClient, base: SeedResult, opts: DemoOptions = {}): Promise<DemoStats> {
  const castsPerShop = opts.castsPerShop ?? 12;
  const daysBack = Math.min(opts.daysBack ?? 21, 26);
  const daysAhead = opts.daysAhead ?? 7;
  const now = opts.now ?? new Date();
  const r = rng(opts.seed ?? 20261212);
  const venues = rng((opts.seed ?? 20261212) ^ 0x56454e55);
  const passwordHash = await hashPassword(DEV_PASSWORD);
  const slugs = Object.keys(base.shopIds);

  const stats: DemoStats = { casts: 0, ouenCasts: 0, shifts: 0, ouenShifts: 0, bookings: 0, byStatus: {}, byChannel: {}, payments: 0 };
  const bump = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);

  // ── 店铺参数 ──
  type ShopInfo = {
    id: string;
    pre: number;
    post: number;
    prep: number;
    courses: { id: string; minutes: number }[];
    options: string[];
    staffId: string;
    managerId: string;
  };
  const shops: Record<string, ShopInfo> = {};
  for (const slug of slugs) {
    const id = base.shopIds[slug];
    const [st] = (
      await client.query<{ pre: number; post: number; prep: number }>(
        `SELECT pre_buffer_minutes AS pre, post_buffer_minutes AS post, min_prep_minutes AS prep
           FROM booking_shop_settings WHERE shop_id = $1`,
        [id],
      )
    ).rows;
    const courses = (
      await client.query<{ id: string; minutes: number }>(`SELECT id, minutes FROM courses WHERE shop_id = $1 ORDER BY minutes`, [id])
    ).rows;
    const options = (await client.query<{ id: string }>(`SELECT id FROM options WHERE shop_id = $1`, [id])).rows.map((x) => x.id);
    shops[slug] = { id, ...st, courses, options, staffId: base.userIds[`${slug}.staff`], managerId: base.userIds[`${slug}.manager`] };
  }

  // ── 演示女孩 ──
  type DemoCast = { id: string; home: string; ouen: boolean; userId: string };
  const casts: DemoCast[] = [];
  const historyBlocks = Math.max(0, Math.floor(opts.historyBlocks ?? 0));
  const contractFrom = fromBusinessMinutes(addDays(base.startDate, -(daysBack * (historyBlocks + 1) + 5)), 0);
  let nameIdx = 0;
  for (const slug of slugs) {
    for (let i = 0; i < castsPerShop; i++) {
      const n = nameIdx++;
      const stageName = NAMES[n % NAMES.length] + (n >= NAMES.length ? String(Math.floor(n / NAMES.length) + 1) : "");
      const [cj, cz] = r.pick(CATCH);
      const [sj, sz] = r.pick(SHOP_COMMENT);
      const [aj, az] = r.chance(0.6) ? r.pick(APPEAL) : [null, null];
      const bust = r.int(78, 92);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO casts (corporation_id, legal_name, home_shop_id, stage_name, age, height_cm, catch_copy, catch_copy_zh,
                            profile_public, sort, bust_cm, cup, waist_cm, hip_cm, shop_comment, shop_comment_zh,
                            appeal_comment, appeal_comment_zh)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
        [
          base.corporationId,
          `架空 デモ${String(n + 1).padStart(3, "0")}`,
          base.shopIds[slug],
          stageName,
          r.int(20, 32),
          r.int(148, 170),
          cj,
          cz,
          100 + i,
          bust,
          "BCDEF"[Math.min(4, Math.max(0, Math.floor((bust - 78) / 3)))],
          r.int(52, 60),
          r.int(78, 92),
          sj,
          sz,
          aj,
          az,
        ],
      );
      const castId = rows[0].id;
      const login = `demo.cast.${slug}${String(i + 1).padStart(2, "0")}`;
      const u = await client.query<{ id: string }>(
        `INSERT INTO users (corporation_id, login_id, password_hash, display_name, cast_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [base.corporationId, login, passwordHash, `${stageName}（デモ）`, castId],
      );
      await client.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'cast')`, [u.rows[0].id]);
      if (i % 4 === 1) {
        await client.query(
          `INSERT INTO cast_special_fees (cast_id, amount_yen, effective_from, note) VALUES ($1, $2, $3, 'デモ用')`,
          [castId, r.pick([1000, 2000, 3000]), contractFrom],
        );
      }
      // 每店最后一人故意不登合同：演示「契約未登録で未計算」与本部的再計算
      if (i !== castsPerShop - 1) {
        const ct = await client.query<{ id: string }>(
          `INSERT INTO cast_contracts (cast_id, version, effective_from, note) VALUES ($1, 1, $2, 'デモ用合同') RETURNING id`,
          [castId, contractFrom],
        );
        for (const rule of DEFAULT_CONTRACT_RULES) {
          await client.query(
            `INSERT INTO cast_contract_rules (contract_id, line_kind, rate_bp, fixed_yen) VALUES ($1, $2, $3, $4)`,
            [ct.rows[0].id, rule.lineKind, rule.rateBp, rule.fixedYen ?? 0],
          );
        }
      }
      const ouen = i < 2; // 每店前两人会去别店应援
      casts.push({ id: castId, home: slug, ouen, userId: u.rows[0].id });
      stats.casts++;
      if (ouen) stats.ouenCasts++;
    }
  }

  // ── 班次 ──
  type Shift = { castId: string; shop: string; home: string; start: Date; end: Date };
  const shifts: Shift[] = [];
  for (let d = -daysBack; d < daysAhead; d++) {
    const date = addDays(base.startDate, d);
    for (const [ci, c] of casts.entries()) {
      if (r.chance(0.28)) continue; // 休み
      // 应援女孩每 3 天有 1 天整天在别店（同日只在一店，避开移动缓冲）
      const shop = c.ouen && (d + ci) % 3 === 0 ? OUEN_TO[c.home] : c.home;
      const p = PATTERNS[shop][(((d + ci) % 3) + 3) % 3];
      const start = fromBusinessMinutes(date, parseHourLabel(p.start));
      const end = fromBusinessMinutes(date, parseHourLabel(p.end));
      const isOuen = shop !== c.home;
      await client.query(
        `INSERT INTO shifts (shop_id, cast_id, period, status, entered_by, host_approved_by, host_approved_at,
                             home_approved_by, home_approved_at, cast_response, cast_responded_at)
         VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, $6, now(),
                 $7, CASE WHEN $7::uuid IS NULL THEN NULL ELSE now() END,
                 CASE WHEN $8 THEN 'acknowledged' END, CASE WHEN $8 THEN now() END)`,
        [base.shopIds[shop], c.id, start, end, c.userId, shops[shop].managerId, isOuen ? shops[c.home].managerId : null, isOuen],
      );
      shifts.push({ castId: c.id, shop, home: c.home, start, end });
      stats.shifts++;
      if (isOuen) stats.ouenShifts++;
    }
  }

  // ── 预约 → 完成 → 收款 ──
  const setActor = (id: string | null, role: "guest" | "staff" | "system", source: string) =>
    client.query("SELECT fs_set_actor($1, $2, $3::event_source)", [id, role, source]);
  let guestNo = 0;

  for (const sh of shifts) {
    const s = shops[sh.shop];
    const weekend = [0, 6].includes(new Date(sh.start.getTime() + 9 * 3600_000).getUTCDay());
    const fill = weekend ? 0.75 : 0.6;
    let t = new Date(sh.start.getTime() + r.int(0, 6) * 10 * MIN);
    for (;;) {
      const course = r.weighted(s.courses.map((c, i) => [c, [5, 3, 2][i] ?? 1] as [typeof c, number]));
      const extension = r.chance(0.08) ? 30 : 0;
      const minutes = course.minutes + extension;
      const end = new Date(t.getTime() + minutes * MIN);
      if (end > sh.end) break;
      const start = t;
      t = new Date(end.getTime() + (s.post + s.pre) * MIN + r.int(0, 9) * 10 * MIN);
      if (!r.chance(fill)) continue;

      const channel = r.weighted<"web" | "phone" | "walk_in">([
        ["web", 50],
        ["phone", 40],
        ["walk_in", 10],
      ]);
      const nomination = r.weighted<NominationCode>([
        ["free", 35],
        ["net", 25],
        ["photo", 10],
        ["main", 30],
      ]);
      let createdAt = new Date(start.getTime() - (channel === "walk_in" ? r.int(10, 40) : r.int(60, 4320)) * MIN);
      const isPast = end <= now;
      const isFuture = start.getTime() > now.getTime() + Math.max(s.prep, 30) * MIN;
      if (!isPast && !isFuture && start > now) continue; // 「马上开始」的空档留给现场操作
      if (createdAt > now) {
        if (channel === "walk_in") continue; // 来店单不会提前几天下
        createdAt = new Date(now.getTime() - r.int(5, 600) * MIN); // 未来的单：已经提前订好
      }

      const q = await createPriceQuote(
        client,
        s.id,
        {
          startAt: start,
          courseId: course.id,
          nomination,
          castId: sh.castId,
          optionIds: s.options.length && r.chance(0.25) ? [r.pick(s.options)] : [],
          extensionMinutes: extension,
          dispatchAreaId: null,
          firstVisit: r.chance(0.2),
        },
        { at: createdAt },
      );
      const phone = `000${String(r.int(0, 99_999_999)).padStart(8, "0")}`;
      const token = createHash("sha256").update(randomBytes(32)).digest();
      const holdDeadline = new Date(Math.min(createdAt.getTime() + 20 * MIN, start.getTime() - s.prep * MIN));
      await setActor(channel === "web" ? null : s.staffId, channel === "web" ? "guest" : "staff", channel);
      const venueKind = channel === "walk_in" ? null : venues.weighted([
        ["hotel", 70], ["home", 20], ["other", 10],
      ]);
      const venueName = venueKind === "hotel" ? `架空ホテル ${venues.int(1, 99)}` : null;
      const venueAddress = venueKind ? `架空町デモ区画 ${venues.int(1, 99)}` : null;
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO bookings (shop_id, cast_id, home_shop_id, channel, status, starts_at, ends_at, pre_buffer, post_buffer,
                               occupied, hold_expires_at, customer_phone, customer_phone_last4, customer_name,
                               guest_token_hash, price_quote_id, created_at, venue_kind, venue_name, venue_address)
         VALUES ($1, $2, $3, $4, 'hold_awaiting_call', $5, $6, make_interval(mins => $7), make_interval(mins => $8),
                 tstzrange($5::timestamptz - make_interval(mins => $7), $6::timestamptz + make_interval(mins => $8), '[)'),
                 $9, $10, right($10, 4), $11, $12, $13, $14, $15, $16, $17)
         RETURNING id`,
        [
          s.id,
          sh.castId,
          base.shopIds[sh.home],
          channel,
          start,
          new Date(start.getTime() + q.courseMinutes * MIN + extension * MIN),
          s.pre,
          s.post,
          holdDeadline,
          phone,
          r.chance(0.5) ? `デモ客${++guestNo}` : null,
          token,
          q.id,
          createdAt,
          venueKind,
          venueName,
          venueAddress,
        ],
      );
      const id = rows[0].id;
      stats.bookings++;
      bump(stats.byChannel, channel);
      if (channel === "web") {
        await client.query(
          `INSERT INTO booking_call_tasks (booking_id, shop_id, first_call_due_at, second_call_due_at, deadline_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, s.id, new Date(createdAt.getTime() + 5 * MIN), new Date(createdAt.getTime() + 10 * MIN), holdDeadline],
        );
      }
      const step = (status: string, extra = "", params: unknown[] = []) =>
        client.query(`UPDATE bookings SET status = '${status}'${extra} WHERE id = $1`, [id, ...params]);

      await setActor(s.staffId, "staff", channel === "web" ? "phone" : channel);
      await step("calling", ", claimed_by = $2", [s.staffId]);
      if (channel === "web" && isPast) {
        const bad = r.weighted<string | null>([
          ["expired_no_contact", 5],
          ["invalid_number", 2],
          [null, 93],
        ]);
        if (bad) {
          await client.query(
            `INSERT INTO booking_call_attempts (booking_id, staff_id, result, called_at) VALUES ($1, $2, $3, $4)`,
            [id, s.staffId, bad === "invalid_number" ? "wrong_number" : "no_answer", new Date(createdAt.getTime() + 6 * MIN)],
          );
          await step(bad);
          bump(stats.byStatus, bad);
          continue;
        }
      }
      const confirmedAt = new Date(createdAt.getTime() + r.int(1, 15) * MIN);
      await client.query(
        `INSERT INTO booking_call_attempts (booking_id, staff_id, result, note, called_at)
         VALUES ($1, $2, 'connected', 'confirmed with read-back', $3)`,
        [id, s.staffId, confirmedAt],
      );
      await step("confirmed", ", confirmed_by = $2, confirmed_at = $3", [s.staffId, confirmedAt]);

      if (isFuture) {
        bump(stats.byStatus, "confirmed");
        continue;
      }
      if (isPast) {
        const cancel = r.weighted<string | null>([
          ["cancelled_by_customer", 5],
          ["no_show", 2],
          ["cancelled_by_store", 1],
          [null, 92],
        ]);
        if (cancel) {
          await step(cancel);
          bump(stats.byStatus, cancel);
          continue;
        }
      }
      await step("dispatched", ", dispatched_by = $2, dispatched_at = $3", [s.staffId, new Date(start.getTime() - 20 * MIN)]);
      await step("in_service");
      if (!isPast) {
        bump(stats.byStatus, "in_service");
        continue;
      }
      const plannedEnd = start.getTime() + (q.courseMinutes + extension) * MIN;
      const actualEnd = new Date(plannedEnd - r.int(0, 5) * MIN);
      await step(
        "completed",
        ", actual_end_at = $2, occupied = tstzrange(starts_at - pre_buffer, $2::timestamptz + post_buffer, '[)')",
        [actualEnd],
      );
      bump(stats.byStatus, "completed");

      if (r.chance(0.03)) continue; // 未収
      const method = r.weighted<"cash" | "card" | "other">([
        ["cash", 60],
        ["card", 35],
        ["other", 5],
      ]);
      await client.query(
        `INSERT INTO booking_payments (booking_id, shop_id, kind, method, amount_yen, recorded_by, recorded_at)
         VALUES ($1, $2, 'receive', $3, $4, $5, $6)`,
        [id, s.id, method, q.totalYen, s.staffId, actualEnd],
      );
      stats.payments++;
      if (r.chance(0.02)) {
        await client.query(
          `INSERT INTO booking_payments (booking_id, shop_id, kind, method, amount_yen, note, recorded_by, recorded_at)
           VALUES ($1, $2, 'refund', $3, 1000, 'デモ：一部返金', $4, $5)`,
          [id, s.id, method, s.managerId, new Date(actualEnd.getTime() + 30 * MIN)],
        );
        stats.payments++;
      }
    }
  }
  if (historyBlocks > 0) {
    stats.bookings += await replicateHistory(client, base, casts.map((c) => c.id), daysBack, historyBlocks);
  }

  // 状态守卫在每次 UPDATE 时把 updated_at 盖成「现在」，灌历史数据会让过去几周的单全都像「今天刚结束」
  // （台账的「本日終了」按 updated_at 取）。这里在同一事务里临时停掉那一个触发器，把 updated_at 回填为
  // 最后一次状态变化的大致时刻，然后立即恢复。只动演示女孩的单。
  // 先执行完状态迁移排队的候补检查，PostgreSQL 不允许在有待处理触发事件时 ALTER TABLE。
  await client.query(`SET CONSTRAINTS bookings_waitlist_release IMMEDIATE`);
  await client.query(`ALTER TABLE bookings DISABLE TRIGGER bookings_status_guard`);
  await client.query(
    `UPDATE bookings b SET updated_at = CASE
        WHEN b.status = 'completed' THEN b.actual_end_at
        WHEN b.status IN ('expired_no_contact', 'invalid_number') THEN b.hold_expires_at
        WHEN b.status IN ('cancelled_by_customer', 'cancelled_by_store') THEN b.starts_at - interval '2 hours'
        WHEN b.status = 'no_show' THEN b.starts_at + interval '15 minutes'
        WHEN b.status = 'in_service' THEN b.starts_at
        ELSE coalesce(b.confirmed_at, b.created_at) END
      WHERE b.cast_id = ANY($1::uuid[])`,
    [casts.map((c) => c.id)],
  );
  await client.query(`ALTER TABLE bookings ENABLE TRIGGER bookings_status_guard`);
  await client.query(`SET CONSTRAINTS bookings_waitlist_release DEFERRED`);
  return stats;
}

/**
 * 把演示女孩「过去 daysBack 天（不含今天）」内已结束的单，整块平移复制到更早的 1..blocks 个区间。
 * 区间互不重叠，所以同一人的占用不会撞。按原单的最终状态走同样的合法迁移；完成时照常计提、收款照常过守卫。
 * 返回新增单数。
 */
async function replicateHistory(
  client: PoolClient,
  base: SeedResult,
  castIds: string[],
  daysBack: number,
  blocks: number,
): Promise<number> {
  const from = fromBusinessMinutes(addDays(base.startDate, -daysBack), 0);
  const to = fromBusinessMinutes(base.startDate, 0);
  await client.query("SELECT fs_set_actor(NULL, 'system', 'system')");
  let total = 0;
  for (let k = 1; k <= blocks; k++) {
    const shift = `${k * daysBack} days`;
    await client.query(`DROP TABLE IF EXISTS demo_map`);
    await client.query(
      `CREATE TEMP TABLE demo_map ON COMMIT DROP AS
         SELECT b.id AS src, gen_random_uuid() AS dst, b.price_quote_id AS src_q, gen_random_uuid() AS dst_q, b.status AS final
           FROM bookings b
          WHERE b.cast_id = ANY($1::uuid[]) AND b.starts_at >= $2 AND b.ends_at < $3
            AND b.status NOT IN ('hold_awaiting_call', 'calling', 'confirmed', 'dispatched', 'in_service')`,
      [castIds, from, to],
    );
    await client.query(
      `INSERT INTO price_quotes
         SELECT (jsonb_populate_record(NULL::price_quotes, to_jsonb(q) || jsonb_build_object(
                   'id', m.dst_q, 'start_at', q.start_at - $1::interval, 'created_at', q.created_at - $1::interval))).*
           FROM price_quotes q JOIN demo_map m ON m.src_q = q.id`,
      [shift],
    );
    const ins = await client.query(
      `INSERT INTO bookings (id, shop_id, cast_id, home_shop_id, dispatch_area_id, channel, status, starts_at, ends_at,
                             pre_buffer, post_buffer, occupied, hold_expires_at, customer_phone, customer_phone_last4,
                             customer_name, guest_token_hash, price_quote_id, created_at, venue_kind, venue_name, venue_address)
       SELECT m.dst, b.shop_id, b.cast_id, b.home_shop_id, b.dispatch_area_id, b.channel, 'hold_awaiting_call',
              b.starts_at - $1::interval, b.ends_at - $1::interval, b.pre_buffer, b.post_buffer,
              tstzrange(b.starts_at - $1::interval - b.pre_buffer, b.ends_at - $1::interval + b.post_buffer, '[)'),
              b.hold_expires_at - $1::interval, b.customer_phone, b.customer_phone_last4, b.customer_name,
              b.guest_token_hash, m.dst_q, b.created_at - $1::interval, b.venue_kind, b.venue_name, b.venue_address
         FROM bookings b JOIN demo_map m ON m.src = b.id`,
      [shift],
    );
    total += ins.rowCount ?? 0;
    const upd = (set: string, where: string) => {
      const sql = `UPDATE bookings n SET ${set} FROM demo_map m JOIN bookings b ON b.id = m.src WHERE n.id = m.dst AND ${where}`;
      return client.query(sql, sql.includes("$1") ? [shift] : []);
    };
    await upd(`status = 'calling', claimed_by = b.claimed_by`, `true`);
    await upd(`status = m.final`, `m.final IN ('expired_no_contact', 'invalid_number')`);
    await upd(
      `status = 'confirmed', confirmed_by = b.confirmed_by, confirmed_at = b.confirmed_at - $1::interval`,
      `m.final NOT IN ('expired_no_contact', 'invalid_number')`,
    );
    await upd(`status = m.final`, `m.final IN ('cancelled_by_customer', 'cancelled_by_store', 'no_show')`);
    await upd(`status = 'dispatched', dispatched_by = b.dispatched_by, dispatched_at = b.dispatched_at - $1::interval`, `m.final = 'completed'`);
    await upd(`status = 'in_service'`, `m.final = 'completed'`);
    await upd(
      `status = 'completed', actual_end_at = b.actual_end_at - $1::interval,
       occupied = tstzrange(n.starts_at - n.pre_buffer, b.actual_end_at - $1::interval + n.post_buffer, '[)')`,
      `m.final = 'completed'`,
    );
    await client.query(
      `INSERT INTO booking_payments (booking_id, shop_id, kind, method, amount_yen, note, recorded_by, recorded_at)
       SELECT m.dst, p.shop_id, p.kind, p.method, p.amount_yen, p.note, p.recorded_by, p.recorded_at - $1::interval
         FROM booking_payments p JOIN demo_map m ON m.src = p.booking_id ORDER BY p.id`,
      [shift],
    );
  }
  return total;
}
