import { query } from "../db";
import { canAccessShop, type SessionUser } from "../authz";
import type { BookingChannel, BookingStatus } from "../booking/kernel";
import type { LineKind, NominationCode, QuoteLine } from "../pricing/engine";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { lineLabel } from "@/i18n/content";
import { summarize, TERMINAL_STATUSES, type BookingDetail, type ShopScope } from "./ledger";

/**
 * 基础日报（计划书 §5.2 财务报表一期部分、§15.4 营收记勤務店）。
 * 口径：营业日（30 小时制、店铺切换时刻）内「开始」的本店（勤務店）预约。
 *   - 売上＝对応完了单的报价快照总额（与 booking_settlements 的营收同源），按明细种类拆分
 *   - 入金・返金＝这些单的收款流水；未収＝売上 − 净入金
 *   - 取消与爽约按终止分支逐项计数，不混为「取消」
 * 店员可看本店当日〔推测〕；バック合计只给店长・本部・经理。
 */

export type DailyReport = {
  businessDate: string;
  completed: number;
  revenueYen: number;
  byLineKind: Partial<Record<LineKind, number>>;
  receivedYen: number;
  refundedYen: number;
  unpaidYen: number;
  unpaidBookings: number;
  averageYen: number | null;
  nominations: Partial<Record<NominationCode, number>>;
  channels: Record<BookingChannel, number>;
  terminals: Partial<Record<BookingStatus, number>>;
  open: number;
  ouenIn: number;
  byCast: { castId: string; stageName: string; isOuen: boolean; completed: number; revenueYen: number; nominated: number }[];
  byCourse: { label: string; count: number; amountYen: number }[];
  byOption: { label: string; count: number; amountYen: number }[];
  /** 店长・本部・经理才有；结算分录口径（冲正已抵消） */
  backYen: number | null;
  backPending: number | null;
};

const DAY = `b.starts_at >= ($2::date + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'
         AND b.starts_at <  ($2::date + 1 + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'`;

