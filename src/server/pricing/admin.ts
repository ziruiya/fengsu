import { canAccessShop, hasRole, type SessionUser } from "../authz";
import { MAX_BUSINESS_MINUTES } from "@/lib/time/tokyo";
import { applyCastPrices, loadCastPriceOverrides } from "./cast-prices";
import { NOMINATION_CODES, type DayKind, type NominationCode } from "./engine";
import { toCastPriceTable, type CastPriceTableView } from "./display";
import {
  addCastSpecialFee,
  createDraftFrom,
  findEffectiveBookId,
  loadPriceBook,
  publishPriceBook,
  type Queryable,
} from "./repo";

/**
 * 管理端价格维护（admin-console.md §9）。所有函数都显式带 shopId，并在 SQL 里同时按 id 与 shop_id 过滤：
 * 用别店的价格簿 id 调用一律当作不存在（NOT_FOUND），不暴露别店数据。
 * 权限（谁能改）由调用方的 Server Action 先判，这里的 canEdit* 是同一套规则的唯一实现。
 */

export type PriceAdminErrorCode =
  | "NOT_FOUND"
  | "NOT_DRAFT"
  | "DRAFT_EXISTS"
  | "INVALID"
  | "INCOMPLETE"
  | "EFFECTIVE_ORDER"
  | "CANNOT_WITHDRAW"
  | "FORBIDDEN";

export class PriceAdminError extends Error {
  constructor(
    readonly code: PriceAdminErrorCode,
    readonly details: string[] = [],
  ) {
    super(`${code}${details.length ? `: ${details.join("; ")}` : ""}`);
    this.name = "PriceAdminError";
  }
}

type ShopRef = { id: string; corporationId: string };

/** 店铺价格簿：本店店长、本法人总部可改；店员/经理只读。 */
export function canEditShopPrices(user: SessionUser, shop: ShopRef): boolean {
  return canAccessShop(user, shop, ["manager", "hq"]);
}

/** 特別指名料跟人走、全店共用：只有所属店店长或总部能改（受入店店长只读）。 */
export function canEditCastFee(user: SessionUser, cast: { homeShopId: string; corporationId: string }): boolean {
  if (cast.corporationId !== user.corporationId) return false;
  if (hasRole(user, ["hq"])) return true;
  return user.roles.some((g) => g.role === "manager" && g.shopId === cast.homeShopId);
}

async function audit(db: Queryable, actorId: string | null, shopId: string, action: string, targetId: string, detail: object) {
  await db.query(
    `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
     VALUES ($1, $2, $3, 'price_book', $4, $5)`,
    [actorId, shopId, action, targetId, JSON.stringify(detail)],
  );
}

// ───────────────────────── 版本历史 ─────────────────────────

export type BookStatus = "draft" | "published" | "withdrawn";
export type BookSummary = {
  id: string;
  version: number;
  status: BookStatus;
  effectiveFrom: Date;
  publishedAt: Date | null;
  publishedBy: string | null;
  withdrawnAt: Date | null;
  note: string | null;
  /** 现在生效中的那一版 */
  isCurrent: boolean;
  /** 已发布、尚未生效（预约生效） */
  isScheduled: boolean;
  quoteCount: number;
};

export async function listPriceBooks(db: Queryable, shopId: string, now: Date): Promise<BookSummary[]> {
  const currentId = await findEffectiveBookId(db, shopId, now);
  const { rows } = await db.query<{
    id: string;
    version: number;
    status: BookStatus;
    effective_from: Date;
    published_at: Date | null;
    published_by_name: string | null;
    withdrawn_at: Date | null;
    note: string | null;
    quote_count: number;
  }>(
    `SELECT b.id, b.version, b.status, b.effective_from, b.published_at, u.display_name AS published_by_name,
            b.withdrawn_at, b.note,
            (SELECT count(*)::int FROM price_quotes q WHERE q.price_book_id = b.id) AS quote_count
       FROM price_books b LEFT JOIN users u ON u.id = b.published_by
      WHERE b.shop_id = $1 ORDER BY b.version DESC`,
    [shopId],
  );
  return rows.map((r) => ({
    id: r.id,
    version: r.version,
    status: r.status,
    effectiveFrom: r.effective_from,
    publishedAt: r.published_at,
    publishedBy: r.published_by_name,
    withdrawnAt: r.withdrawn_at,
    note: r.note,
    isCurrent: r.id === currentId,
    isScheduled: r.status === "published" && r.effective_from.getTime() > now.getTime(),
    quoteCount: r.quote_count,
  }));
}

