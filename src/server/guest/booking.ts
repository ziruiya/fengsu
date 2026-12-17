import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { getPool, query, withTransaction } from "../db";
import { countOpenWebHolds, MAX_OPEN_WEB_HOLDS_PER_PHONE } from "../security/rate-limit";
import { BookingError, createHold, hashGuestToken, setActor, terminate, type BookingErrorCode, type BookingStatus } from "../booking/kernel";
import { quote, PricingError, NOMINATION_LABELS, type NominationCode, type PriceBook, type QuoteLine } from "../pricing/engine";
import { applyCastPrices } from "../pricing/cast-prices";
import { createPriceQuote, loadEffectivePriceBook } from "../pricing/repo";
import { resolveCoupons, type CouponHolder } from "../pricing/coupons";
import { toPriceListView } from "../pricing/display";
import { getPublicShopBySlug, getShopById, siteCastCondition, type PublicShopView } from "../shops";
import { loadBookingSettings, loadCastRanges, webWindowFor, type BookingSettings } from "./timetable";
import { markFor, type SlotInput } from "@/lib/availability";
import { formatBookingRef, guestCancelDecision, maskPhone, type CancelDecision } from "@/lib/guest-booking";
import type { Locale } from "@/i18n/config";
import { l10n, lineLabel } from "@/i18n/content";
import { memberRedemption, type Member, type Redemption } from "../members";
import { memberMessages } from "@/i18n/messages/member";
import { guestMessages } from "@/i18n/messages/guest";

/**
 * 客人端免登录预约（计划书 §5.1 五步流程、§6.3 同事务建单、§7 价格快照、§10 凭证）。
 * 服务端从不信任客人端传来的金额：预览与下单都用计价引擎按同一版本价格簿重算，下单时写不可变快照。
 */

export const FREE = "free";

export type DraftRef = { shopSlug: string; cast: string; start: string };

export type DraftContext = {
  shop: PublicShopView;
  /** null = フリー（女の子おまかせ） */
  cast: { id: string; stageName: string; age: number } | null;
  start: Date;
  courses: { courseId: string; name: string; minutes: number; amountYen: number; available: boolean }[];
  extensions: { minutes: number; amountYen: number }[];
  nominations: { code: NominationCode; label: string; amountYen: number }[];
  options: { optionId: string; name: string; amountYen: number; includedFromCourseMinutes: number | null }[];
  /** 無店舗型：派遣エリア（必选，交通費按勤務店的表）；店舗型：null */
  dispatchAreas: { id: string; name: string; amountYen: number | null }[] | null;
  admissionFeeYen: number;
  extraCostNote: string | null;
  cancelRule: string;
  holdMinutes: number;
  priceBookVersion: number;
  partyRates: Record<number, number>;
};

