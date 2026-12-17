import "server-only";
import { cache } from "react";
import { query, getPool } from "../db";
import { loadEffectivePriceBook } from "../pricing/repo";
import { basePrice, NOMINATION_CODES, type PriceBook } from "../pricing/engine";
import { markFor, shopMark, type Range, type ShopMark, type SlotInput, type SlotMark, type WebWindow } from "@/lib/availability";
import { addDays, businessDateOf, businessSlots, fromBusinessMinutes } from "@/lib/time/tokyo";
import { getSiteShop, siteCastCondition, siteShopCondition, type ShopRow } from "../shops";
import type { Locale } from "@/i18n/config";

/**
 * 客人端时间表的数据装配（计划书 §1.1 时间表网格、§6 空档）。
 * 「有出勤」≠「可预约」：空档 = cast_free_ranges，再叠加新单自身的前后缓冲与网页接单条件。
 */

export type BookingSettings = {
  holdMinutes: number;
  advanceBookingDays: number;
  minPrepMinutes: number;
  minCallbackWindowMinutes: number;
  preBufferMinutes: number;
  postBufferMinutes: number;
  staffedFromMinute: number | null;
  staffedToMinute: number | null;
  guestCancelCutoffMinutes: number;
};

/**
 * 同一请求内按「店铺×分钟」复用价格簿（展示用；下单仍由 createPriceQuote 在事务里重新读取）。
 * React cache 只在服务端组件渲染期内生效，其它场景直接透传。
 */
const priceBookCached = cache((shopId: string, atMinuteMs: number) => loadEffectivePriceBook(getPool(), shopId, new Date(atMinuteMs)));
export const displayPriceBook = (shopId: string, at: Date) => priceBookCached(shopId, Math.floor(at.getTime() / 60_000) * 60_000);

type TimetableShop = Pick<
  ShopRow,
  "id" | "open_minute" | "close_minute" | "day_cutoff_hour" | "slot_minutes" | "accepting_reservations"
>;

export const loadBookingSettings = cache(async function loadBookingSettings(shopId: string): Promise<BookingSettings> {
  const [r] = await query<{
    hold_minutes: number;
    advance_booking_days: number;
    min_prep_minutes: number;
    min_callback_window_minutes: number;
    pre_buffer_minutes: number;
    post_buffer_minutes: number;
    staffed_from_minute: number | null;
    staffed_to_minute: number | null;
    guest_cancel_cutoff_minutes: number;
  }>(`SELECT * FROM booking_shop_settings WHERE shop_id = $1`, [shopId]);
  if (!r) throw new Error(`booking settings missing for shop ${shopId}`);
  return {
    holdMinutes: r.hold_minutes,
    advanceBookingDays: r.advance_booking_days,
    minPrepMinutes: r.min_prep_minutes,
    minCallbackWindowMinutes: r.min_callback_window_minutes,
    preBufferMinutes: r.pre_buffer_minutes,
    postBufferMinutes: r.post_buffer_minutes,
    staffedFromMinute: r.staffed_from_minute,
    staffedToMinute: r.staffed_to_minute,
    guestCancelCutoffMinutes: r.guest_cancel_cutoff_minutes,
  };
});

/** 网页接单窗口：与内核 booking_create_hold 同口径（值班时段取「此刻所在营业日」的值班区间）。 */
export function webWindowFor(shop: TimetableShop, st: BookingSettings, now: Date, hasPriceBook: boolean): WebWindow {
  const day = businessDateOf(now, shop.day_cutoff_hour);
  const from = fromBusinessMinutes(day, st.staffedFromMinute ?? shop.open_minute);
  const to = fromBusinessMinutes(day, st.staffedToMinute ?? shop.close_minute);
  const staffed = shop.accepting_reservations && hasPriceBook && now >= from && now < to;
  return {
    now,
    advanceUntil: fromBusinessMinutes(addDays(day, st.advanceBookingDays), shop.day_cutoff_hour * 60),
    minPrepMinutes: st.minPrepMinutes,
    holdMinutes: st.holdMinutes,
    minCallbackWindowMinutes: st.minCallbackWindowMinutes,
    staffedTo: staffed ? to : null,
  };
}

/** 本店最短コース（○ 判定按「至少能约最短コース」） */
export function shortestCourseMinutes(book: PriceBook | null): number | null {
  if (!book || book.courses.length === 0) return null;
  return Math.min(...book.courses.map((c) => c.minutes));
}