async function getHead(db: Queryable, shopId: string, bookId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(bookId)) throw new PriceAdminError("NOT_FOUND");
  const { rows } = await db.query<{
    id: string;
    version: number;
    status: BookStatus;
    effective_from: Date;
    note: string | null;
    admission_fee_yen: number;
    extra_cost_note: string | null;
  }>(
    `SELECT id, version, status, effective_from, note, admission_fee_yen, extra_cost_note
       FROM price_books WHERE id = $1 AND shop_id = $2`,
    [bookId, shopId],
  );
  if (!rows[0]) throw new PriceAdminError("NOT_FOUND");
  return rows[0];
}

// ───────────────────────── 编辑数据（全目录 × 本版价格） ─────────────────────────

export type EditorData = {
  id: string;
  version: number;
  status: BookStatus;
  effectiveFrom: Date;
  note: string | null;
  admissionFeeYen: number;
  extraCostNote: string | null;
  partyRates: { partySize: number; multiplierBp: number }[];
  /** 本店全部コース（含停用），amountYen = null 表示本版未定价（不出售） */
  courses: { courseId: string; name: string; minutes: number; active: boolean; amountYen: number | null }[];
  nominations: Record<NominationCode, number | null>;
  options: { optionId: string; name: string; active: boolean; amountYen: number | null; includedFromCourseMinutes: number | null }[];
  extensions: { minutes: number; amountYen: number }[];
  surcharges: { label: string; dayKind: DayKind; fromMinute: number; toMinute: number; amountYen: number }[];
  areas: { areaId: string; name: string; amountYen: number | null }[];
};

