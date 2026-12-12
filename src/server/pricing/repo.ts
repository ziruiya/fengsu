import type { QueryResultRow } from "pg";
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

export async function loadPriceBook(db: Queryable, priceBookId: string): Promise<PriceBook> {
  const { rows: heads } = await db.query<{
    id: string;
    shop_id: string;
    version: number;
    effective_from: Date;
    day_cutoff_hour: number;
    admission_fee_yen: number;
    extra_cost_note: string | null;
  }>(
    `SELECT b.id, b.shop_id, b.version, b.effective_from, s.day_cutoff_hour, b.admission_fee_yen, b.extra_cost_note
       FROM price_books b JOIN shops s ON s.id = b.shop_id WHERE b.id = $1`,
    [priceBookId],
  );
  const head = heads[0];
  if (!head) throw new PricingError("NO_PRICE_BOOK", `price book ${priceBookId} not found`);

  // 顺序执行：client 在事务里时不允许并发 query
  const courses = await db.query<{ course_id: string; name: string; minutes: number; amount_yen: number }>(
    `SELECT p.course_id, c.name, c.minutes, p.amount_yen
       FROM price_book_courses p JOIN courses c ON c.id = p.course_id
      WHERE p.price_book_id = $1 ORDER BY c.sort, c.minutes`,
    [priceBookId],
  );
  const nominations = await db.query<{ code: NominationCode; amount_yen: number }>(
    `SELECT code, amount_yen FROM price_book_nominations WHERE price_book_id = $1`,
    [priceBookId],
  );
  const castFees = await db.query<{ shop_cast_id: string; amount_yen: number }>(
    `SELECT shop_cast_id, amount_yen FROM price_book_cast_fees WHERE price_book_id = $1`,
    [priceBookId],
  );
  const options = await db.query<{
    option_id: string;
    name: string;
    amount_yen: number;
    included_from_course_minutes: number | null;
  }>(
    `SELECT p.option_id, o.name, p.amount_yen, p.included_from_course_minutes
       FROM price_book_options p JOIN options o ON o.id = p.option_id
      WHERE p.price_book_id = $1 ORDER BY o.sort, o.name`,
    [priceBookId],
  );
  const extensions = await db.query<{ minutes: number; amount_yen: number }>(
    `SELECT minutes, amount_yen FROM price_book_extensions WHERE price_book_id = $1 ORDER BY minutes`,
    [priceBookId],
  );
  const surcharges = await db.query<{
    label: string;
    day_kind: DayKind;
    from_minute: number;
    to_minute: number;
    amount_yen: number;
  }>(
    `SELECT label, day_kind, from_minute, to_minute, amount_yen FROM price_book_time_surcharges
      WHERE price_book_id = $1 ORDER BY sort, from_minute`,
    [priceBookId],
  );
  const areaFees = await db.query<{ dispatch_area_id: string; name: string; amount_yen: number }>(
    `SELECT p.dispatch_area_id, a.name, p.amount_yen
       FROM price_book_area_fees p JOIN shop_dispatch_areas a ON a.id = p.dispatch_area_id
      WHERE p.price_book_id = $1 ORDER BY a.sort, a.name`,
    [priceBookId],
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
    courses: courses.rows.map((r) => ({ courseId: r.course_id, name: r.name, minutes: r.minutes, amountYen: r.amount_yen })),
    nominations: Object.fromEntries(nominations.rows.map((r) => [r.code, r.amount_yen])),
    castFees: Object.fromEntries(castFees.rows.map((r) => [r.shop_cast_id, r.amount_yen])),
    options: options.rows.map((r) => ({
      optionId: r.option_id,
      name: r.name,
      amountYen: r.amount_yen,
      includedFromCourseMinutes: r.included_from_course_minutes,
    })),
    extensions: extensions.rows.map((r) => ({ minutes: r.minutes, amountYen: r.amount_yen })),
    surcharges: surcharges.rows.map((r) => ({
      label: r.label,
      dayKind: r.day_kind,
      fromMinute: r.from_minute,
      toMinute: r.to_minute,
      amountYen: r.amount_yen,
    })),
    areaFees: areaFees.rows.map((r) => ({ dispatchAreaId: r.dispatch_area_id, name: r.name, amountYen: r.amount_yen })),
    holidays: new Set(holidays.rows.map((r) => r.d)),
  };
}

/** 某店某时刻生效的价格簿；没有已发布版本时返回 null（该店不可接单/不显示价格）。 */
export async function loadEffectivePriceBook(db: Queryable, shopId: string, at: Date): Promise<PriceBook | null> {
  const id = await findEffectiveBookId(db, shopId, at);
  return id ? loadPriceBook(db, id) : null;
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
  opts: { at?: Date; createdBy?: string | null } = {},
): Promise<PriceQuoteRecord> {
  const book = await loadEffectivePriceBook(client, shopId, opts.at ?? new Date());
  if (!book) throw new PricingError("NO_PRICE_BOOK", `shop ${shopId} has no published price book`);
  const q = quote(book, input);
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO price_quotes (shop_id, price_book_id, price_book_version, engine_version, start_at, course_id,
       course_minutes, nomination_code, shop_cast_id, option_ids, extension_minutes, dispatch_area_id, first_visit,
       lines, total_yen, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
    [
      shopId,
      q.priceBookId,
      q.priceBookVersion,
      q.engineVersion,
      input.startAt,
      input.courseId,
      q.courseMinutes,
      input.nomination,
      input.shopCastId ?? null,
      [...(input.optionIds ?? [])],
      input.extensionMinutes ?? 0,
      input.dispatchAreaId ?? null,
      input.firstVisit ?? false,
      JSON.stringify(q.lines),
      q.totalYen,
      opts.createdBy ?? null,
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
    lines: Quote["lines"];
    total_yen: number;
  }>(
    `SELECT id, shop_id, price_book_id, price_book_version, engine_version, course_minutes, lines, total_yen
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
    lines: r.lines,
    totalYen: r.total_yen,
  };
}

// ───────────────────────── 改价：复制草稿 → 修改 → 发布 ─────────────────────────

const ITEM_TABLES: { table: string; cols: string }[] = [
  { table: "price_book_courses", cols: "course_id, amount_yen" },
  { table: "price_book_nominations", cols: "code, amount_yen" },
  { table: "price_book_cast_fees", cols: "shop_cast_id, amount_yen" },
  { table: "price_book_options", cols: "option_id, amount_yen, included_from_course_minutes" },
  { table: "price_book_extensions", cols: "minutes, amount_yen" },
  { table: "price_book_time_surcharges", cols: "label, day_kind, from_minute, to_minute, amount_yen, sort" },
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
    `INSERT INTO price_books (shop_id, version, effective_from, note, admission_fee_yen, extra_cost_note)
     SELECT b.shop_id, (SELECT max(version) + 1 FROM price_books WHERE shop_id = b.shop_id), $2, $3,
            b.admission_fee_yen, b.extra_cost_note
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