type Loaded = {
  ctx: DraftContext;
  book: PriceBook;
  settings: BookingSettings;
  /** 能接这一格的女孩（指名时只有她本人） */
  candidates: (minutes: number) => string[];
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DraftError = "too_far" | "shop_not_found" | "cast_not_found" | "bad_start" | "no_price" | "slot_unavailable";

async function loadDraft(
  ref: DraftRef,
  now: Date,
  locale: Locale,
): Promise<{ ok: true; loaded: Loaded } | { ok: false; error: DraftError }> {
  const shop = await getPublicShopBySlug(ref.shopSlug, locale);
  if (!shop) return { ok: false, error: "shop_not_found" };
  const start = new Date(ref.start);
  if (Number.isNaN(start.getTime()) || start.getUTCSeconds() !== 0 || start.getUTCMilliseconds() !== 0) {
    return { ok: false, error: "bad_start" };
  }
  const row = (await getShopById(shop.id))!;
  const settings = await loadBookingSettings(shop.id);
  const web = webWindowFor(row, settings, now, true);
  if (web.advanceUntil && start >= web.advanceUntil) return { ok: false, error: "too_far" };

  let cast: DraftContext["cast"] = null;
  let castIds: string[];
  if (ref.cast === FREE) {
    const rows = await query<{ cast_id: string }>(
      `SELECT sh.cast_id FROM shifts sh JOIN casts c ON c.id = sh.cast_id
         JOIN shops home ON home.id = c.home_shop_id
        WHERE sh.shop_id = $1 AND sh.status = 'confirmed' AND c.status = 'active' AND c.profile_public
          AND ${siteCastCondition("c", "home", "$1")}
          AND sh.period @> $2::timestamptz
        ORDER BY (c.home_shop_id <> $1), c.sort, c.stage_name`,
      [shop.id, start],
    );
    castIds = rows.map((r) => r.cast_id);
  } else {
    if (!UUID_RE.test(ref.cast)) return { ok: false, error: "cast_not_found" };
    const [c] = await query<{ id: string; stage_name: string; age: number }>(
      `SELECT c.id, c.stage_name, c.age FROM casts c JOIN shops s ON s.corporation_id = c.corporation_id
         JOIN shops home ON home.id = c.home_shop_id
        WHERE c.id = $1 AND s.id = $2 AND c.status = 'active' AND c.profile_public
          AND ${siteCastCondition("c", "home", "$2")}`,
      [ref.cast, shop.id],
    );
    if (!c) return { ok: false, error: "cast_not_found" };
    cast = { id: c.id, stageName: c.stage_name, age: c.age };
    castIds = [c.id];
  }

  const effectiveBook = await loadEffectivePriceBook(getPool(), shop.id, now, cast?.id);
  if (!effectiveBook || effectiveBook.courses.length === 0) return { ok: false, error: "no_price" };

  const book = cast ? effectiveBook : applyCastPrices(effectiveBook);
  const longest =
    Math.max(...book.courses.map((c) => c.minutes)) + Math.max(0, ...book.extensions.map((e) => e.minutes));
  const ranges = await loadCastRanges(shop.id, castIds, start, new Date(start.getTime() + longest * 60_000), settings.postBufferMinutes);
  const candidates = (minutes: number) =>
    castIds.filter((id) => {
      const input: SlotInput = {
        ...ranges.get(id)!,
        preBufferMinutes: settings.preBufferMinutes,
        postBufferMinutes: settings.postBufferMinutes,
        web,
      };
      return markFor(start, minutes, input) === "open";
    });

  const view = toPriceListView(book, locale);
  const courses = view.courses.map((c, i) => ({
    ...c,
    amountYen: cast ? book.courses[i].amountYen : c.amountYen,
    available: candidates(c.minutes).length > 0,
  }));
  if (!courses.some((c) => c.available)) return { ok: false, error: "slot_unavailable" };

  const nominations = cast
    ? view.nominations.map((n) => ({ ...n, amountYen: n.amountYen + (book.castFees[cast.id] ?? 0) }))
    : book.nominations.free !== undefined
      ? [{ code: "free" as const, label: NOMINATION_LABELS.free, amountYen: book.nominations.free }]
      : [];
  if (nominations.length === 0) return { ok: false, error: "no_price" };

  let dispatchAreas: DraftContext["dispatchAreas"] = null;
  if (shop.businessType === "dispatch") {
    const areas = await query<{ id: string; name: string }>(
      `SELECT id, fs_l10n(name, name_zh, $2) AS name FROM shop_dispatch_areas WHERE shop_id = $1 ORDER BY sort, shop_dispatch_areas.name`,
      [shop.id, locale],
    );
    dispatchAreas = areas.map((a) => ({
      ...a,
      amountYen: book.areaFees.find((f) => f.dispatchAreaId === a.id)?.amountYen ?? null,
    }));
  }

  return {
    ok: true,
    loaded: {
      book,
      settings,
      candidates,
      ctx: {
        shop,
        cast,
        start,
        courses,
        extensions: view.extensions,
        nominations,
        options: book.options.map((o) => ({
          optionId: o.optionId,
          name: l10n(o.name, o.nameZh, locale),
          amountYen: o.amountYen,
          includedFromCourseMinutes: o.includedFromCourseMinutes,
        })),
        dispatchAreas,
        admissionFeeYen: book.admissionFeeYen,
        extraCostNote: l10n(book.extraCostNote, book.extraCostNoteZh, locale),
        cancelRule: guestMessages[locale].cancelRule(settings.guestCancelCutoffMinutes),
        holdMinutes: settings.holdMinutes,
        priceBookVersion: book.version,
        partyRates: { 1: 10_000, ...book.partyRates },
      },
    },
  };
}

export async function getDraftContext(ref: DraftRef, now = new Date(), locale: Locale = "ja") {
  const r = await loadDraft(ref, now, locale);
  return r.ok ? { ok: true as const, ctx: r.loaded.ctx } : r;
}

export type Selection = {
  courseId: string;
  extensionMinutes: number;
  nomination: NominationCode;
  optionIds: string[];
  dispatchAreaId: string | null;
  venue: { kind: "hotel" | "home" | "other"; name: string; address: string } | null;
  firstVisit: boolean;
  points?: number;
  partySize?: number;
  couponCodes?: string[];
  couponDeclared?: boolean;
  couponProof?: { ref: string; last4: string };
};

export type PreviewResult =
  | { ok: true; lines: QuoteLine[]; totalYen: number; priceBookVersion: number }
  | { ok: false; message: string };

/**
 * requireArea=false 只给预览用：無店舗型在向导第 3 步才选派遣エリア，之前的步骤也要能出合计、能「次へ」，
 * 未选时合计不含エリア料金。下单（submitBooking）始终要求已选。
 */
function validateSelection(l: Loaded, s: Selection, locale: Locale, requireArea = true): string | null {
  const e = guestMessages[locale].errors;
  const course = l.ctx.courses.find((c) => c.courseId === s.courseId);
  if (!course) return e.chooseCourse;
  if (l.ctx.cast === null && s.nomination !== "free") return e.renominate;
  if (l.ctx.cast !== null && s.nomination === "free") return e.renominate;
  if (requireArea && l.ctx.dispatchAreas && !s.dispatchAreaId) return e.chooseArea;
  if (requireArea && l.ctx.dispatchAreas) {
    if (!s.venue) return e.chooseVenue;
    if (s.venue.kind === "hotel" && !s.venue.name.trim()) return e.venueNameRequired;
    if (s.venue.kind !== "hotel" && !s.venue.address.trim()) return e.venueAddressRequired;
  }
  if (!l.ctx.dispatchAreas && s.dispatchAreaId) return e.areaNotAllowed;
  if (l.candidates(course.minutes + s.extensionMinutes).length === 0) return e.courseTooLong;
  return null;
}

function toQuoteInput(l: Loaded, s: Selection) {
  return {
    startAt: l.ctx.start,
    courseId: s.courseId,
    nomination: s.nomination,
    castId: l.ctx.cast?.id ?? null,
    optionIds: s.optionIds,
    extensionMinutes: s.extensionMinutes,
    dispatchAreaId: s.dispatchAreaId,
    firstVisit: s.firstVisit,
    partySize: s.partySize,
  };
}

const couponSelection = (s: Selection, castId: string, holder: CouponHolder | null) => ({
  codes: s.couponCodes ?? [], declared: s.couponDeclared ?? false, castId, holder, channel: "web" as const,
});

const couponMessage = (locale: Locale, stackable: boolean) => locale === "ja"
  ? stackable ? "このクーポンは他のクーポンやポイントと併用できません。" : "このクーポンは利用できません。"
  : stackable ? "此券不能与其他券或积分并用。" : "此券当前不可用。";

class PointsUnavailable extends Error {}

function pointsDiscount(points: number, rules: Redemption | null): number {
  if (points === 0) return 0;
  if (!rules || !Number.isSafeInteger(points) || points < rules.minimum || points > rules.balance || points % rules.unit !== 0) {
    throw new PointsUnavailable();
  }
  return points * rules.yenPerPoint;
}

/** 顶部合计：与下单同一个引擎、同一版本价格簿（不写快照） */
export async function previewBooking(ref: DraftRef, s: Selection, now = new Date(), locale: Locale = "ja", member: Member | null = null, holder: CouponHolder | null = null): Promise<PreviewResult> {
  const m = guestMessages[locale].errors;
  const r = await loadDraft(ref, now, locale);
  if (!r.ok) return { ok: false, message: m.draft[r.error] };
  const invalid = validateSelection(r.loaded, s, locale, false);
  if (invalid) return { ok: false, message: invalid };
  try {
    const points = s.points ?? 0;
    const discount = pointsDiscount(points, points ? await memberRedemption(member, r.loaded.ctx.shop.id) : null);
    const input = { ...toQuoteInput(r.loaded, s), pointsDiscountYen: discount };
    const course = r.loaded.ctx.courses.find((c) => c.courseId === s.courseId)!;
    const candidates = r.loaded.candidates(course.minutes + s.extensionMinutes);
    let q;
    for (const castId of candidates) {
      try {
        const coupons = await resolveCoupons(getPool(), r.loaded.ctx.shop.id, input, now,
          couponSelection(s, castId, holder ?? (member && { memberId: member.id })));
        q = quote(r.loaded.book, input, coupons);
        break;
      } catch (error) {
        if (!(error instanceof PricingError && error.code === "COUPON_UNAVAILABLE") || castId === candidates.at(-1)) throw error;
      }
    }
    if (!q) return { ok: false, message: m.courseTooLong };
    const lines = q.lines.map((l) => ({ ...l, label: lineLabel(l, locale) }));
    return { ok: true, lines, totalYen: q.totalYen, priceBookVersion: q.priceBookVersion };
  } catch (e) {
    if (e instanceof PointsUnavailable || ((s.points ?? 0) > 0 && e instanceof PricingError && e.code === "NEGATIVE_TOTAL")) {
      return { ok: false, message: memberMessages[locale].pointsUnavailable };
    }
    if (e instanceof PricingError && (e.code === "COUPON_UNAVAILABLE" || e.code === "COUPON_NOT_STACKABLE")) {
      return { ok: false, message: couponMessage(locale, e.code === "COUPON_NOT_STACKABLE") };
    }
    if (e instanceof PricingError) return { ok: false, message: m.pricing };
    throw e;
  }
}

export type Contact = { phone: string; name: string | null; note: string | null };

export type SubmitResult =
  | {
      ok: true;
      bookingRef: string;
      holdExpiresAt: Date;
      /** 新建时才有：存进本机 cookie，凭它在本机查看/取消。重复提交为 null */
      guestToken: string | null;
      shopName: string;
      shopPhone: string;
      castName: string | null;
      startsAt: Date;
      totalYen: number;
    }
  | { ok: false; message: string };

/** 内核错误码 → 客人看到的文案（未列出的走 other） */
function bookingErrorMessage(code: BookingErrorCode, locale: Locale): string {
  const b = guestMessages[locale].errors.booking;
  switch (code) {
    case "slot_taken":
    case "cast_paused":
    case "web_closed":
    case "too_soon":
    case "too_far":
    case "no_callback_window":
    case "no_staff_on_duty":
    case "area_not_in_shop":
      return b[code];
    case "no_shift_at_shop":
    case "cast_absent":
    case "cast_not_active":
      return b.shift_changed;
    default:
      return b.other;
  }
}

/** 换人时可以继续试下一个的错误（フリー自动分配） */
const RETRYABLE: BookingErrorCode[] = ["slot_taken", "no_shift_at_shop", "cast_absent", "cast_not_active", "cast_paused"];

/**
 * 提交仮予約：同一事务内 计价快照 → 内核建单（重验、清过期占位、占枠、生成电话待办）。
 * フリー：按顺序为能接这一格的女孩逐个尝试（SAVEPOINT），先成功者接单；店方确认时可再改派。
 */
export async function submitBooking(
  ref: DraftRef,
  s: Selection,
  contact: Contact,
  idempotencyKey: string,
  now = new Date(),
  locale: Locale = "ja",
  member: Member | null = null,
  holder: CouponHolder | null = null,
): Promise<SubmitResult> {
  const m = guestMessages[locale].errors;
  const scopedKey = member ? `member:${member.id}:${idempotencyKey}` : idempotencyKey;
  // 连点/重发：同一幂等键已建过单 → 原样返回（此时这一格已被自己占用，不能再走空档判定）
  const findDuplicate = async (db: Pick<PoolClient, "query">) => (await db.query<{
    booking_no: string;
    guest_pin: string;
    hold_expires_at: Date;
    starts_at: Date;
    total_yen: number;
    shop_name: string;
    shop_phone: string;
    stage_name: string;
    nomination_code: string;
  }>(
    `SELECT b.booking_no, b.guest_pin, b.hold_expires_at, b.starts_at, q.total_yen, fs_l10n(s.name, s.name_zh, $3) AS shop_name,
            s.phone AS shop_phone, c.stage_name, q.nomination_code
       FROM bookings b JOIN shops s ON s.id = b.shop_id JOIN casts c ON c.id = b.cast_id
       JOIN price_quotes q ON q.id = b.price_quote_id
      WHERE s.slug = $1 AND b.idempotency_key = $2`,
    [ref.shopSlug, scopedKey, locale],
  )).rows[0];
  const duplicateResult = (dup: NonNullable<Awaited<ReturnType<typeof findDuplicate>>>): SubmitResult => ({
      ok: true,
      bookingRef: formatBookingRef(Number(dup.booking_no), dup.guest_pin),
      holdExpiresAt: dup.hold_expires_at,
      guestToken: null,
      shopName: dup.shop_name,
      shopPhone: dup.shop_phone,
      castName: dup.nomination_code === "free" ? null : dup.stage_name,
      startsAt: dup.starts_at,
      totalYen: dup.total_yen,
  });
  const dup = await findDuplicate(getPool());
  if (dup) return duplicateResult(dup);
  // 同一号码同时挂着的网上仮予約有上限，防止用一个号码把时间表占满
  if ((await countOpenWebHolds(contact.phone)) >= MAX_OPEN_WEB_HOLDS_PER_PHONE) {
    return { ok: false, message: m.tooManyHolds };
  }
  const r = await loadDraft(ref, now, locale);
  if (!r.ok) return { ok: false, message: m.draft[r.error] };
  const l = r.loaded;
  const invalid = validateSelection(l, s, locale);
  if (invalid) return { ok: false, message: invalid };
  const course = l.ctx.courses.find((c) => c.courseId === s.courseId)!;
  const minutes = course.minutes + s.extensionMinutes;
  const endsAt = new Date(l.ctx.start.getTime() + minutes * 60_000);
  const candidates = l.ctx.cast ? [l.ctx.cast.id] : l.candidates(minutes);

  try {
    return await withTransaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended('fengsu.web_booking:' || $1, 0))", [scopedKey]);
      const prior = await findDuplicate(c);
      if (prior) return duplicateResult(prior);
      await setActor(c, { id: null, role: "guest", source: "web" });
      const points = s.points ?? 0;
      const rules = await memberRedemption(member, l.ctx.shop.id, c);
      const discount = pointsDiscount(points, rules);
      let lastError: BookingError | PricingError | null = null;
      for (const castId of candidates) {
        await c.query("SAVEPOINT try_cast");
        try {
          if (s.couponCodes?.length) await c.query("SELECT fs_lock_cast($1)", [castId]);
          const q = await createPriceQuote(c, l.ctx.shop.id, { ...toQuoteInput(l, s), pointsDiscountYen: discount }, {
            at: now,
            coupons: couponSelection(s, castId, holder ?? (member && { memberId: member.id })),
          });
          const hold = await createHold(c, {
            shopId: l.ctx.shop.id,
            castId,
            startsAt: l.ctx.start,
            endsAt,
            channel: "web",
            phone: contact.phone,
            customerName: contact.name,
            note: contact.note,
            priceQuoteId: q.id,
            idempotencyKey: scopedKey,
            dispatchAreaId: s.dispatchAreaId,
            venue: l.ctx.dispatchAreas ? s.venue : null,
          });
          if (hold.guestToken && member && rules) {
            await c.query("UPDATE bookings SET member_id = $2, member_corporation_id = $3 WHERE id = $1",
              [hold.bookingId, member.id, member.corporation_id]);
            if (points > 0) {
              const { rows: [{ applied }] } = await c.query<{ applied: boolean }>(
                "SELECT member_points_redeem($1, $2, $3) AS applied", [member.id, hold.bookingId, points],
              );
              if (!applied) throw new PointsUnavailable();
            }
          }
          await c.query("RELEASE SAVEPOINT try_cast");
          const [b] = (
            await c.query<{ guest_pin: string; total_yen: number }>(
              `SELECT b.guest_pin, q.total_yen FROM bookings b JOIN price_quotes q ON q.id = b.price_quote_id WHERE b.id = $1`,
              [hold.bookingId],
            )
          ).rows;
          return {
            ok: true as const,
            bookingRef: formatBookingRef(hold.bookingNo, b.guest_pin),
            holdExpiresAt: hold.holdExpiresAt,
            guestToken: hold.guestToken,
            shopName: l.ctx.shop.name,
            shopPhone: l.ctx.shop.phone,
            castName: l.ctx.cast?.stageName ?? null,
            startsAt: l.ctx.start,
            totalYen: b.total_yen,
          };
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT try_cast");
          if (!l.ctx.cast && ((e instanceof BookingError && RETRYABLE.includes(e.code)) ||
              (e instanceof PricingError && e.code === "COUPON_UNAVAILABLE"))) {
            lastError = e;
            continue;
          }
          throw e;
        }
      }
      throw lastError ?? new BookingError("slot_taken", "FS001", "no candidate");
    });
  } catch (e) {
    if (e instanceof BookingError) {
      return { ok: false, message: e.code === "coupon_unavailable" ? couponMessage(locale, false) : bookingErrorMessage(e.code, locale) };
    }
    if (e instanceof PointsUnavailable || ((s.points ?? 0) > 0 && e instanceof PricingError && e.code === "NEGATIVE_TOTAL")) {
      return { ok: false, message: memberMessages[locale].pointsUnavailable };
    }
    if (e instanceof PricingError && (e.code === "COUPON_UNAVAILABLE" || e.code === "COUPON_NOT_STACKABLE")) {
      return { ok: false, message: couponMessage(locale, e.code === "COUPON_NOT_STACKABLE") };
    }
    if (e instanceof PricingError) return { ok: false, message: m.pricing };
    throw e;
  }
}