export async function getEditorData(db: Queryable, shopId: string, bookId: string): Promise<EditorData> {
  const head = await getHead(db, shopId, bookId);
  const courses = await db.query<{ id: string; name: string; minutes: number; active: boolean; amount_yen: number | null }>(
    `SELECT c.id, c.name, c.minutes, c.active, p.amount_yen
       FROM courses c LEFT JOIN price_book_courses p ON p.course_id = c.id AND p.price_book_id = $2
      WHERE c.shop_id = $1 ORDER BY c.sort, c.minutes`,
    [shopId, bookId],
  );
  const noms = await db.query<{ code: NominationCode; amount_yen: number }>(
    `SELECT code, amount_yen FROM price_book_nominations WHERE price_book_id = $1`,
    [bookId],
  );
  const options = await db.query<{
    id: string;
    name: string;
    active: boolean;
    amount_yen: number | null;
    included_from_course_minutes: number | null;
  }>(
    `SELECT o.id, o.name, o.active, p.amount_yen, p.included_from_course_minutes
       FROM options o LEFT JOIN price_book_options p ON p.option_id = o.id AND p.price_book_id = $2
      WHERE o.shop_id = $1 ORDER BY o.sort, o.name`,
    [shopId, bookId],
  );
  const extensions = await db.query<{ minutes: number; amount_yen: number }>(
    `SELECT minutes, amount_yen FROM price_book_extensions WHERE price_book_id = $1 ORDER BY minutes`,
    [bookId],
  );
  const surcharges = await db.query<{ label: string; day_kind: DayKind; from_minute: number; to_minute: number; amount_yen: number }>(
    `SELECT label, day_kind, from_minute, to_minute, amount_yen FROM price_book_time_surcharges
      WHERE price_book_id = $1 ORDER BY sort, from_minute`,
    [bookId],
  );
  const areas = await db.query<{ id: string; name: string; amount_yen: number | null }>(
    `SELECT a.id, a.name, p.amount_yen
       FROM shop_dispatch_areas a LEFT JOIN price_book_area_fees p ON p.dispatch_area_id = a.id AND p.price_book_id = $2
      WHERE a.shop_id = $1 ORDER BY a.sort, a.name`,
    [shopId, bookId],
  );
  const nominations = Object.fromEntries(NOMINATION_CODES.map((c) => [c, null])) as Record<NominationCode, number | null>;
  for (const n of noms.rows) nominations[n.code] = n.amount_yen;
  const rates = await db.query<{ party_size: number; multiplier_bp: number }>(
    "SELECT party_size, multiplier_bp FROM price_book_party_rates WHERE price_book_id = $1 ORDER BY party_size", [bookId],
  );
  return {
    id: head.id,
    partyRates: rates.rows.map((r) => ({ partySize: r.party_size, multiplierBp: r.multiplier_bp })),
    version: head.version,
    status: head.status,
    effectiveFrom: head.effective_from,
    note: head.note,
    admissionFeeYen: head.admission_fee_yen,
    extraCostNote: head.extra_cost_note,
    courses: courses.rows.map((r) => ({ courseId: r.id, name: r.name, minutes: r.minutes, active: r.active, amountYen: r.amount_yen })),
    nominations,
    options: options.rows.map((r) => ({
      optionId: r.id,
      name: r.name,
      active: r.active,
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
    areas: areas.rows.map((r) => ({ areaId: r.id, name: r.name, amountYen: r.amount_yen })),
  };
}

// ───────────────────────── 草稿：新建 / 保存 / 删除 ─────────────────────────

/** 以最新发布版为底复制出草稿（没有任何发布版时建空草稿）。每店同时只能有一份草稿。 */
export async function createDraft(
  client: Queryable,
  actorId: string,
  shopId: string,
  now: Date,
): Promise<{ id: string; version: number }> {
  const { rows: existing } = await client.query<{ id: string }>(
    `SELECT id FROM price_books WHERE shop_id = $1 AND status = 'draft'`,
    [shopId],
  );
  if (existing[0]) throw new PriceAdminError("DRAFT_EXISTS", [existing[0].id]);
  const { rows: base } = await client.query<{ id: string }>(
    `SELECT id FROM price_books WHERE shop_id = $1 AND status = 'published' ORDER BY version DESC LIMIT 1`,
    [shopId],
  );
  let id: string;
  try {
    if (base[0]) {
      id = await createDraftFrom(client, base[0].id, now);
    } else {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO price_books (shop_id, version, effective_from)
         VALUES ($1, coalesce((SELECT max(version) FROM price_books WHERE shop_id = $1), 0) + 1, $2) RETURNING id`,
        [shopId, now],
      );
      id = rows[0].id;
    }
  } catch (err) {
    // 并发：另一人刚好也建了草稿（唯一索引 price_books_one_draft_per_shop）
    if ((err as { code?: string }).code === "23505") throw new PriceAdminError("DRAFT_EXISTS");
    throw err;
  }
  const { rows: v } = await client.query<{ version: number }>(`SELECT version FROM price_books WHERE id = $1`, [id]);
  await audit(client, actorId, shopId, "price_book.draft_create", id, { base: base[0]?.id ?? null, version: v[0].version });
  return { id, version: v[0].version };
}

export type DraftInput = {
  note: string | null;
  admissionFeeYen: number;
  extraCostNote: string | null;
  partyRates?: EditorData["partyRates"];
  courses: { courseId: string; amountYen: number }[];
  nominations: { code: NominationCode; amountYen: number }[];
  options: { optionId: string; amountYen: number; includedFromCourseMinutes: number | null }[];
  extensions: { minutes: number; amountYen: number }[];
  surcharges: { label: string; dayKind: DayKind; fromMinute: number; toMinute: number; amountYen: number }[];
  areas: { areaId: string; amountYen: number }[];
};

const MAX_YEN = 10_000_000;
const isYen = (n: number) => Number.isInteger(n) && n >= 0 && n <= MAX_YEN;

/** 输入校验（纯函数）。返回问题列表，空数组＝通过。问题文案为 key，由画面翻译。 */
export function validateDraftInput(input: DraftInput): string[] {
  const problems: string[] = [];
  const rates = input.partyRates ?? [];
  if (new Set(rates.map((r) => r.partySize)).size !== rates.length || rates.some((r) =>
    !Number.isInteger(r.partySize) || r.partySize < 2 || r.partySize > 20 ||
    !Number.isInteger(r.multiplierBp) || r.multiplierBp < 10_000 || r.multiplierBp > 100_000)) {
    problems.push("invalid.party_rates");
  }
  if (!isYen(input.admissionFeeYen)) problems.push("invalid.admission");
  const dup = <T>(xs: T[]) => new Set(xs).size !== xs.length;
  if (dup(input.courses.map((c) => c.courseId))) problems.push("invalid.duplicate_course");
  for (const c of input.courses) if (!isYen(c.amountYen)) problems.push("invalid.course_amount");
  if (dup(input.nominations.map((n) => n.code))) problems.push("invalid.duplicate_nomination");
  for (const n of input.nominations) {
    if (!NOMINATION_CODES.includes(n.code)) problems.push("invalid.nomination_code");
    else if (n.code === "free" ? !(Number.isInteger(n.amountYen) && Math.abs(n.amountYen) <= MAX_YEN) : !isYen(n.amountYen))
      problems.push("invalid.nomination_amount");
  }
  if (dup(input.options.map((o) => o.optionId))) problems.push("invalid.duplicate_option");
  for (const o of input.options) {
    if (!isYen(o.amountYen)) problems.push("invalid.option_amount");
    if (o.includedFromCourseMinutes !== null && !(Number.isInteger(o.includedFromCourseMinutes) && o.includedFromCourseMinutes > 0))
      problems.push("invalid.option_included");
  }
  if (dup(input.extensions.map((e) => e.minutes))) problems.push("invalid.duplicate_extension");
  for (const e of input.extensions) {
    if (!(Number.isInteger(e.minutes) && e.minutes > 0 && e.minutes <= 600)) problems.push("invalid.extension_minutes");
    if (!isYen(e.amountYen)) problems.push("invalid.extension_amount");
  }
  for (const s of input.surcharges) {
    if (!s.label.trim()) problems.push("invalid.surcharge_label");
    if (!["all", "weekday", "weekend_holiday"].includes(s.dayKind)) problems.push("invalid.surcharge_day");
    if (!(s.fromMinute >= 0 && s.toMinute <= MAX_BUSINESS_MINUTES && s.fromMinute < s.toMinute)) problems.push("invalid.surcharge_range");
    if (!isYen(s.amountYen)) problems.push("invalid.surcharge_amount");
  }
  if (dup(input.areas.map((a) => a.areaId))) problems.push("invalid.duplicate_area");
  for (const a of input.areas) if (!isYen(a.amountYen)) problems.push("invalid.area_amount");
  return [...new Set(problems)];
}

/** 用表单内容整体替换草稿明细（同一事务）。别店的コース/オプション/エリア id 会被外键拒绝。 */
export async function saveDraft(client: Queryable, actorId: string, shopId: string, bookId: string, input: DraftInput): Promise<void> {
  const problems = validateDraftInput(input);
  if (problems.length) throw new PriceAdminError("INVALID", problems);
  const head = await getHead(client, shopId, bookId);
  if (head.status !== "draft") throw new PriceAdminError("NOT_DRAFT");
  // 锁住草稿行，防止与「发布」并发
  await client.query(`SELECT id FROM price_books WHERE id = $1 FOR UPDATE`, [bookId]);

  await client.query(
    `UPDATE price_books SET note = $2, admission_fee_yen = $3, extra_cost_note = $4 WHERE id = $1 AND status = 'draft'`,
    [bookId, input.note, input.admissionFeeYen, input.extraCostNote],
  );
  for (const t of [
    "price_book_courses",
    "price_book_nominations",
    "price_book_options",
    "price_book_extensions",
    "price_book_time_surcharges",
    "price_book_area_fees",
  ]) {
    await client.query(`DELETE FROM ${t} WHERE price_book_id = $1`, [bookId]);
  }
  try {
    for (const c of input.courses) {
      await client.query(
        `INSERT INTO price_book_courses (price_book_id, shop_id, course_id, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, c.courseId, c.amountYen],
      );
    }
    for (const n of input.nominations) {
      await client.query(
        `INSERT INTO price_book_nominations (price_book_id, shop_id, code, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, n.code, n.amountYen],
      );
    }
    for (const o of input.options) {
      await client.query(
        `INSERT INTO price_book_options (price_book_id, shop_id, option_id, amount_yen, included_from_course_minutes)
         VALUES ($1,$2,$3,$4,$5)`,
        [bookId, shopId, o.optionId, o.amountYen, o.includedFromCourseMinutes],
      );
    }
    for (const e of input.extensions) {
      await client.query(
        `INSERT INTO price_book_extensions (price_book_id, shop_id, minutes, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, e.minutes, e.amountYen],
      );
    }
    for (const [i, s] of input.surcharges.entries()) {
      await client.query(
        `INSERT INTO price_book_time_surcharges (price_book_id, shop_id, label, day_kind, from_minute, to_minute, amount_yen, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [bookId, shopId, s.label.trim(), s.dayKind, s.fromMinute, s.toMinute, s.amountYen, i],
      );
    }
    for (const a of input.areas) {
      await client.query(
        `INSERT INTO price_book_area_fees (price_book_id, shop_id, dispatch_area_id, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, a.areaId, a.amountYen],
      );
    }
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "23503" || code === "22P02") throw new PriceAdminError("INVALID", ["invalid.foreign_item"]);
    throw err;
  }
  if (input.partyRates) {
    await client.query("DELETE FROM price_book_party_rates WHERE price_book_id = $1", [bookId]);
    for (const rate of input.partyRates) {
      await client.query("INSERT INTO price_book_party_rates (price_book_id, party_size, multiplier_bp) VALUES ($1,$2,$3)",
        [bookId, rate.partySize, rate.multiplierBp]);
    }
  }
  await audit(client, actorId, shopId, "price_book.draft_save", bookId, { version: head.version });
}

export async function deleteDraft(client: Queryable, actorId: string, shopId: string, bookId: string): Promise<void> {
  const head = await getHead(client, shopId, bookId);
  if (head.status !== "draft") throw new PriceAdminError("NOT_DRAFT");
  await client.query(`DELETE FROM price_books WHERE id = $1 AND shop_id = $2 AND status = 'draft'`, [bookId, shopId]);
  await audit(client, actorId, shopId, "price_book.draft_delete", bookId, { version: head.version });
}

// ───────────────────────── 发布 / 撤回 ─────────────────────────

/** 发布前的完整性检查：所有在售コース都有价、フリー指名有价。返回问题 key 列表。 */
export function completenessProblems(data: EditorData): string[] {
  const problems: string[] = [];
  if (!data.courses.some((c) => c.amountYen !== null)) problems.push("incomplete.no_course");
  const unpriced = data.courses.filter((c) => c.active && c.amountYen === null);
  // 只放 id（结果码经 URL 回传，限 ASCII）；画面按 id 查名称
  for (const c of unpriced) problems.push(`incomplete.course:${c.courseId}`);
  if (data.nominations.free === null) problems.push("incomplete.free_nomination");
  return problems;
}

/**
 * 发布草稿。effectiveFrom 早于当前时刻时按「立即」处理（不允许倒填，已展示过的价格不被追溯改写）。
 * 不得早于已发布版本的生效时刻（数据库触发器兜底，错误码 P0002）。
 */
export async function publishDraft(
  client: Queryable,
  actorId: string,
  shopId: string,
  bookId: string,
  effectiveFrom: Date,
  now: Date,
): Promise<{ version: number; effectiveFrom: Date }> {
  const head = await getHead(client, shopId, bookId);
  if (head.status !== "draft") throw new PriceAdminError("NOT_DRAFT");
  await client.query(`SELECT id FROM price_books WHERE id = $1 FOR UPDATE`, [bookId]);
  const problems = completenessProblems(await getEditorData(client, shopId, bookId));
  if (problems.length) throw new PriceAdminError("INCOMPLETE", problems);
  const eff = effectiveFrom.getTime() < now.getTime() ? now : effectiveFrom;
  await client.query(`UPDATE price_books SET effective_from = $2 WHERE id = $1`, [bookId, eff]);
  try {
    await publishPriceBook(client, bookId, actorId);
  } catch (err) {
    if ((err as { code?: string }).code === "P0002") throw new PriceAdminError("EFFECTIVE_ORDER");
    throw err;
  }
  return { version: head.version, effectiveFrom: eff };
}

/** 撤回尚未生效、未被任何报价引用的预约发布版本。 */
export async function withdrawBook(client: Queryable, actorId: string, shopId: string, bookId: string): Promise<void> {
  const head = await getHead(client, shopId, bookId);
  if (head.status !== "published") throw new PriceAdminError("CANNOT_WITHDRAW");
  try {
    await client.query(
      `UPDATE price_books SET status = 'withdrawn', withdrawn_at = now(), withdrawn_by = $3
        WHERE id = $1 AND shop_id = $2`,
      [bookId, shopId, actorId],
    );
  } catch (err) {
    if ((err as { code?: string }).code === "P0003") throw new PriceAdminError("CANNOT_WITHDRAW");
    throw err;
  }
  await audit(client, actorId, shopId, "price_book.withdraw", bookId, { version: head.version });
}

// ───────────────────────── 预览（与客人端同一引擎） ─────────────────────────

export type PreviewCast = { castId: string; stageName: string; isOuen: boolean };

/** 预览候选：本店所属女孩 + 今后 30 天在本店有班次的応援女孩（只取艺名，不含其他店明细）。 */
export async function listPreviewCasts(db: Queryable, shopId: string, now: Date): Promise<PreviewCast[]> {
  const { rows } = await db.query<{ id: string; stage_name: string; is_ouen: boolean }>(
    `SELECT c.id, c.stage_name, (c.home_shop_id <> $1) AS is_ouen
       FROM casts c
      WHERE c.status = 'active'
        AND (c.home_shop_id = $1 OR EXISTS (
              SELECT 1 FROM shifts sh WHERE sh.cast_id = c.id AND sh.shop_id = $1 AND sh.status <> 'cancelled'
                AND sh.period && tstzrange($2::timestamptz, $2::timestamptz + interval '30 days')))
      ORDER BY (c.home_shop_id <> $1), c.sort, c.stage_name`,
    [shopId, now],
  );
  return rows.map((r) => ({ castId: r.id, stageName: r.stage_name, isOuen: r.is_ouen }));
}

/** 用某个版本（草稿或已发布）算女孩料金表——与女孩页 getCastPriceTable 是同一个 toCastPriceTable。 */
export async function previewCastTables(
  db: Queryable,
  shopId: string,
  bookId: string,
  castIds: string[],
  now: Date,
): Promise<CastPriceTableView[]> {
  await getHead(db, shopId, bookId);
  const book = await loadPriceBook(db, bookId, now);
  const overrides = await loadCastPriceOverrides(db, shopId, castIds);
  return castIds.map((id) => toCastPriceTable(applyCastPrices(book, overrides.get(id)), id));
}

// ───────────────────────── 特別指名料（跟人走） ─────────────────────────

export type CastFeeRow = {
  castId: string;
  stageName: string;
  homeShopId: string;
  homeShopName: string;
  corporationId: string;
  isOuen: boolean;
  current: { amountYen: number; effectiveFrom: Date } | null;
  scheduled: { amountYen: number; effectiveFrom: Date }[];
};

export async function listCastFees(db: Queryable, shopId: string, now: Date): Promise<CastFeeRow[]> {
  const casts = await listPreviewCasts(db, shopId, now);
  if (casts.length === 0) return [];
  const { rows: info } = await db.query<{ id: string; home_shop_id: string; home_shop_name: string; corporation_id: string }>(
    `SELECT c.id, c.home_shop_id, s.name AS home_shop_name, c.corporation_id
       FROM casts c JOIN shops s ON s.id = c.home_shop_id WHERE c.id = ANY($1)`,
    [casts.map((c) => c.castId)],
  );
  const { rows: fees } = await db.query<{ cast_id: string; amount_yen: number; effective_from: Date }>(
    `SELECT cast_id, amount_yen, effective_from FROM cast_special_fees WHERE cast_id = ANY($1) ORDER BY effective_from`,
    [casts.map((c) => c.castId)],
  );
  const byId = new Map(info.map((r) => [r.id, r]));
  return casts.map((c) => {
    const mine = fees.filter((f) => f.cast_id === c.castId);
    const past = mine.filter((f) => f.effective_from.getTime() <= now.getTime());
    const cur = past[past.length - 1];
    const i = byId.get(c.castId)!;
    return {
      castId: c.castId,
      stageName: c.stageName,
      homeShopId: i.home_shop_id,
      homeShopName: i.home_shop_name,
      corporationId: i.corporation_id,
      isOuen: c.isOuen,
      current: cur ? { amountYen: cur.amount_yen, effectiveFrom: cur.effective_from } : null,
      scheduled: mine
        .filter((f) => f.effective_from.getTime() > now.getTime())
        .map((f) => ({ amountYen: f.amount_yen, effectiveFrom: f.effective_from })),
    };
  });
}

/** 改某女孩的特別指名料（追加生效行）。权限：所属店店长或总部。 */
export async function setCastFee(
  client: Queryable,
  user: SessionUser,
  castId: string,
  amountYen: number,
  effectiveFrom: Date,
  now: Date,
  note: string | null = null,
): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(castId)) throw new PriceAdminError("NOT_FOUND");
  const { rows } = await client.query<{ home_shop_id: string; corporation_id: string }>(
    `SELECT home_shop_id, corporation_id FROM casts WHERE id = $1`,
    [castId],
  );
  const cast = rows[0];
  if (!cast || cast.corporation_id !== user.corporationId) throw new PriceAdminError("NOT_FOUND");
  if (!canEditCastFee(user, { homeShopId: cast.home_shop_id, corporationId: cast.corporation_id })) {
    throw new PriceAdminError("FORBIDDEN");
  }
  if (!isYen(amountYen)) throw new PriceAdminError("INVALID", ["invalid.cast_fee_amount"]);
  const eff = effectiveFrom.getTime() < now.getTime() ? now : effectiveFrom;
  try {
    await addCastSpecialFee(client, castId, amountYen, eff, { note, createdBy: user.id });
  } catch (err) {
    if ((err as { code?: string }).code === "23505") throw new PriceAdminError("INVALID", ["invalid.cast_fee_same_time"]);
    throw err;
  }
  await client.query(
    `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
     VALUES ($1, $2, 'cast_special_fee.add', 'cast', $3, $4)`,
    [user.id, cast.home_shop_id, castId, JSON.stringify({ amountYen, effectiveFrom: eff.toISOString() })],
  );
}
