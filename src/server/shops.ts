import { query } from "./db";
import { addDays, fromBusinessMinutes } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";
import { l10n } from "@/i18n/content";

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
    businessTypeLabel: BUSINESS_TYPE_LABELS[shop.business_type],
    location,
    openMinute: shop.open_minute,
    closeMinute: shop.close_minute,
    dayCutoffHour: shop.day_cutoff_hour,
    slotMinutes: shop.slot_minutes,
    acceptingReservations: shop.accepting_reservations,
    areaSlug: shop.area_slug,
    genreSlug: shop.genre_slug,
    concept: l10n(shop.concept ?? null, shop.concept_zh, locale),
  };
}

const SHOP_COLUMNS = `s.id, s.corporation_id, s.slug, s.name, s.name_zh, s.genre, s.prefecture, s.city, s.area_label,
  s.phone, s.business_type, s.public_address, s.open_minute, s.close_minute, s.day_cutoff_hour,
  s.slot_minutes, s.accepting_reservations, s.is_public, s.area_slug, s.genre_slug,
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

/** 店铺列表（不排名，按 slug 固定顺序）。todayCastCount = 该营业日在本店有已确认出勤的公开女孩数。 */
export async function listPublicShops(businessDate: string, locale: Locale = "ja"): Promise<PublicShopListItem[]> {
  const site = await getSiteShop();
  const shops = await query<ShopRow & { today_cast_count: number }>(
    `SELECT ${SHOP_COLUMNS},
       (SELECT count(DISTINCT sh.cast_id)::int
          FROM shifts sh JOIN casts c ON c.id = sh.cast_id
          JOIN shops home ON home.id = c.home_shop_id
         WHERE sh.shop_id = s.id AND sh.status = 'confirmed' AND c.profile_public AND c.status = 'active'
           AND ${siteCastCondition("c", "home", "$2")}
           AND sh.period && tstzrange(
                 ($1::date + make_interval(mins => s.open_minute))::timestamp AT TIME ZONE 'Asia/Tokyo',
                 ($1::date + make_interval(mins => s.close_minute))::timestamp AT TIME ZONE 'Asia/Tokyo')
       ) AS today_cast_count
     FROM shops s WHERE ${siteShopCondition("s", "$2")} ORDER BY s.slug`,
    [businessDate, site?.id ?? null],
  );
  const areas = await dispatchAreasByShop(shops.map((s) => s.id), locale);
  return shops.map((s) => ({
    ...toPublicShopView(s, areas.get(s.id) ?? [], locale),
    todayCastCount: s.today_cast_count,
  }));
}

export async function getPublicShopBySlug(slug: string, locale: Locale = "ja"): Promise<PublicShopView | null> {
  const site = await getSiteShop();
  const [shop] = await query<ShopRow>(
    `SELECT ${SHOP_COLUMNS} FROM shops s WHERE s.slug = $1 AND ${siteShopCondition("s", "$2")}`,
    [slug, site?.id ?? null],
  );
  if (!shop) return null;
  const areas = await dispatchAreasByShop([shop.id], locale);
  return toPublicShopView(shop, areas.get(shop.id) ?? [], locale);
}

export async function getShopById(id: string): Promise<ShopRow | null> {
  const [shop] = await query<ShopRow>(`SELECT ${SHOP_COLUMNS} FROM shops s WHERE s.id = $1`, [id]);
  return shop ?? null;
}

/**
 * 本站店铺（单店化 B-3）：单店是代码固有形态，不再靠环境变量指定 slug。
 * 解析规则（fail-closed，不许静默选错店）：
 * - 恰好一家 is_public 店：它就是本站（客人端与管理端共用同一解析）。
 * - 多家 is_public：配置错误，直接抛错。部署时须先把演示店等非本站店铺置 is_public=false，
 *   否则客人端与管理端都会报错而不是悄悄展示其中一家。
 * - 零家 is_public 且全库仅一家店：用它（保管理端可进、能把公开开关改回来；
 *   客人端查询另带 is_public 条件，所以此时客人端仍看不到这家店）。
 * - 零家 is_public 且多家店：抛错（无法判定本站是哪家，不猜）。
 * - 全库零家店：返回 null（未初始化，调用方按无店处理）。
 * 不做跨请求缓存：is_public 一改立即生效，且测试之间互不串扰；shops 表极小，解析成本可忽略。
 */
export async function getSiteShop(): Promise<ShopRow | null> {
  // 複数インスタンス並行運用（豊田・三好店批 2026-12-17）：SITE_SHOP_SLUG が指定された
  // インスタンスはその slug の店舗を本站として固定する（プレビュー/第二店用）。
  // 未指定時は従来の fail-closed 単店解析のまま（本番 1819nagoya.com は未指定）。
  const pinnedSlug = process.env.SITE_SHOP_SLUG?.trim();
  if (pinnedSlug) {
    const [shop] = await query<ShopRow>(
      `SELECT ${SHOP_COLUMNS} FROM shops s WHERE s.slug = $1`,
      [pinnedSlug],
    );
    if (!shop) throw new Error(`本站解析失败：SITE_SHOP_SLUG=${pinnedSlug} の店舗が存在しません`);
    return shop;
  }
  const publicShops = await query<ShopRow>(
    `SELECT ${SHOP_COLUMNS} FROM shops s WHERE s.is_public ORDER BY s.slug LIMIT 2`,
  );
  if (publicShops.length > 1) {
    throw new Error(
      `本站解析失败：存在多家公开店铺（${publicShops.map((s) => s.slug).join(", ")}…），` +
        "单店站点只允许一家 is_public 店，请把非本站店铺置为非公开",
    );
  }
  if (publicShops.length === 1) return publicShops[0];
  const shops = await query<ShopRow>(`SELECT ${SHOP_COLUMNS} FROM shops s ORDER BY s.slug LIMIT 2`);
  if (shops.length > 1) {
    throw new Error("本站解析失败：没有公开店铺且库中有多家店，无法判定本站，请把本站店铺置为公开");
  }
  return shops[0] ?? null;
}

const ALIAS_RE = /^[a-z_][a-z0-9_]{0,30}$/;
const PLACEHOLDER_RE = /^\$[1-9][0-9]*$/;

function sqlAlias(a: string): string {
  if (!ALIAS_RE.test(a)) throw new Error(`invalid SQL alias: ${a}`);
  return a;
}

function sqlPlaceholder(p: string): string {
  if (!PLACEHOLDER_RE.test(p)) throw new Error(`invalid SQL placeholder: ${p}`);
  return p;
}

/**
 * 客人端「店铺可见」条件：该 shops 别名必须是本站（按解析出的 shop_id 过滤）且公开。
 * placeholder 是调用方参数表里本站 shop_id 的占位符（如 "$2"），值传 getSiteShop()?.id ?? null；
 * 本站不存在（空库）时 id 为 null，条件恒假。别名与占位符都过白名单，不引入注入。
 */
/**
 * SITE_SHOP_SLUG で本站を固定したインスタンスかどうか（複数インスタンス並行運用）。
 * 固定インスタンスでは、その店舗は is_public=false のままでも「本站として公開」扱いにする
 * （is_public は無指定インスタンス＝正本店側の単店解析だけを司る）。
 * これにより第二店を本番 DB に is_public=false で置いたまま独立ドメインで公開でき、
 * 正本店の getSiteShop fail-closed 解析（公開店は正本店ただ 1 店）には一切触れない。
 * 無指定時は従来条件と完全一致（文字列レベルで不変、既存テストが保証）。
 */
export function siteShopPinned(): boolean {
  return !!process.env.SITE_SHOP_SLUG?.trim();
}

export function siteShopCondition(shopAlias: string, placeholder: string): string {
  const s = sqlAlias(shopAlias);
  const id = `${s}.id = ${sqlPlaceholder(placeholder)}::uuid`;
  return siteShopPinned() ? `(${id})` : `(${s}.is_public AND ${id})`;
}

/**
 * 客人端「女孩可见」的店铺侧条件（调用方仍自己写 c.status = 'active' AND c.profile_public）。
 * homeShopAlias 是 JOIN 到 c.home_shop_id 的 shops 别名，placeholder 同 siteShopCondition。
 * 可见口径与单店化前一致：所属店是本站；或所属店公开且近 30 天内在本店有确认出勤。
 * 非公开的演示店所属女孩因此不可见（即使她在本店有出勤，所属店非公开也挡住）。
 */
export function siteCastCondition(castAlias: string, homeShopAlias: string, placeholder: string): string {
  const c = sqlAlias(castAlias);
  const s = sqlAlias(homeShopAlias);
  const site = sqlPlaceholder(placeholder);
  const recentShiftAtSite = `EXISTS (
      SELECT 1 FROM shifts _ss_sh
       WHERE _ss_sh.cast_id = ${c}.id AND _ss_sh.status = 'confirmed' AND _ss_sh.shop_id = ${site}::uuid
         AND upper(_ss_sh.period) > now() - interval '30 days')`;
  if (siteShopPinned()) {
    // 固定インスタンス：所属店が本站なら is_public を問わない。それ以外は従来どおり
    // 「所属店が公開 かつ 本店に近 30 天の確認出勤がある」場合のみ（他店の漏れ防止は維持）。
    return `((${s}.id = ${site}::uuid) OR (${s}.is_public AND ${recentShiftAtSite}))`;
  }
  return `(${s}.is_public AND (${s}.id = ${site}::uuid OR ${recentShiftAtSite}))`;
}

// ───────────────────────── 女孩与出勤（一人一身份，班次带勤務店列） ─────────────────────────

export type ShiftStatus = "requested" | "confirmed" | "rejected" | "cancelled" | "frozen";
export type ShiftCell = { shiftId: string; from: Date; to: Date; status: ShiftStatus };

export type CastWeekRow = {
  castId: string;
  stageName: string;
  age: number;
  heightCm: number | null;
  catchCopy: string | null;
  profilePublic: boolean;
  homeShopId: string;
  /** key = 营业日 "YYYY-MM-DD"；只含本店（勤務店）的班次 */
  shifts: Record<string, ShiftCell[]>;
};

type ShiftQueryRow = {
  id: string;
  cast_id: string;
  starts_at: Date;
  ends_at: Date;
  status: ShiftStatus;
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
 * 本店 N 天的出勤表（女孩×营业日）：本店所属的女孩 + 区间内在本店有班次的女孩。班次只显示本店的。
 * publicOnly=true（客人端，shop 即本站）只含公开资料、且按本站口径可见的女孩（siteCastCondition：
 * 所属店公开且为本站或近 30 天在本店有确认出勤，非公开演示店的女孩不出现）与已生效班次；
 * false（管理端）另含申请中与请假冻结的班次，不做客人端可见过滤。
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
    `SELECT sh.id, sh.cast_id, lower(sh.period) AS starts_at, upper(sh.period) AS ends_at, sh.status,
            to_char((lower(sh.period) AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => $4), 'YYYY-MM-DD')
              AS business_date
       FROM shifts sh
      WHERE sh.shop_id = $1 AND sh.period && tstzrange($2, $3) AND sh.status = ANY($5::text[])
      ORDER BY lower(sh.period)`,
    [shop.id, rangeFrom, rangeTo, shop.day_cutoff_hour, statuses],
  );

  const casts = await query<CastRow>(
    `SELECT c.id, c.stage_name, c.age, c.height_cm, fs_l10n(c.catch_copy, c.catch_copy_zh, $4) AS catch_copy,
            c.profile_public, c.home_shop_id
       FROM casts c JOIN shops home ON home.id = c.home_shop_id
      WHERE c.status = 'active' AND ($2::boolean = false OR c.profile_public)
        AND (c.home_shop_id = $1 OR c.id = ANY($3::uuid[]))
        AND ($2::boolean = false OR ${siteCastCondition("c", "home", "$1")})
      ORDER BY (c.home_shop_id <> $1), c.sort, c.stage_name`,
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
};

export type PublicCastProfile = {
  castId: string;
  stageName: string;
  age: number;
  heightCm: number | null;
  catchCopy: string | null;
  homeShop: { id: string; slug: string; name: string };
  /** 日期区间内她在本店的已生效班次，按时间排序 */
  shifts: PublicCastShift[];
};

/**
 * 女孩个人页：公开资料 + 区间内在本店的出勤。
 * 未公开/退店/所属店未公开 → null。
 */
export async function getPublicCastProfile(
  castId: string,
  from: Date,
  to: Date,
  locale: Locale = "ja",
): Promise<PublicCastProfile | null> {
  if (!/^[0-9a-f-]{36}$/i.test(castId)) return null;
  const site = await getSiteShop();
  const [c] = await query<CastRow & { home_slug: string; home_name: string }>(
    `SELECT c.id, c.stage_name, c.age, c.height_cm, fs_l10n(c.catch_copy, c.catch_copy_zh, $2) AS catch_copy,
            c.profile_public, c.home_shop_id, s.slug AS home_slug, fs_l10n(s.name, s.name_zh, $2) AS home_name
       FROM casts c JOIN shops s ON s.id = c.home_shop_id
      WHERE c.id = $1 AND c.status = 'active' AND c.profile_public AND ${siteCastCondition("c", "s", "$3")}`,
    [castId, locale, site?.id ?? null],
  );
  if (!c) return null;
  const shifts = await query<{
    shop_id: string;
    slug: string;
    name: string;
    day_cutoff_hour: number;
    starts_at: Date;
    ends_at: Date;
    business_date: string;
  }>(
    `SELECT s.id AS shop_id, s.slug, fs_l10n(s.name, s.name_zh, $4) AS name, s.day_cutoff_hour, lower(sh.period) AS starts_at,
            upper(sh.period) AS ends_at,
            to_char((lower(sh.period) AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => s.day_cutoff_hour),
                    'YYYY-MM-DD') AS business_date
       FROM shifts sh JOIN shops s ON s.id = sh.shop_id
      WHERE sh.cast_id = $1 AND sh.status = 'confirmed' AND ${siteShopCondition("s", "$5")} AND sh.period && tstzrange($2, $3)
      ORDER BY lower(sh.period)`,
    [castId, from, to, locale, site?.id ?? null],
  );
  // 单店：所属不是本站的女孩在本站也只以本店名义出现（不暴露其他店）
  let homeShop = { id: c.home_shop_id, slug: c.home_slug, name: c.home_name };
  if (site && c.home_shop_id !== site.id) {
    const siteView = await getPublicShopBySlug(site.slug, locale);
    if (!siteView) return null;
    homeShop = { id: siteView.id, slug: siteView.slug, name: siteView.name };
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
  dayCutoffHour: number;
};

/** 女孩本人的出勤（女孩端「我的班表」），只按 cast_id 取，看不到他人数据。 */
export async function getMyShifts(castId: string, from: Date, to: Date): Promise<CastShiftItem[]> {
  const rows = await query<{
    id: string;
    shop_name: string;
    shop_slug: string;
    starts_at: Date;
    ends_at: Date;
    status: ShiftStatus;
    day_cutoff_hour: number;
  }>(
    `SELECT sh.id, s.name AS shop_name, s.slug AS shop_slug, lower(sh.period) AS starts_at,
            upper(sh.period) AS ends_at, sh.status, s.day_cutoff_hour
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
    dayCutoffHour: r.day_cutoff_hour,
  }));
}

// 料金：见 src/server/pricing（价格簿 + 计价引擎，展示与计价同源）。
// 班次审批、请假停工、店员待办：见 src/server/shifts.ts；结算见 src/server/settlement/。