export async function getDailyReport(
  viewer: SessionUser,
  shop: ShopScope,
  businessDate: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<DailyReport | null> {
  if (!canAccessShop(viewer, shop) || !/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) return null;
  const params = [shop.id, businessDate, shop.dayCutoffHour];

  const bookings = await query<{
    id: string;
    status: BookingStatus;
    channel: BookingChannel;
    cast_id: string;
    stage_name: string;
    is_ouen: boolean;
    total_yen: number;
    nomination_code: NominationCode;
    lines: QuoteLine[];
    received_yen: number;
    refunded_yen: number;
  }>(
    `SELECT b.id, b.status, b.channel, b.cast_id, c.stage_name, b.is_ouen, q.total_yen, q.nomination_code, q.lines,
            ps.received_yen, ps.refunded_yen
       FROM bookings b
       JOIN casts c ON c.id = b.cast_id
       JOIN price_quotes q ON q.id = b.price_quote_id
       JOIN booking_payment_summary ps ON ps.booking_id = b.id
      WHERE b.shop_id = $1 AND ${DAY}
      ORDER BY c.sort, c.stage_name`,
    params,
  );

  const r: DailyReport = {
    businessDate,
    completed: 0,
    revenueYen: 0,
    byLineKind: {},
    receivedYen: 0,
    refundedYen: 0,
    unpaidYen: 0,
    unpaidBookings: 0,
    averageYen: null,
    nominations: {},
    channels: { web: 0, phone: 0, walk_in: 0 },
    terminals: {},
    open: 0,
    ouenIn: 0,
    byCast: [],
    byCourse: [],
    byOption: [],
    backYen: null,
    backPending: null,
  };
  const casts = new Map<string, DailyReport["byCast"][number]>();
  const courses = new Map<string, { label: string; count: number; amountYen: number }>();
  const options = new Map<string, { label: string; count: number; amountYen: number }>();

  for (const b of bookings) {
    r.channels[b.channel] += 1;
    if (TERMINAL_STATUSES.includes(b.status)) {
      r.terminals[b.status] = (r.terminals[b.status] ?? 0) + 1;
      continue;
    }
    if (b.status !== "completed") {
      r.open += 1;
      continue;
    }
    r.completed += 1;
    r.revenueYen += b.total_yen;
    r.receivedYen += b.received_yen;
    r.refundedYen += b.refunded_yen;
    const net = b.received_yen - b.refunded_yen;
    if (net < b.total_yen) {
      r.unpaidYen += b.total_yen - net;
      r.unpaidBookings += 1;
    }
    if (b.is_ouen) r.ouenIn += 1;
    r.nominations[b.nomination_code] = (r.nominations[b.nomination_code] ?? 0) + 1;
    for (const l of b.lines) {
      r.byLineKind[l.kind] = (r.byLineKind[l.kind] ?? 0) + l.amountYen;
      const bucket = l.kind === "course" ? courses : l.kind === "option" ? options : null;
      if (bucket) {
        const label = lineLabel(l, locale);
        const x = bucket.get(label) ?? { label, count: 0, amountYen: 0 };
        x.count += 1;
        x.amountYen += l.amountYen;
        bucket.set(label, x);
      }
    }
    const c = casts.get(b.cast_id) ?? {
      castId: b.cast_id,
      stageName: b.stage_name,
      isOuen: b.is_ouen,
      completed: 0,
      revenueYen: 0,
      nominated: 0,
    };
    c.completed += 1;
    c.revenueYen += b.total_yen;
    if (b.nomination_code !== "free") c.nominated += 1;
    casts.set(b.cast_id, c);
  }
  r.averageYen = r.completed > 0 ? Math.round(r.revenueYen / r.completed) : null;
  r.byCast = [...casts.values()];
  r.byCourse = [...courses.values()].sort((a, b) => b.amountYen - a.amountYen);
  r.byOption = [...options.values()].sort((a, b) => b.amountYen - a.amountYen);

  if (canAccessShop(viewer, shop, ["manager", "hq", "finance"])) {
    const [st] = await query<{ back_yen: string | null; pending: number }>(
      `SELECT sum(back_yen) AS back_yen, count(*) FILTER (WHERE back_yen IS NULL)::int AS pending
         FROM booking_settlements WHERE working_shop_id = $1 AND business_date = $2::date`,
      [shop.id, businessDate],
    );
    r.backYen = st.back_yen === null ? 0 : Number(st.back_yen);
    r.backPending = st.pending;
  }
  return r;
}

// ───────────────────────── 派单与在途 ─────────────────────────

export type DispatchBoardRow = {
  id: string;
  bookingNo: number;
  status: BookingStatus;
  castId: string;
  castName: string;
  isOuen: boolean;
  startsAt: Date;
  endsAt: Date;
  summary: string;
  areaName: string | null;
  venueKind: BookingDetail["venueKind"];
  venueName: string | null;
  confirmedAt: Date | null;
  dispatchedAt: Date | null;
  serviceStartedAt: Date | null;
  /** 同一女孩在本店的下一单（预计结束≠已结束：超时会影响它） */
  nextBooking: { id: string; bookingNo: number; startsAt: Date } | null;
};

const BOARD_KINDS = new Set(["course", "option", "extension"]);

/**
 * 派单与在途看板：本营业日（及之前未结束的）確定待派、派遣中、対応中。
 * 只看本店的单；下一单也只找本店的（她在他店的单不暴露，§15.5）。
 */
export async function getDispatchBoard(
  viewer: SessionUser,
  shop: ShopScope,
  businessDate: string,
  locale: Locale = DEFAULT_LOCALE,
): Promise<DispatchBoardRow[] | null> {
  if (!canAccessShop(viewer, shop)) return null;
  const rows = await query<{
    id: string;
    booking_no: string;
    status: BookingStatus;
    cast_id: string;
    stage_name: string;
    is_ouen: boolean;
    starts_at: Date;
    ends_at: Date;
    summary_lines: QuoteLine[];
    area_name: string | null;
    venue_kind: BookingDetail["venueKind"];
    venue_name: string | null;
    confirmed_at: Date | null;
    dispatched_at: Date | null;
    service_started_at: Date | null;
    next_id: string | null;
    next_no: string | null;
    next_starts_at: Date | null;
  }>(
    `SELECT b.id, b.booking_no, b.status, b.cast_id, c.stage_name, b.is_ouen, b.starts_at, b.ends_at, b.confirmed_at, b.dispatched_at,
            fs_l10n(da.name, da.name_zh, $4) AS area_name, b.venue_kind, b.venue_name,
            q.lines AS summary_lines, service.at AS service_started_at,
            n.id AS next_id, n.booking_no AS next_no, n.starts_at AS next_starts_at
       FROM bookings b
       JOIN casts c ON c.id = b.cast_id
       JOIN price_quotes q ON q.id = b.price_quote_id
       -- The quote constraint keeps its area ID equal to the booking's area ID.
       LEFT JOIN shop_dispatch_areas da ON da.id = b.dispatch_area_id AND da.shop_id = b.shop_id
       LEFT JOIN LATERAL (
         SELECT e.at FROM booking_events e
          WHERE b.status = 'in_service' AND e.booking_id = b.id
            AND e.kind = 'status' AND e.to_status = 'in_service'
          ORDER BY e.id DESC LIMIT 1) service ON true
       LEFT JOIN LATERAL (
         SELECT n.id, n.booking_no, n.starts_at FROM bookings n
          WHERE n.shop_id = b.shop_id AND n.cast_id = b.cast_id AND n.starts_at >= b.ends_at
            AND n.status IN ('hold_awaiting_call', 'calling', 'confirmed')
          ORDER BY n.starts_at LIMIT 1) n ON true
      WHERE b.shop_id = $1
        AND (b.status IN ('dispatched', 'in_service')
             OR (b.status = 'confirmed' AND b.starts_at < ($2::date + 1 + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'))
      ORDER BY b.starts_at, b.booking_no`,
    [shop.id, businessDate, shop.dayCutoffHour, locale],
  );
  return rows.map((r) => ({
    id: r.id,
    bookingNo: Number(r.booking_no),
    status: r.status,
    castId: r.cast_id,
    castName: r.stage_name,
    isOuen: r.is_ouen,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    summary: summarize(r.summary_lines ?? [], locale, BOARD_KINDS),
    areaName: r.area_name,
    venueKind: r.venue_kind,
    venueName: r.venue_name,
    confirmedAt: r.confirmed_at,
    dispatchedAt: r.dispatched_at,
    serviceStartedAt: r.service_started_at,
    nextBooking: r.next_id ? { id: r.next_id, bookingNo: Number(r.next_no), startsAt: r.next_starts_at as Date } : null,
  }));
}


/** 按开始时刻归属营业日，已完成的订单也计入当日派遣总数。 */
export async function countTodayDispatches(
  viewer: SessionUser,
  shop: ShopScope,
  businessDate: string,
): Promise<number | null> {
  if (!canAccessShop(viewer, shop)) return null;
  const [row] = await query<{ total: number }>(
    `SELECT count(*)::int AS total FROM bookings
      WHERE shop_id = $1 AND status IN ('confirmed', 'dispatched', 'in_service', 'completed')
        AND starts_at >= ($2::date + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'
        AND starts_at < ($2::date + 1 + make_interval(hours => $3)) AT TIME ZONE 'Asia/Tokyo'`,
    [shop.id, businessDate, shop.dayCutoffHour],
  );
  return row.total;
}