/** 指定女孩们在本店、某区间内的空档与（全连锁）占用。 */
export async function loadCastRanges(
  shopId: string,
  castIds: string[],
  from: Date,
  to: Date,
  postBufferMinutes: number,
): Promise<Map<string, { free: Range[]; busy: Range[] }>> {
  const map = new Map<string, { free: Range[]; busy: Range[] }>();
  for (const id of castIds) map.set(id, { free: [], busy: [] });
  if (castIds.length === 0) return map;
  // 缓冲可伸出班次，占用要多取一段
  const padFrom = new Date(from.getTime() - 6 * 3600_000);
  const padTo = new Date(to.getTime() + 6 * 3600_000);
  const [free, busy] = await Promise.all([
    query<{ cast_id: string; lo: Date; hi: Date }>(
      `SELECT c AS cast_id, lower(r) AS lo, upper(r) AS hi
         FROM unnest($1::uuid[]) AS c, unnest(cast_free_ranges(c, $2, tstzrange($3, $4, '[)'))) AS r`,
      [castIds, shopId, from, to],
    ),
    // 派遣中/接客中且已过预计结束：未确认结束不当作「马上可约」（§6.6），先按「现在＋整理缓冲＋一格」占着
    query<{ cast_id: string; lo: Date; hi: Date }>(
      `SELECT cast_id, lower(occupied) AS lo,
              CASE WHEN status IN ('dispatched', 'in_service')
                   THEN greatest(upper(occupied), now() + make_interval(mins => $4 + 30))
                   ELSE upper(occupied) END AS hi
         FROM bookings
        WHERE cast_id = ANY($1::uuid[]) AND booking_status_occupies(status) AND occupied && tstzrange($2, $3, '[)')
       UNION ALL
       SELECT cast_id, lower(period), upper(period) FROM cast_absences
        WHERE cast_id = ANY($1::uuid[]) AND lifted_at IS NULL AND period && tstzrange($2, $3, '[)')`,
      [castIds, padFrom, padTo, postBufferMinutes],
    ),
  ]);
  for (const r of free) map.get(r.cast_id)?.free.push({ from: r.lo, to: r.hi });
  for (const r of busy) map.get(r.cast_id)?.busy.push({ from: r.lo, to: r.hi });
  return map;
}

export type SlotCell = { start: Date; mark: SlotMark; waitlist?: boolean };
export type ShopSlotRow = { start: Date; mark: ShopMark; openCount: number };

export type ShopDayTimetable = {
  date: string;
  slots: ShopSlotRow[];
  /** 女孩 → 当天本店各格 */
  byCast: Map<string, SlotCell[]>;
  webOpenNow: boolean;
};

/** 店铺级时间表：营业时间内每格，统计可约人数（◎○△TEL-）。 */
export async function getShopDayTimetable(shop: TimetableShop, date: string, now: Date): Promise<ShopDayTimetable> {
  const dayFrom = fromBusinessMinutes(date, shop.open_minute);
  const dayTo = fromBusinessMinutes(date, shop.close_minute);
  const [st, book, casts] = await Promise.all([
    loadBookingSettings(shop.id),
    displayPriceBook(shop.id, now),
    query<{ cast_id: string }>(
      // B-3 返工：所属店非公开（演示店）的女孩不进时间表，mark/openCount 不被她撑数
      `SELECT DISTINCT sh.cast_id FROM shifts sh JOIN casts c ON c.id = sh.cast_id
         JOIN shops home ON home.id = c.home_shop_id
        WHERE sh.shop_id = $1 AND sh.status = 'confirmed' AND c.status = 'active' AND c.profile_public
          AND ${siteCastCondition("c", "home", "$1")}
          AND sh.period && tstzrange($2, $3, '[)')`,
      [shop.id, dayFrom, dayTo],
    ),
  ]);
  const minutes = shortestCourseMinutes(book);
  const web = webWindowFor(shop, st, now, minutes !== null);
  const starts = businessSlots(shop.open_minute, shop.close_minute, shop.slot_minutes).map((m) =>
    fromBusinessMinutes(date, m),
  );
  const ranges = await loadCastRanges(shop.id, casts.map((c) => c.cast_id), dayFrom, dayTo, st.postBufferMinutes);
  const byCast = new Map<string, SlotCell[]>();
  for (const [castId, r] of ranges) {
    const input: SlotInput = { ...r, preBufferMinutes: st.preBufferMinutes, postBufferMinutes: st.postBufferMinutes, web };
    byCast.set(
      castId,
      starts.map((start) => ({ start, mark: minutes === null ? "none" : markFor(start, minutes, input) })),
    );
  }
  const slots = starts.map((start, i) => {
    const marks = [...byCast.values()].map((cells) => cells[i].mark);
    return { start, mark: shopMark(marks), openCount: marks.filter((m) => m === "open").length };
  });
  return { date, slots, byCast, webOpenNow: web.staffedTo !== null };
}

