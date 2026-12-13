import { query } from "./db";
import { addDays, fromBusinessMinutes } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { l10n } from "@/i18n/content";
import { isSingleShopSite, publicCastSql, publicShopSql, siteShopSlug } from "./site-shop";

export type BusinessType = "store" | "dispatch";

export type ShopRow = {
  id: string;
  corporation_id: string;
  slug: string;
  name: string;
  /** 中文店名（未录入为 null，显示回退 name） */
  name_zh: string | null;
  genre: string;
  prefecture: string;
  city: string;
  area_label: string;
  phone: string;
  business_type: BusinessType;
  public_address: string | null;
  open_minute: number;
  close_minute: number;
  day_cutoff_hour: number;
  slot_minutes: number;
  accepting_reservations: boolean;
  is_public: boolean;
  show_ouen_badge: boolean;
  area_slug: string | null;
  genre_slug: string | null;
  /** 店舗コンセプト文（店舗页コンセプト区、管理端可編集） */
  concept?: string | null;
  concept_zh?: string | null;
  /** 其余中文列（NULL＝回退日文，docs/i18n.md §6） */
  genre_zh?: string | null;
  prefecture_zh?: string | null;
  city_zh?: string | null;
  area_label_zh?: string | null;
  public_address_zh?: string | null;
};

/** 前台可见的店铺信息。地址/派遣エリア只由 business_type 推导（业态开关）。 */
export type PublicShopView = {
  id: string;
  slug: string;
  name: string;
  genre: string;
  prefecture: string;
  city: string;
  areaLabel: string;
  phone: string;
  businessType: BusinessType;
  businessTypeLabel: string;
  location:
    | { mode: "address"; address: string }
    | { mode: "dispatch"; areas: string[] };
  openMinute: number;
  closeMinute: number;
  dayCutoffHour: number;
  slotMinutes: number;
  acceptingReservations: boolean;
  /** 本店前台是否给応援女孩打「応援」标记（管理端开关，默认显示） */
  showOuenBadge: boolean;
  /** エリア着陆页 /area/<areaSlug>（null = 未设定） */
  areaSlug: string | null;
  genreSlug: string | null;
  /** 店舗コンセプト文（未設定は null、区ごと出さない） */
  concept: string | null;
};

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  store: "店舗型",
  dispatch: "無店舗型（派遣）",
};
const BUSINESS_TYPE_LABELS_ZH: Record<BusinessType, string> = { store: "店铺型", dispatch: "无店铺型（派遣）" };

/**
 * 业态开关的唯一实现点：
 * - 店舗型：显示到店地址。
 * - 無店舗型：绝不输出地址（即使库里有值——办公点/待机点不许被当成到店地址），改显示派遣エリア。
 */
export function toPublicShopView(shop: ShopRow, dispatchAreas: string[], locale: Locale = "ja"): PublicShopView {
  const location: PublicShopView["location"] =
    shop.business_type === "store" && shop.public_address
      ? { mode: "address", address: l10n(shop.public_address, shop.public_address_zh, locale) }
      : { mode: "dispatch", areas: dispatchAreas };
  return {
    id: shop.id,
    slug: shop.slug,
    name: l10n(shop.name, shop.name_zh, locale),
    genre: l10n(shop.genre, shop.genre_zh, locale),
    prefecture: l10n(shop.prefecture, shop.prefecture_zh, locale),
    city: l10n(shop.city, shop.city_zh, locale),
    areaLabel: l10n(shop.area_label, shop.area_label_zh, locale),
    phone: shop.phone,
    businessType: shop.business_type,
    businessTypeLabel: (locale === "zh" ? BUSINESS_TYPE_LABELS_ZH : BUSINESS_TYPE_LABELS)[shop.business_type],
    location,
    openMinute: shop.open_minute,
    closeMinute: shop.close_minute,
    dayCutoffHour: shop.day_cutoff_hour,
    slotMinutes: shop.slot_minutes,
    acceptingReservations: shop.accepting_reservations,
    // 一店一站不打「応援」标记：标记本身就暗示还有其他分店
    showOuenBadge: shop.show_ouen_badge && !isSingleShopSite(),
    areaSlug: shop.area_slug,
    genreSlug: shop.genre_slug,
    concept: l10n(shop.concept ?? null, shop.concept_zh, locale),
  };
}