// ───────────────────────── 免登录查询 / 取消 ─────────────────────────

export type GuestBookingView = {
  bookingRef: string;
  status: BookingStatus;
  statusLabel: string;
  shop: { name: string; slug: string; phone: string; dayCutoffHour: number };
  /** null = フリー（おまかせ） */
  castName: string | null;
  /** 無店舗型的派遣エリア；店舗型为 null */
  areaName: string | null;
  startsAt: Date;
  endsAt: Date;
  lines: QuoteLine[];
  totalYen: number;
  holdExpiresAt: Date | null;
  phoneMasked: string;
  cancel: CancelDecision;
  cancelRule: string;
};

type BookingRow = {
  id: string;
  booking_no: string;
  guest_pin: string;
  status: BookingStatus;
  starts_at: Date;
  ends_at: Date;
  hold_expires_at: Date | null;
  customer_phone: string;
  shop_name: string;
  shop_name_zh: string | null;
  shop_slug: string;
  shop_phone: string;
  day_cutoff_hour: number;
  stage_name: string;
  area_name: string | null;
  area_name_zh: string | null;
  nomination_code: NominationCode;
  lines: QuoteLine[];
  total_yen: number;
  cutoff: number;
  db_now: Date;
};

const VIEW_SQL = `
  SELECT b.id, b.booking_no, b.guest_pin, b.status, b.starts_at, b.ends_at, b.hold_expires_at, b.customer_phone,
         s.name AS shop_name, s.name_zh AS shop_name_zh, s.slug AS shop_slug, s.phone AS shop_phone, s.day_cutoff_hour, c.stage_name,
         a.name AS area_name, a.name_zh AS area_name_zh,
         q.nomination_code, q.lines, q.total_yen, st.guest_cancel_cutoff_minutes AS cutoff, clock_timestamp() AS db_now
    FROM bookings b
    JOIN shops s ON s.id = b.shop_id
    JOIN casts c ON c.id = b.cast_id
    JOIN price_quotes q ON q.id = b.price_quote_id
    JOIN booking_shop_settings st ON st.shop_id = b.shop_id
    LEFT JOIN shop_dispatch_areas a ON a.id = b.dispatch_area_id`;

