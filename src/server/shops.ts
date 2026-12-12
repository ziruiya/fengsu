import { query } from "./db";
import { addDays, fromBusinessMinutes } from "@/lib/time/tokyo";

export type BusinessType = "store" | "dispatch";

export type ShopRow = {
  id: string;
  corporation_id: string;
  slug: string;
  name: string;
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
};

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  store: "店舗型",
  dispatch: "無店舗型（派遣）",
};

/**
 * 业态开关的唯一实现点：
 * - 店舗型：显示到店地址。
 * - 無店舗型：绝不输出地址（即使库里有值——办公点/待机点不许被当成到店地址），改显示派遣エリア。
 */
export function toPublicShopView(shop: ShopRow, dispatchAreas: string[]): PublicShopView {
  const location: PublicShopView["location"] =
    shop.business_type === "store" && shop.public_address
      ? { mode: "address", address: shop.public_address }
      : { mode: "dispatch", areas: dispatchAreas };
  return {
    id: shop.id,
    slug: shop.slug,
    name: shop.name,
    genre: shop.genre,
    prefecture: shop.prefecture,
    city: shop.city,
    areaLabel: shop.area_label,
    phone: shop.phone,
    businessType: shop.business_type,
    businessTypeLabel: BUSINESS_TYPE_LABELS[shop.business_type],
    location,
    openMinute: shop.open_minute,
    closeMinute: shop.close_minute,
    dayCutoffHour: shop.day_cutoff_hour,
    slotMinutes: shop.slot_minutes,
    acceptingReservations: shop.accepting_reservations,
  };
}

const SHOP_COLUMNS = `s.id, s.corporation_id, s.slug, s.name, s.genre, s.prefecture, s.city, s.area_label,
  s.phone, s.business_type, s.public_address, s.open_minute, s.close_minute, s.day_cutoff_hour,
  s.slot_minutes, s.accepting_reservations, s.is_public`;