const SHOP_COLUMNS = `s.id, s.corporation_id, s.slug, s.name, s.name_zh, s.genre, s.prefecture, s.city, s.area_label,
  s.phone, s.business_type, s.public_address, s.open_minute, s.close_minute, s.day_cutoff_hour,
  s.slot_minutes, s.accepting_reservations, s.is_public, s.show_ouen_badge, s.area_slug, s.genre_slug,
  s.genre_zh, s.prefecture_zh, s.city_zh, s.area_label_zh, s.public_address_zh, s.concept, s.concept_zh`;

async function dispatchAreasByShop(shopIds: string[], locale: Locale = "ja"): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (shopIds.length === 0) return map;
  const rows = await query<{ shop_id: string; name: string }>(
    `SELECT shop_id, fs_l10n(name, name_zh, $2) AS name FROM shop_dispatch_areas WHERE shop_id = ANY($1) ORDER BY sort, shop_dispatch_areas.name`,
    [shopIds, locale],
  );
  for (const r of rows) map.set(r.shop_id, [...(map.get(r.shop_id) ?? []), r.name]);
  return map;
}

/** 某营业日 [open, close) 的绝对区间（营业日 businessDate） */
export function businessDayRange(shop: Pick<ShopRow, "open_minute" | "close_minute">, businessDate: string) {
  return {
    from: fromBusinessMinutes(businessDate, shop.open_minute),
    to: fromBusinessMinutes(businessDate, shop.close_minute),
  };
}

export type PublicShopListItem = PublicShopView & { todayCastCount: number };

/** 集团首页店铺列表（不排名，按 slug 固定顺序）。todayCastCount = 该营业日在本店有已确认出勤的公开女孩数（含応援）。 */
export async function listPublicShops(businessDate: string, locale: Locale = "ja"): Promise<PublicShopListItem[]> {
  const shops = await query<ShopRow & { today_cast_count: number }>(
    `SELECT ${SHOP_COLUMNS},
       (SELECT count(DISTINCT sh.cast_id)::int
          FROM shifts sh JOIN casts c ON c.id = sh.cast_id
         WHERE sh.shop_id = s.id AND sh.status = 'confirmed' AND c.profile_public AND c.status = 'active'
           AND sh.period && tstzrange(
                 ($1::date + make_interval(mins => s.open_minute))::timestamp AT TIME ZONE 'Asia/Tokyo',
                 ($1::date + make_interval(mins => s.close_minute))::timestamp AT TIME ZONE 'Asia/Tokyo')
       ) AS today_cast_count
     FROM shops s WHERE ${publicShopSql("s")} ORDER BY s.slug`,
    [businessDate],
  );
  const areas = await dispatchAreasByShop(shops.map((s) => s.id), locale);
  return shops.map((s) => ({
    ...toPublicShopView(s, areas.get(s.id) ?? [], locale),
    todayCastCount: s.today_cast_count,
  }));
}

export async function getPublicShopBySlug(slug: string, locale: Locale = "ja"): Promise<PublicShopView | null> {
  const [shop] = await query<ShopRow>(`SELECT ${SHOP_COLUMNS} FROM shops s WHERE s.slug = $1 AND ${publicShopSql("s")}`, [
    slug,
  ]);
  if (!shop) return null;
  const areas = await dispatchAreasByShop([shop.id], locale);
  return toPublicShopView(shop, areas.get(shop.id) ?? [], locale);
}

export async function getShopById(id: string): Promise<ShopRow | null> {
  const [shop] = await query<ShopRow>(`SELECT ${SHOP_COLUMNS} FROM shops s WHERE s.id = $1`, [id]);
  return shop ?? null;
}

// ───────────────────────── 女孩与出勤（计划书 §15：一人一身份，班次带勤務店） ─────────────────────────

export type ShiftStatus = "requested" | "confirmed" | "rejected" | "cancelled" | "frozen";
export type ShiftCell = { shiftId: string; from: Date; to: Date; status: ShiftStatus; isOuen: boolean };

export type CastWeekRow = {
  castId: string;
  stageName: string;
  age: number;
  heightCm: number | null;
  catchCopy: string | null;
  profilePublic: boolean;
  homeShopId: string;
  /** 她的所属店不是本店（在本店是応援出勤） */
  ouenHere: boolean;
  /** key = 营业日 "YYYY-MM-DD"；只含本店（勤務店）的班次 */
  shifts: Record<string, ShiftCell[]>;
};

type ShiftQueryRow = {
  id: string;
  cast_id: string;
  starts_at: Date;
  ends_at: Date;
  status: ShiftStatus;
  is_ouen: boolean;
  business_date: string;
};