function toView(r: BookingRow, locale: Locale): GuestBookingView {
  const t = guestMessages[locale];
  return {
    bookingRef: formatBookingRef(Number(r.booking_no), r.guest_pin),
    status: r.status,
    statusLabel: t.status[r.status],
    shop: { name: l10n(r.shop_name, r.shop_name_zh, locale), slug: r.shop_slug, phone: r.shop_phone, dayCutoffHour: r.day_cutoff_hour },
    castName: r.nomination_code === "free" ? null : r.stage_name,
    areaName: r.area_name === null ? null : l10n(r.area_name, r.area_name_zh, locale),
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    lines: r.lines.map((l) => ({ ...l, label: lineLabel(l, locale) })),
    totalYen: r.total_yen,
    holdExpiresAt: r.hold_expires_at,
    phoneMasked: maskPhone(r.customer_phone),
    cancel: guestCancelDecision(
      { status: r.status, startsAt: r.starts_at, holdExpiresAt: r.hold_expires_at },
      r.cutoff,
      r.db_now,
    ),
    cancelRule: t.cancelRule(r.cutoff),
  };
}

/** 失败限流：同一予約番号 24 小时 5 次、同一来源 1 小时 20 次 */
export const LOOKUP_LIMITS = { perBooking: 5, perBookingHours: 24, perClient: 20, perClientHours: 1 };