export type CastSegment = {
  shop: { id: string; slug: string; name: string };
  shiftFrom: Date;
  shiftTo: Date;
  cells: SlotCell[];
};

/**
 * 女孩个人页时间表：某营业日她在本店的班次分段，每段只列班次内的格子。
 * 营业日按本店切换时刻判定。
 */
export async function getCastDaySegments(castId: string, date: string, now: Date, locale: Locale = "ja"): Promise<CastSegment[]> {
  const site = await getSiteShop();
  const shifts = await query<{
    shop_id: string;
    slug: string;
    name: string;
    lo: Date;
    hi: Date;
    open_minute: number;
    close_minute: number;
    day_cutoff_hour: number;
    slot_minutes: number;
    accepting_reservations: boolean;
  }>(
    `SELECT s.id AS shop_id, s.slug, fs_l10n(s.name, s.name_zh, $3) AS name, lower(sh.period) AS lo, upper(sh.period) AS hi,
            s.open_minute, s.close_minute, s.day_cutoff_hour, s.slot_minutes, s.accepting_reservations
       FROM shifts sh JOIN shops s ON s.id = sh.shop_id
      WHERE sh.cast_id = $1 AND sh.status = 'confirmed' AND ${siteShopCondition("s", "$4")}
        AND to_char((lower(sh.period) AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => s.day_cutoff_hour), 'YYYY-MM-DD') = $2
      ORDER BY lower(sh.period)`,
    [castId, date, locale, site?.id ?? null],
  );
  return Promise.all(
    shifts.map(async (sh): Promise<CastSegment> => {
      const shop: TimetableShop = {
        id: sh.shop_id,
        open_minute: sh.open_minute,
        close_minute: sh.close_minute,
        day_cutoff_hour: sh.day_cutoff_hour,
        slot_minutes: sh.slot_minutes,
        accepting_reservations: sh.accepting_reservations,
      };
      const [st, book] = await Promise.all([loadBookingSettings(sh.shop_id), displayPriceBook(sh.shop_id, now)]);
      const minutes = shortestCourseMinutes(book);
      const web = webWindowFor(shop, st, now, minutes !== null);
      const ranges = (await loadCastRanges(sh.shop_id, [castId], sh.lo, sh.hi, st.postBufferMinutes)).get(castId)!;
      const input: SlotInput = { ...ranges, preBufferMinutes: st.preBufferMinutes, postBufferMinutes: st.postBufferMinutes, web };
      const starts = businessSlots(sh.open_minute, sh.close_minute, sh.slot_minutes)
        .map((m) => fromBusinessMinutes(date, m))
        .filter((start) => start >= sh.lo && start < sh.hi && (!web.advanceUntil || start < web.advanceUntil));
      const closed = minutes === null || starts.length === 0 ? [] : await query<{ start: Date }>(
        `SELECT start FROM unnest($3::timestamptz[]) AS slots(start)
          WHERE fs_waitlist_eligible($1, $2, tstzrange(start, start + make_interval(mins => $4), '[)'))
            AND fs_waitlist_blocked($2, tstzrange(start - make_interval(mins => $5),
                                                 start + make_interval(mins => $4 + $6), '[)'))`,
        [sh.shop_id, castId, starts, minutes, st.preBufferMinutes, st.postBufferMinutes],
      );
      const waitlist = new Set(closed.map((cell) => +cell.start));
      const cells = starts.map((start) => ({
        start, mark: minutes === null ? ("none" as const) : markFor(start, minutes, input),
        waitlist: waitlist.has(+start),
      }));
      return {
        shop: { id: sh.shop_id, slug: sh.slug, name: sh.name },
        shiftFrom: sh.lo,
        shiftTo: sh.hi,
        cells,
      };
    }),
  ).then((segments) => segments.filter((s) => s.cells.length > 0));
}