type CastRow = {
  id: string;
  stage_name: string;
  age: number;
  height_cm: number | null;
  catch_copy: string | null;
  profile_public: boolean;
  home_shop_id: string;
};

/**
 * 某店 N 天的出勤表（女孩×营业日），按「勤務店」取：
 * 本店所属的女孩 + 区间内在本店有班次的応援女孩（ouenHere=true）。班次只显示本店的。
 * publicOnly=true（客人端）只含公开资料的女孩与已生效班次；false（管理端）另含申请中与请假冻结的班次。
 */
export async function getShopWeekBoard(
  shop: Pick<ShopRow, "id" | "day_cutoff_hour">,
  startDate: string,
  days: number,
  { publicOnly, locale = "ja" }: { publicOnly: boolean; locale?: Locale },
): Promise<{ dates: string[]; casts: CastWeekRow[] }> {
  const dates = Array.from({ length: days }, (_, i) => addDays(startDate, i));
  const rangeFrom = fromBusinessMinutes(startDate, shop.day_cutoff_hour * 60);
  const rangeTo = fromBusinessMinutes(addDays(startDate, days), shop.day_cutoff_hour * 60);
  const statuses: ShiftStatus[] = publicOnly ? ["confirmed"] : ["requested", "confirmed", "frozen"];

  const shifts = await query<ShiftQueryRow>(
    `SELECT sh.id, sh.cast_id, lower(sh.period) AS starts_at, upper(sh.period) AS ends_at, sh.status, sh.is_ouen,
            to_char((lower(sh.period) AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => $4), 'YYYY-MM-DD')
              AS business_date
       FROM shifts sh
      WHERE sh.shop_id = $1 AND sh.period && tstzrange($2, $3) AND sh.status = ANY($5::text[])
      ORDER BY lower(sh.period)`,
    [shop.id, rangeFrom, rangeTo, shop.day_cutoff_hour, statuses],
  );

  const casts = await query<CastRow>(
    `SELECT id, stage_name, age, height_cm, fs_l10n(catch_copy, catch_copy_zh, $4) AS catch_copy, profile_public, home_shop_id
       FROM casts
      WHERE status = 'active' AND ($2::boolean = false OR profile_public)
        AND (home_shop_id = $1 OR id = ANY($3::uuid[]))
      ORDER BY (home_shop_id <> $1), sort, stage_name`,
    [shop.id, publicOnly, [...new Set(shifts.map((x) => x.cast_id))], locale],
  );

  const byCast = new Map<string, Record<string, ShiftCell[]>>();
  for (const x of shifts) {
    const rec = byCast.get(x.cast_id) ?? {};
    (rec[x.business_date] ??= []).push({
      shiftId: x.id,
      from: x.starts_at,
      to: x.ends_at,
      status: x.status,
      isOuen: x.is_ouen,
    });
    byCast.set(x.cast_id, rec);
  }

  return {
    dates,
    casts: casts.map((c) => ({
      castId: c.id,
      stageName: c.stage_name,
      age: c.age,
      heightCm: c.height_cm,
      catchCopy: c.catch_copy,
      profilePublic: c.profile_public,
      homeShopId: c.home_shop_id,
      ouenHere: c.home_shop_id !== shop.id,
      shifts: byCast.get(c.id) ?? {},
    })),
  };
}

export type PublicCastShift = {
  shopId: string;
  shopSlug: string;
  shopName: string;
  dayCutoffHour: number;
  businessDate: string;
  from: Date;
  to: Date;
  isOuen: boolean;
};

export type PublicCastProfile = {
  castId: string;
  stageName: string;
  age: number;
  heightCm: number | null;
  catchCopy: string | null;
  homeShop: { id: string; slug: string; name: string };
  /** 日期区间内她在各（公开）店的已生效班次，按时间排序——同一天可能上午 A 店、晚上 B 店 */
  shifts: PublicCastShift[];
};

/**
 * 女孩个人页（全连锁只有一个，计划书 §15.3）：公开资料 + 区间内在各店的出勤（标明店铺）。
 * 未公开/退店/所属店未公开 → null。
 */
