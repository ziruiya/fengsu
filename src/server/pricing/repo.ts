import type { QueryResultRow } from "pg";
import { applyCastPrices, loadCastPriceOverrides } from "./cast-prices";
import { resolveCoupons, type CouponSelection } from "./coupons";
import {
  PricingError,
  quote,
  type DayKind,
  type NominationCode,
  type PriceBook,
  type Quote,
  type QuoteInput,
} from "./engine";

/** Pool 与 PoolClient 都满足：读价格可在事务外，写快照必须用预约事务里的 client。 */
export type Queryable = {
  query<T extends QueryResultRow>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
};

/**
 * 生效版本的定义（唯一一处）：该店已发布、effective_from <= at 中最新者。
 * 展示与计价都以「当前时刻」取版本——客人看到的价就是下单写进快照的价；
 * 时间带加价则按预约开始时刻判定（见 engine.surchargeLines）。
 */
export async function findEffectiveBookId(db: Queryable, shopId: string, at: Date): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM price_books
      WHERE shop_id = $1 AND status = 'published' AND effective_from <= $2
      ORDER BY effective_from DESC, version DESC LIMIT 1`,
    [shopId, at],
  );
  return rows[0]?.id ?? null;
}

type CastFee = { feeId: string; amountYen: number };

/** 某时刻生效的特別指名料（castId → 版本行），范围＝该店所在法人的全部女孩。 */
export async function loadCastFees(db: Queryable, shopId: string, at: Date): Promise<Map<string, CastFee>> {
  const { rows } = await db.query<{ cast_id: string; id: string; amount_yen: number }>(
    `SELECT DISTINCT ON (f.cast_id) f.cast_id, f.id, f.amount_yen
       FROM cast_special_fees f
       JOIN casts c ON c.id = f.cast_id
       JOIN shops s ON s.corporation_id = c.corporation_id AND s.id = $1
      WHERE f.effective_from <= $2
      ORDER BY f.cast_id, f.effective_from DESC`,
    [shopId, at],
  );
  return new Map(rows.map((r) => [r.cast_id, { feeId: r.id, amountYen: r.amount_yen }]));
}

/**
 * 装载一个价格簿版本。at 决定同时装入的特別指名料（人级价，按时刻取生效行）；
 * 默认取当前时刻——与「展示与计价都以当前时刻取版本」同一口径。
 */
export async function loadPriceBook(db: Queryable, priceBookId: string, at: Date = new Date()): Promise<PriceBook> {
  const { rows: heads } = await db.query<{
    id: string;
    shop_id: string;
    version: number;
    effective_from: Date;
    day_cutoff_hour: number;
    admission_fee_yen: number;
    extra_cost_note: string | null;
    extra_cost_note_zh: string | null;
  }>(
    `SELECT b.id, b.shop_id, b.version, b.effective_from, s.day_cutoff_hour, b.admission_fee_yen, b.extra_cost_note,
            b.extra_cost_note_zh
       FROM price_books b JOIN shops s ON s.id = b.shop_id WHERE b.id = $1`,
    [priceBookId],
  );
  const head = heads[0];
  if (!head) throw new PricingError("NO_PRICE_BOOK", `price book ${priceBookId} not found`);

  // 顺序执行：client 在事务里时不允许并发 query
  const courses = await db.query<{ course_id: string; name: string; name_zh: string | null; minutes: number; amount_yen: number }>(
    `SELECT p.course_id, c.name, c.name_zh, c.minutes, p.amount_yen
       FROM price_book_courses p JOIN courses c ON c.id = p.course_id
      WHERE p.price_book_id = $1 ORDER BY c.sort, c.minutes`,
    [priceBookId],
  );
  const nominations = await db.query<{ code: NominationCode; amount_yen: number }>(
    `SELECT code, amount_yen FROM price_book_nominations WHERE price_book_id = $1`,
    [priceBookId],
  );
  // 特別指名料跟人走：本法人全部女孩在 at 时刻生效的人级价（不属于本店价格簿）
  const castFees = await loadCastFees(db, head.shop_id, at);
  const options = await db.query<{
    option_id: string;
    play_item_id: string | null;
    name: string;
    name_zh: string | null;
    amount_yen: number;
    included_from_course_minutes: number | null;
  }>(
    `SELECT p.option_id, o.play_item_id, o.name, o.name_zh, p.amount_yen, p.included_from_course_minutes
       FROM price_book_options p JOIN options o ON o.id = p.option_id
      WHERE p.price_book_id = $1 AND (o.play_item_id IS NULL OR o.active)
      ORDER BY o.sort, o.name, o.id`,
    [priceBookId],
  );
  const extensions = await db.query<{ minutes: number; amount_yen: number }>(
    `SELECT minutes, amount_yen FROM price_book_extensions WHERE price_book_id = $1 ORDER BY minutes`,
    [priceBookId],
  );
  const surcharges = await db.query<{
    label: string;
    label_zh: string | null;
    day_kind: DayKind;
    from_minute: number;
    to_minute: number;
    amount_yen: number;
  }>(
    `SELECT label, label_zh, day_kind, from_minute, to_minute, amount_yen FROM price_book_time_surcharges
      WHERE price_book_id = $1 ORDER BY sort, from_minute`,
    [priceBookId],
  );
  const areaFees = await db.query<{ dispatch_area_id: string; name: string; name_zh: string | null; amount_yen: number }>(
    `SELECT p.dispatch_area_id, a.name, a.name_zh, p.amount_yen
       FROM price_book_area_fees p JOIN shop_dispatch_areas a ON a.id = p.dispatch_area_id
      WHERE p.price_book_id = $1 ORDER BY a.sort, a.name`,
    [priceBookId],
  );
  const rates = await db.query<{ party_size: number; multiplier_bp: number }>(
    "SELECT party_size, multiplier_bp FROM price_book_party_rates WHERE price_book_id = $1", [priceBookId],
  );
  const holidays = await db.query<{ d: string }>(`SELECT to_char(date, 'YYYY-MM-DD') AS d FROM public_holidays`);

  return {
    id: head.id,
    shopId: head.shop_id,
    version: head.version,
    effectiveFrom: head.effective_from,
    dayCutoffHour: head.day_cutoff_hour,
    admissionFeeYen: head.admission_fee_yen,
    extraCostNote: head.extra_cost_note,
    extraCostNoteZh: head.extra_cost_note_zh,
    partyRates: Object.fromEntries(rates.rows.map((r) => [r.party_size, r.multiplier_bp])),
    courses: courses.rows.map((r) => ({
      courseId: r.course_id,
      name: r.name,
      nameZh: r.name_zh,
      minutes: r.minutes,
      amountYen: r.amount_yen,
    })),
    nominations: Object.fromEntries(nominations.rows.map((r) => [r.code, r.amount_yen])),
    castFees: Object.fromEntries([...castFees].map(([castId, f]) => [castId, f.amountYen])),
    options: options.rows.map((r) => ({
      optionId: r.option_id,
      playItemId: r.play_item_id,
      name: r.name,
      nameZh: r.name_zh,
      amountYen: r.amount_yen,
      includedFromCourseMinutes: r.included_from_course_minutes,
    })),
    extensions: extensions.rows.map((r) => ({ minutes: r.minutes, amountYen: r.amount_yen })),
    surcharges: surcharges.rows.map((r) => ({
      label: r.label,
      labelZh: r.label_zh,
      dayKind: r.day_kind,
      fromMinute: r.from_minute,
      toMinute: r.to_minute,
      amountYen: r.amount_yen,
    })),
    areaFees: areaFees.rows.map((r) => ({
      dispatchAreaId: r.dispatch_area_id,
      name: r.name,
      nameZh: r.name_zh,
      amountYen: r.amount_yen,
    })),
    holidays: new Set(holidays.rows.map((r) => r.d)),
  };
}

/** 某店某时刻生效的价格簿；没有已发布版本时返回 null（该店不可接单/不显示价格）。 */
export async function loadEffectivePriceBook(db: Queryable, shopId: string, at: Date, castId?: string | null): Promise<PriceBook | null> {
  const id = await findEffectiveBookId(db, shopId, at);
  if (!id) return null;
  const book = await loadPriceBook(db, id, at);
  return castId ? applyCastPrices(book, (await loadCastPriceOverrides(db, shopId, [castId])).get(castId)) : book;
}

export type PriceQuoteRecord = Quote & { id: string; shopId: string };

/**
 * 服务端重算价并写不可变快照。必须在预约内核建单的同一事务里调用（传入该事务的 client），
 * 返回的 id 写进 bookings.price_quote_id，totalYen 即该单的价格。
 */
export async function createPriceQuote(
  client: Queryable,
  shopId: string,
  input: QuoteInput,
  opts: { at?: Date; createdBy?: string | null; coupons?: CouponSelection } = {},
): Promise<PriceQuoteRecord> {
  const at = opts.at ?? new Date();
  const book = await loadEffectivePriceBook(client, shopId, at, input.castId);
  if (!book) throw new PricingError("NO_PRICE_BOOK", `shop ${shopId} has no published price book`);
  const q = quote(input.castId ? book : applyCastPrices(book), input, await resolveCoupons(client, shopId, input, at, opts.coupons));
  const feeLine = q.lines.find((l) => l.kind === "cast_fee");
  const feeId = feeLine && input.castId ? (await loadCastFees(client, shopId, at)).get(input.castId)?.feeId : null;
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO price_quotes (shop_id, price_book_id, price_book_version, engine_version, start_at, course_id,
       course_minutes, nomination_code, cast_id, cast_special_fee_id, option_ids, extension_minutes, dispatch_area_id,
       first_visit, lines, total_yen, created_by, party_size, party_multiplier_bp)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
    [
      shopId,
      q.priceBookId,
      q.priceBookVersion,
      q.engineVersion,
      input.startAt,
      input.courseId,
      q.courseMinutes,
      input.nomination,
      input.castId ?? null,
      feeId ?? null,
      [...(input.optionIds ?? [])],
      input.extensionMinutes ?? 0,
      input.dispatchAreaId ?? null,
      input.firstVisit ?? false,
      JSON.stringify(q.lines),
      q.totalYen,
      opts.createdBy ?? null,
      q.partySize,
      q.partyMultiplierBp,
    ],
  );
  return { ...q, id: rows[0].id, shopId };
}

export async function getPriceQuote(db: Queryable, id: string): Promise<PriceQuoteRecord | null> {
  const { rows } = await db.query<{
    id: string;
    shop_id: string;
    price_book_id: string;
    price_book_version: number;
    engine_version: string;
    course_minutes: number;
    party_size: number;
    party_multiplier_bp: number;
    lines: Quote["lines"];
    total_yen: number;
  }>(
    `SELECT id, shop_id, price_book_id, price_book_version, engine_version, course_minutes, lines, total_yen, party_size, party_multiplier_bp
       FROM price_quotes WHERE id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    shopId: r.shop_id,
    priceBookId: r.price_book_id,
    priceBookVersion: r.price_book_version,
    engineVersion: r.engine_version,
    courseMinutes: r.course_minutes,
    partySize: r.party_size,
    partyMultiplierBp: r.party_multiplier_bp,
    lines: r.lines,
    totalYen: r.total_yen,
  };
}