export const clientKeyOf = (ip: string | null) => (ip ? createHash("sha256").update(`fengsu-lookup:${ip}`).digest() : null);

export type Credential =
  | { kind: "ref"; bookingNo: number; pin: string; last4: string; clientKey: Buffer | null }
  | { kind: "token"; token: string };

export type LookupResult = { ok: true; view: GuestBookingView } | { ok: false; error: "not_found" | "locked" };

async function isLocked(db: Pick<PoolClient, "query">, bookingNo: number, clientKey: Buffer | null): Promise<boolean> {
  const { rows } = await db.query<{ by_booking: number; by_client: number }>(
    `SELECT (SELECT count(*)::int FROM guest_lookup_failures
              WHERE booking_no = $1 AND at > clock_timestamp() - make_interval(hours => $3)) AS by_booking,
            (SELECT count(*)::int FROM guest_lookup_failures
              WHERE $2::bytea IS NOT NULL AND client_key = $2 AND at > clock_timestamp() - make_interval(hours => $4)) AS by_client`,
    [bookingNo, clientKey, LOOKUP_LIMITS.perBookingHours, LOOKUP_LIMITS.perClientHours],
  );
  return rows[0].by_booking >= LOOKUP_LIMITS.perBooking || rows[0].by_client >= LOOKUP_LIMITS.perClient;
}