export async function getPublicCastProfile(
  castId: string,
  from: Date,
  to: Date,
  locale: Locale = "ja",
): Promise<PublicCastProfile | null> {
  if (!/^[0-9a-f-]{36}$/i.test(castId)) return null;
  const [c] = await query<CastRow & { home_slug: string; home_name: string }>(
    `SELECT c.id, c.stage_name, c.age, c.height_cm, fs_l10n(c.catch_copy, c.catch_copy_zh, $2) AS catch_copy,
            c.profile_public, c.home_shop_id, s.slug AS home_slug, fs_l10n(s.name, s.name_zh, $2) AS home_name
       FROM casts c JOIN shops s ON s.id = c.home_shop_id
      WHERE c.id = $1 AND c.status = 'active' AND c.profile_public AND ${publicCastSql("c", "s")}`,
    [castId, locale],
  );
  if (!c) return null;
  const shifts = await query<{
    shop_id: string;
    slug: string;
    name: string;
    day_cutoff_hour: number;
    starts_at: Date;
    ends_at: Date;
    is_ouen: boolean;
    business_date: string;
  }>(
    `SELECT s.id AS shop_id, s.slug, fs_l10n(s.name, s.name_zh, $4) AS name, s.day_cutoff_hour, lower(sh.period) AS starts_at,
            upper(sh.period) AS ends_at, sh.is_ouen,
            to_char((lower(sh.period) AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => s.day_cutoff_hour),
                    'YYYY-MM-DD') AS business_date
       FROM shifts sh JOIN shops s ON s.id = sh.shop_id
      WHERE sh.cast_id = $1 AND sh.status = 'confirmed' AND ${publicShopSql("s")} AND sh.period && tstzrange($2, $3)
      ORDER BY lower(sh.period)`,
    [castId, from, to, locale],
  );
  // 一店一站：応援来本店的女孩在本站也只以本店名义出现（不暴露她的所属分店）
  const site = siteShopSlug();
  let homeShop = { id: c.home_shop_id, slug: c.home_slug, name: c.home_name };
  if (site && c.home_slug !== site) {
    const siteShop = await getPublicShopBySlug(site, locale);
    if (!siteShop) return null;
    homeShop = { id: siteShop.id, slug: siteShop.slug, name: siteShop.name };
  }
  return {
    castId: c.id,
    stageName: c.stage_name,
    age: c.age,
    heightCm: c.height_cm,
    catchCopy: c.catch_copy,
    homeShop,
    shifts: shifts.map((x) => ({
      shopId: x.shop_id,
      shopSlug: x.slug,
      shopName: x.name,
      dayCutoffHour: x.day_cutoff_hour,
      businessDate: x.business_date,
      from: x.starts_at,
      to: x.ends_at,
      isOuen: x.is_ouen && !site,
    })),
  };
}

export type CastShiftItem = {
  shiftId: string;
  shopName: string;
  shopSlug: string;
  from: Date;
  to: Date;
  status: ShiftStatus;
  isOuen: boolean;
  /** 応援班次：本人的回应（pending/acknowledged/objected）；非応援为 null */
  castResponse: "pending" | "acknowledged" | "objected" | null;
  dayCutoffHour: number;
};

/** 女孩本人跨店的出勤（女孩端「我的班表」），只按 cast_id 取，看不到他人数据。 */
export async function getMyShifts(castId: string, from: Date, to: Date): Promise<CastShiftItem[]> {
  const rows = await query<{
    id: string;
    shop_name: string;
    shop_slug: string;
    starts_at: Date;
    ends_at: Date;
    status: ShiftStatus;
    is_ouen: boolean;
    cast_response: CastShiftItem["castResponse"];
    day_cutoff_hour: number;
  }>(
    `SELECT sh.id, s.name AS shop_name, s.slug AS shop_slug, lower(sh.period) AS starts_at,
            upper(sh.period) AS ends_at, sh.status, sh.is_ouen, sh.cast_response, s.day_cutoff_hour
       FROM shifts sh
       JOIN shops s ON s.id = sh.shop_id
      WHERE sh.cast_id = $1 AND sh.status IN ('requested', 'confirmed', 'frozen') AND sh.period && tstzrange($2, $3)
      ORDER BY lower(sh.period)`,
    [castId, from, to],
  );
  return rows.map((r) => ({
    shiftId: r.id,
    shopName: r.shop_name,
    shopSlug: r.shop_slug,
    from: r.starts_at,
    to: r.ends_at,
    status: r.status,
    isOuen: r.is_ouen,
    castResponse: r.cast_response,
    dayCutoffHour: r.day_cutoff_hour,
  }));
}

// 料金：见 src/server/pricing（价格簿 + 计价引擎，展示与计价同源）。
// 班次审批、请假停工、店员待办、结算：见 src/server/dispatch。