async function dispatchAreasByShop(shopIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (shopIds.length === 0) return map;
  const rows = await query<{ shop_id: string; name: string }>(
    `SELECT shop_id, name FROM shop_dispatch_areas WHERE shop_id = ANY($1) ORDER BY sort, name`,
    [shopIds],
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

/** 集团首页店铺列表（不排名，按 slug 固定顺序）。todayCastCount = 该营业日有已确认出勤的公开女孩数。 */
export async function listPublicShops(businessDate: string): Promise<PublicShopListItem[]> {
  const shops = await query<ShopRow & { today_cast_count: number }>(
    `SELECT ${SHOP_COLUMNS},
       (SELECT count(DISTINCT sh.shop_cast_id)::int
          FROM shifts sh JOIN shop_casts sc ON sc.id = sh.shop_cast_id
         WHERE sh.shop_id = s.id AND sh.status = 'confirmed' AND sc.profile_public AND sc.status = 'active'
           AND sh.period && tstzrange(
                 ($1::date + make_interval(mins => s.open_minute))::timestamp AT TIME ZONE 'Asia/Tokyo',
                 ($1::date + make_interval(mins => s.close_minute))::timestamp AT TIME ZONE 'Asia/Tokyo')
       ) AS today_cast_count
     FROM shops s WHERE s.is_public ORDER BY s.slug`,
    [businessDate],
  );
  const areas = await dispatchAreasByShop(shops.map((s) => s.id));
  return shops.map((s) => ({
    ...toPublicShopView(s, areas.get(s.id) ?? []),
    todayCastCount: s.today_cast_count,
  }));
}

export async function getPublicShopBySlug(slug: string): Promise<PublicShopView | null> {
  const [shop] = await query<ShopRow>(`SELECT ${SHOP_COLUMNS} FROM shops s WHERE s.slug = $1 AND s.is_public`, [
    slug,
  ]);
  if (!shop) return null;
  const areas = await dispatchAreasByShop([shop.id]);
  return toPublicShopView(shop, areas.get(shop.id) ?? []);
}

export async function getShopById(id: string): Promise<ShopRow | null> {
  const [shop] = await query<ShopRow>(`SELECT ${SHOP_COLUMNS} FROM shops s WHERE s.id = $1`, [id]);
  return shop ?? null;
}

// ───────────────────────── 女孩与出勤 ─────────────────────────

export type ShiftCell = { from: Date; to: Date; status: "requested" | "confirmed" };

export type CastWeekRow = {
  shopCastId: string;
  stageName: string;
  age: number;
  heightCm: number | null;
  catchCopy: string | null;
  profilePublic: boolean;
  /** key = 营业日 "YYYY-MM-DD" */
  shifts: Record<string, ShiftCell[]>;
};

type ShiftQueryRow = {
  shop_cast_id: string;
  starts_at: Date;
  ends_at: Date;
  status: "requested" | "confirmed";
  business_date: string;
};

/**
 * 某店 N 天的出勤表（女孩×营业日）。
 * publicOnly=true 时只含公开资料的女孩与已确认出勤（客人端）；false 时含申请中（管理端）。
 */
export async function getShopWeekBoard(
  shop: Pick<ShopRow, "id" | "day_cutoff_hour">,
  startDate: string,
  days: number,
  { publicOnly }: { publicOnly: boolean },
): Promise<{ dates: string[]; casts: CastWeekRow[] }> {
  const dates = Array.from({ length: days }, (_, i) => addDays(startDate, i));
  const rangeFrom = fromBusinessMinutes(startDate, shop.day_cutoff_hour * 60);
  const rangeTo = fromBusinessMinutes(addDays(startDate, days), shop.day_cutoff_hour * 60);

  const casts = await query<{
    id: string;
    stage_name: string;
    age: number;
    height_cm: number | null;
    catch_copy: string | null;
    profile_public: boolean;
  }>(
    `SELECT id, stage_name, age, height_cm, catch_copy, profile_public
       FROM shop_casts
      WHERE shop_id = $1 AND status = 'active' AND ($2::boolean = false OR profile_public)
      ORDER BY sort, stage_name`,
    [shop.id, publicOnly],
  );

  const shifts = await query<ShiftQueryRow>(
    `SELECT sh.shop_cast_id, lower(sh.period) AS starts_at, upper(sh.period) AS ends_at, sh.status,
            to_char((lower(sh.period) AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => $4), 'YYYY-MM-DD')
              AS business_date
       FROM shifts sh
      WHERE sh.shop_id = $1 AND sh.period && tstzrange($2, $3)
        AND (CASE WHEN $5::boolean THEN sh.status = 'confirmed' ELSE sh.status <> 'cancelled' END)
      ORDER BY lower(sh.period)`,
    [shop.id, rangeFrom, rangeTo, shop.day_cutoff_hour, publicOnly],
  );

  const byCast = new Map<string, Record<string, ShiftCell[]>>();
  for (const s of shifts) {
    const rec = byCast.get(s.shop_cast_id) ?? {};
    (rec[s.business_date] ??= []).push({ from: s.starts_at, to: s.ends_at, status: s.status });
    byCast.set(s.shop_cast_id, rec);
  }

  return {
    dates,
    casts: casts.map((c) => ({
      shopCastId: c.id,
      stageName: c.stage_name,
      age: c.age,
      heightCm: c.height_cm,
      catchCopy: c.catch_copy,
      profilePublic: c.profile_public,
      shifts: byCast.get(c.id) ?? {},
    })),
  };
}

export type CastShiftItem = {
  shopName: string;
  shopSlug: string;
  stageName: string;
  from: Date;
  to: Date;
  status: "requested" | "confirmed";
  dayCutoffHour: number;
};

/** 女孩本人跨店的出勤（女孩端「我的班表」），只按 cast_person_id 取，看不到他人数据。 */
export async function getMyShifts(castPersonId: string, from: Date, to: Date): Promise<CastShiftItem[]> {
  const rows = await query<{
    shop_name: string;
    shop_slug: string;
    stage_name: string;
    starts_at: Date;
    ends_at: Date;
    status: "requested" | "confirmed";
    day_cutoff_hour: number;
  }>(
    `SELECT s.name AS shop_name, s.slug AS shop_slug, sc.stage_name, lower(sh.period) AS starts_at,
            upper(sh.period) AS ends_at, sh.status, s.day_cutoff_hour
       FROM shifts sh
       JOIN shops s ON s.id = sh.shop_id
       JOIN shop_casts sc ON sc.id = sh.shop_cast_id
      WHERE sh.cast_person_id = $1 AND sh.status <> 'cancelled' AND sh.period && tstzrange($2, $3)
      ORDER BY lower(sh.period)`,
    [castPersonId, from, to],
  );
  return rows.map((r) => ({
    shopName: r.shop_name,
    shopSlug: r.shop_slug,
    stageName: r.stage_name,
    from: r.starts_at,
    to: r.ends_at,
    status: r.status,
    dayCutoffHour: r.day_cutoff_hour,
  }));
}

// ───────────────────────── 料金（骨架级，计价引擎串会接管） ─────────────────────────

export type PriceList = {
  version: number | null;
  courses: { name: string; minutes: number; amountYen: number | null }[];
  options: { name: string; amountYen: number | null }[];
  nominations: { code: string; amountYen: number }[];
};

export const NOMINATION_LABELS: Record<string, string> = {
  free: "フリー",
  photo: "写真指名",
  net: "ネット指名",
  main: "本指名",
};

/** 某时刻生效的价格版本（effective_from <= at 中最新者） */
export async function getPriceList(shopId: string, at: Date): Promise<PriceList> {
  const [pv] = await query<{ id: string; version: number }>(
    `SELECT id, version FROM price_versions
      WHERE shop_id = $1 AND effective_from <= $2 ORDER BY effective_from DESC, version DESC LIMIT 1`,
    [shopId, at],
  );
  const courses = await query<{ name: string; minutes: number; amount_yen: number | null }>(
    `SELECT c.name, c.minutes, pi.amount_yen
       FROM courses c
       LEFT JOIN price_items pi ON pi.course_id = c.id AND pi.price_version_id = $2
      WHERE c.shop_id = $1 AND c.active ORDER BY c.sort, c.minutes`,
    [shopId, pv?.id ?? null],
  );
  const options = await query<{ name: string; amount_yen: number | null }>(
    `SELECT o.name, pi.amount_yen
       FROM options o
       LEFT JOIN price_items pi ON pi.option_id = o.id AND pi.price_version_id = $2
      WHERE o.shop_id = $1 AND o.active ORDER BY o.sort, o.name`,
    [shopId, pv?.id ?? null],
  );
  const nominations = pv
    ? await query<{ nomination_code: string; amount_yen: number }>(
        `SELECT nomination_code, amount_yen FROM price_items
          WHERE price_version_id = $1 AND kind = 'nomination'
          ORDER BY array_position(ARRAY['free','photo','net','main'], nomination_code)`,
        [pv.id],
      )
    : [];
  return {
    version: pv?.version ?? null,
    courses: courses.map((c) => ({ name: c.name, minutes: c.minutes, amountYen: c.amount_yen })),
    options: options.map((o) => ({ name: o.name, amountYen: o.amount_yen })),
    nominations: nominations.map((n) => ({ code: n.nomination_code, amountYen: n.amount_yen })),
  };
}