/** 按凭证找预约（forUpdate 时锁行）。予約番号凭证会先查限流、失败记一次。 */
export async function findByCredential(
  db: Pick<PoolClient, "query">,
  cred: Credential,
  forUpdate: boolean,
  locale: Locale,
): Promise<(Extract<LookupResult, { ok: true }> & { id: string }) | Extract<LookupResult, { ok: false }>> {
  const lock = forUpdate ? " FOR UPDATE OF b" : "";
  if (cred.kind === "token") {
    const { rows } = await db.query<BookingRow>(`${VIEW_SQL} WHERE b.guest_token_hash = $1${lock}`, [hashGuestToken(cred.token)]);
    return rows[0] ? { ok: true, view: toView(rows[0], locale), id: rows[0].id } : { ok: false, error: "not_found" };
  }
  if (await isLocked(db, cred.bookingNo, cred.clientKey)) return { ok: false, error: "locked" };
  const { rows } = await db.query<BookingRow>(
    `${VIEW_SQL} WHERE b.booking_no = $1 AND b.guest_pin = $2 AND b.customer_phone_last4 = $3${lock}`,
    [cred.bookingNo, cred.pin, cred.last4],
  );
  if (rows[0]) return { ok: true, view: toView(rows[0], locale), id: rows[0].id };
  await db.query(`INSERT INTO guest_lookup_failures (booking_no, client_key) VALUES ($1, $2)`, [cred.bookingNo, cred.clientKey]);
  return { ok: false, error: "not_found" };
}