/** 客人端状态徽章：由班表＋预约推导，不人工维护（§1.1 即ヒメ、§6.6） */
export type CastBadge =
  | { kind: "working" }
  | { kind: "next"; at: Date; immediate?: boolean }
  | { kind: "tel" }
  | { kind: "closed" }
  | { kind: "off"; nextDate: string | null };

/** 派遣中/接客中的女孩 */
export async function loadWorkingCastIds(castIds: string[]): Promise<Set<string>> {
  if (castIds.length === 0) return new Set();
  const rows = await query<{ cast_id: string }>(
    `SELECT DISTINCT cast_id FROM bookings
      WHERE cast_id = ANY($1::uuid[]) AND status IN ('dispatched', 'in_service') AND starts_at <= now() + interval '1 hour'`,
    [castIds],
  );
  return new Set(rows.map((r) => r.cast_id));
}

/** 本店今日的徽章：工作中 > 次回 HH:MM～ > TEL > 受付終了（今日有班但已无空档）> 休み（附下次出勤日） */
export async function getShopCastBadges(
  shop: TimetableShop,
  castIds: string[],
  now: Date,
  today: ShopDayTimetable,
): Promise<Map<string, CastBadge>> {
  const off = castIds.filter((id) => !today.byCast.has(id));
  const nextDates = new Map<string, string>();
  const [working, rows] = await Promise.all([
    loadWorkingCastIds(castIds),
    off.length === 0
      ? Promise.resolve([])
      : query<{ cast_id: string; d: string }>(
      `SELECT sh.cast_id,
              min(to_char((lower(sh.period) AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => $3), 'YYYY-MM-DD')) AS d
         FROM shifts sh
        WHERE sh.shop_id = $1 AND sh.cast_id = ANY($2::uuid[]) AND sh.status = 'confirmed' AND lower(sh.period) > now()
          AND lower(sh.period) < now() + interval '14 days'
        GROUP BY sh.cast_id`,
          [shop.id, off, shop.day_cutoff_hour],
        ),
  ]);
  for (const r of rows) nextDates.set(r.cast_id, r.d);
  const open = castIds.flatMap((id) => {
    if (working.has(id)) return [];
    const cell = today.byCast.get(id)?.find((c) => c.mark === "open");
    return cell ? [{ id, at: cell.start }] : [];
  });
  const immediate = new Set((open.length ? await query<{ cast_id: string }>(
    `SELECT cast_id FROM unnest($2::uuid[], $3::timestamptz[]) AS candidate(cast_id, starts_at)
      WHERE fs_coupon_immediate($1, cast_id, starts_at, $4)`,
    [shop.id, open.map((c) => c.id), open.map((c) => c.at), now],
  ) : []).map((r) => r.cast_id));
  const out = new Map<string, CastBadge>();
  for (const id of castIds) {
    const cells = today.byCast.get(id);
    if (working.has(id)) out.set(id, { kind: "working" });
    else if (!cells) out.set(id, { kind: "off", nextDate: nextDates.get(id) ?? null });
    else {
      const open = cells.find((c) => c.mark === "open");
      if (open) out.set(id, { kind: "next", at: open.start, immediate: immediate.has(id) });
      else if (cells.some((c) => c.mark === "tel")) out.set(id, { kind: "tel" });
      else out.set(id, { kind: "closed" });
    }
  }
  return out;
}

/**
 * 「基本料金 ○円～」＝最安コース＋最便宜的指名料＋特別指名料（CH 2026-11 口径），
 * 用计价引擎 basePrice 计算——与下单计价同源（§0-3）。
 */
export function fromPriceYen(book: PriceBook | null, castId: string): number | null {
  if (!book || book.courses.length === 0) return null;
  const codes = NOMINATION_CODES.filter((c) => c !== "free" && book.nominations[c] !== undefined);
  if (codes.length === 0) return null;
  const prices = book.courses.flatMap((c) => codes.map((code) => basePrice(book, { courseId: c.courseId, nomination: code, castId })));
  return Math.min(...prices);
}

/** 7 天日期（营业日） */
export function weekDates(now: Date, cutoffHour: number): string[] {
  const today = businessDateOf(now, cutoffHour);
  return Array.from({ length: 7 }, (_, i) => addDays(today, i));
}