// ───────────────────────── 改价：复制草稿 → 修改 → 发布 ─────────────────────────

const ITEM_TABLES: { table: string; cols: string }[] = [
  { table: "price_book_courses", cols: "course_id, amount_yen" },
  { table: "price_book_nominations", cols: "code, amount_yen" },
  { table: "price_book_options", cols: "option_id, amount_yen, included_from_course_minutes" },
  { table: "price_book_extensions", cols: "minutes, amount_yen" },
  { table: "price_book_time_surcharges", cols: "label, label_zh, day_kind, from_minute, to_minute, amount_yen, sort" },
  { table: "price_book_area_fees", cols: "dispatch_area_id, amount_yen" },
];

/** 以某个版本为底复制出下一个版本号的草稿（明细全部拷贝），返回草稿 id。 */
export async function createDraftFrom(
  client: Queryable,
  baseBookId: string,
  effectiveFrom: Date,
  note: string | null = null,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO price_books (shop_id, version, effective_from, note, admission_fee_yen, extra_cost_note, extra_cost_note_zh)
     SELECT b.shop_id, (SELECT max(version) + 1 FROM price_books WHERE shop_id = b.shop_id), $2, $3,
            b.admission_fee_yen, b.extra_cost_note, b.extra_cost_note_zh
       FROM price_books b WHERE b.id = $1
     RETURNING id`,
    [baseBookId, effectiveFrom, note],
  );
  const draftId = rows[0]?.id;
  if (!draftId) throw new PricingError("NO_PRICE_BOOK", `price book ${baseBookId} not found`);
  for (const { table, cols } of ITEM_TABLES) {
    await client.query(
      `INSERT INTO ${table} (price_book_id, shop_id, ${cols})
       SELECT $2, shop_id, ${cols} FROM ${table} WHERE price_book_id = $1`,
      [baseBookId, draftId],
    );
  }
  await client.query(
    `INSERT INTO price_book_party_rates (price_book_id, party_size, multiplier_bp)
     SELECT $2, party_size, multiplier_bp FROM price_book_party_rates WHERE price_book_id = $1`,
    [baseBookId, draftId],
  );
  return draftId;
}

/** 发布草稿（之后整本冻结），并留痕。 */
export async function publishPriceBook(client: Queryable, bookId: string, actorUserId: string | null): Promise<void> {
  const { rows } = await client.query<{ shop_id: string; version: number }>(
    `UPDATE price_books SET status = 'published', published_at = now(), published_by = $2
      WHERE id = $1 AND status = 'draft' RETURNING shop_id, version`,
    [bookId, actorUserId],
  );
  if (!rows[0]) throw new PricingError("NO_PRICE_BOOK", `draft price book ${bookId} not found`);
  await client.query(
    `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
     VALUES ($1, $2, 'price_book.publish', 'price_book', $3, $4)`,
    [actorUserId, rows[0].shop_id, bookId, JSON.stringify({ version: rows[0].version })],
  );
}


// ───────────────────────── 特別指名料（人级，跟人走） ─────────────────────────

/**
 * 登记某女孩的特別指名料新价（追加一行，从 effectiveFrom 起生效；历史行不改不删）。
 * 全连锁一个价：她在任何店出勤都用这个价。编辑入口在女孩档案，不在店铺价格簿。
 */
export async function addCastSpecialFee(
  client: Queryable,
  castId: string,
  amountYen: number,
  effectiveFrom: Date,
  opts: { note?: string | null; createdBy?: string | null } = {},
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO cast_special_fees (cast_id, amount_yen, effective_from, note, created_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [castId, amountYen, effectiveFrom, opts.note ?? null, opts.createdBy ?? null],
  );
  return rows[0].id;
}