export async function lookupBooking(cred: Credential, locale: Locale = "ja"): Promise<LookupResult> {
  const r = await findByCredential(getPool(), cred, false, locale);
  return r.ok ? { ok: true, view: r.view } : r;
}

/** 本机 cookie 里保存的凭证 → 预约列表（新的在前） */
export async function listBookingsByTokens(tokens: string[], locale: Locale = "ja"): Promise<GuestBookingView[]> {
  if (tokens.length === 0) return [];
  const rows = await query<BookingRow>(`${VIEW_SQL} WHERE b.guest_token_hash = ANY($1::bytea[]) ORDER BY b.created_at DESC`, [
    tokens.map(hashGuestToken),
  ]);
  return rows.map((row) => toView(row, locale));
}

export type CancelResult = { ok: true; view: GuestBookingView } | { ok: false; message: string };

/** 客人网页取消：锁行 → 以数据库时间判规则 → 内核 terminate（审计记 guest/web）。 */
export async function cancelBooking(cred: Credential, locale: Locale = "ja"): Promise<CancelResult> {
  const t = guestMessages[locale];
  return withTransaction(async (c) => {
    const found = await findByCredential(c, cred, true, locale);
    if (!found.ok) {
      return {
        ok: false as const,
        message: found.error === "locked" ? t.errors.locked : t.errors.notFound,
      };
    }
    const { view, id } = found;
    if (!view.cancel.ok) {
      return {
        ok: false as const,
        message: view.cancel.reason === "too_late" ? t.errors.tooLateToCancel(view.shop.phone) : t.errors.notCancellable,
      };
    }
    await setActor(c, { id: null, role: "guest", source: "web" });
    await terminate(c, id!, "cancelled_by_customer", "お客様がWebでキャンセル");
    const after = await findByCredential(c, cred, false, locale);
    return {
      ok: true as const,
      view: after.ok ? after.view : { ...view, status: "cancelled_by_customer", statusLabel: t.status.cancelled_by_customer },
    };
  });
}



/** §10：只按本会员的显式归属读取订单。 */
export async function listMemberBookings(memberId: string, locale: Locale = "ja"): Promise<GuestBookingView[]> {
  const rows = await query<BookingRow>(`${VIEW_SQL} WHERE b.member_id = $1 ORDER BY b.created_at DESC`, [memberId]);
  return rows.map((row) => toView(row, locale));
}

/** 查询与认领共用预约凭证和失败限流，所有失败返回同一个结果。 */
export async function claimMemberBooking(member: Member, cred: Extract<Credential, { kind: "ref" }>): Promise<boolean> {
  return withTransaction(async (c) => {
    // 串行化对同一预约号的认领尝试，避免并发请求绕过失败计数。
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended('fengsu.member_claim:' || $1::text, 0))", [cred.bookingNo]);
    if (await isLocked(c, cred.bookingNo, cred.clientKey)) return false;
    await setActor(c, { id: null, role: "guest", source: "web" });
    const { rows: [claimed] } = await c.query<{ id: string; shop_id: string }>(
      `UPDATE bookings b SET member_id = $4, member_corporation_id = $5
        FROM shops s WHERE s.id = b.shop_id AND s.corporation_id = $5
         AND b.booking_no = $1 AND b.guest_pin = $2 AND b.customer_phone_last4 = $3
         AND b.member_id IS NULL AND b.pii_anonymized_at IS NULL RETURNING b.id, b.shop_id`,
      [cred.bookingNo, cred.pin, cred.last4, member.id, member.corporation_id],
    );
    if (!claimed) {
      await c.query("INSERT INTO guest_lookup_failures (booking_no, client_key) VALUES ($1, $2)", [cred.bookingNo, cred.clientKey]);
      return false;
    }
    await c.query(
      `INSERT INTO audit_logs (shop_id, action, target_type, target_id, detail)
       VALUES ($1, 'booking.member_claim', 'booking', $2, jsonb_build_object('member_id', $3::uuid))`,
      [claimed.shop_id, claimed.id, member.id],
    );
    return true;
  });
}

/** 券领取与核销沿用原预约凭证和失败限流。只返回供服务端核验的订单 ID。 */
export async function verifyCouponBooking(cred: Extract<Credential, { kind: "ref" }>): Promise<string | null> {
  return withTransaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended('fengsu.member_claim:' || $1::text, 0))", [cred.bookingNo]);
    const found = await findByCredential(c, cred, false, "ja");
    return found.ok ? found.id ?? null : null;
  });
}
