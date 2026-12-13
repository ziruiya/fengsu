import type { PoolClient } from "pg";
import { query, withTransaction } from "../db";
import { canAccessShop, type SessionUser } from "../authz";
import type { BusinessType } from "../shops";
import { isUuid } from "./ledger";
import { MasterError, audit, diff, inRange, invalid, isHq } from "./master-common";

/**
 * 店铺主数据：店铺资料与业态、营业时间、予約運用设定、派遣エリア、最寄り駅、店间移动缓冲。
 * 权限：本店店长与本部可改本店；新建店铺、slug、车站总表、法人设定、店间缓冲只有本部。
 * 写操作一律在事务里先按 (id, corporation_id) 锁行再判权限，别法人的 id 一律 not_found；每次写都留审计。
 */

type ShopRef = { id: string; corporationId: string };

export function canEditShop(u: SessionUser, shop: ShopRef): boolean {
  return canAccessShop(u, shop, ["manager", "hq"]);
}

// ───────────────────────── 读取 ─────────────────────────

export type ShopProfile = {
  name: string;
  name_zh: string | null;
  genre: string;
  genre_zh: string | null;
  prefecture: string;
  prefecture_zh: string | null;
  city: string;
  city_zh: string | null;
  area_label: string;
  area_label_zh: string | null;
  phone: string;
  business_type: BusinessType;
  public_address: string | null;
  public_address_zh: string | null;
  concept: string | null;
  concept_zh: string | null;
  open_minute: number;
  close_minute: number;
  day_cutoff_hour: number;
  slot_minutes: number;
  accepting_reservations: boolean;
  is_public: boolean;
  show_ouen_badge: boolean;
};
const PROFILE_COLS = [
  "name",
  "name_zh",
  "genre",
  "genre_zh",
  "prefecture",
  "prefecture_zh",
  "city",
  "city_zh",
  "area_label",
  "area_label_zh",
  "phone",
  "business_type",
  "public_address",
  "public_address_zh",
  "concept",
  "concept_zh",
  "open_minute",
  "close_minute",
  "day_cutoff_hour",
  "slot_minutes",
  "accepting_reservations",
  "is_public",
  "show_ouen_badge",
] as const satisfies readonly (keyof ShopProfile)[];

/** URL 用的 slug（只本部可改：改了会换前台网址） */
export type ShopSlugs = { slug: string; area_slug: string | null; genre_slug: string | null };
const SLUG_COLS = ["slug", "area_slug", "genre_slug"] as const;

export type BookingSettings = {
  hold_minutes: number;
  first_call_minutes: number;
  second_call_minutes: number;
  min_prep_minutes: number;
  min_callback_window_minutes: number;
  pre_buffer_minutes: number;
  post_buffer_minutes: number;
  staffed_from_minute: number | null;
  staffed_to_minute: number | null;
  guest_cancel_cutoff_minutes: number;
  advance_booking_days: number;
};
const SETTING_COLS = [
  "hold_minutes",
  "first_call_minutes",
  "second_call_minutes",
  "min_prep_minutes",
  "min_callback_window_minutes",
  "pre_buffer_minutes",
  "post_buffer_minutes",
  "staffed_from_minute",
  "staffed_to_minute",
  "guest_cancel_cutoff_minutes",
  "advance_booking_days",
] as const satisfies readonly (keyof BookingSettings)[];

export type AreaRow = { id: string; name: string; name_zh: string | null; travel_buffer_minutes: number; sort: number };
export type StationRow = {
  id: string;
  slug: string;
  name: string;
  name_zh: string | null;
  prefecture: string;
  prefecture_zh: string | null;
  city: string;
  city_zh: string | null;
  sort: number;
};
export type ShopStationRow = StationRow & { walk_minutes: number | null; link_sort: number };

export type ShopMaster = {
  id: string;
  corporationId: string;
  slugs: ShopSlugs;
  profile: ShopProfile;
  settings: BookingSettings;
  areas: AreaRow[];
  stations: ShopStationRow[];
  /** 还没挂到本店的车站（选择用） */
  stationChoices: StationRow[];
};

const STATION_COLS = "st.id, st.slug, st.name, st.name_zh, st.prefecture, st.prefecture_zh, st.city, st.city_zh, st.sort";

/** 店铺主数据（画面已按 requireShopAccess 判过可见；这里再按法人隔离） */
export async function getShopMaster(viewer: SessionUser, shopId: string): Promise<ShopMaster | null> {
  if (!isUuid(shopId)) return null;
  const [s] = await query<ShopProfile & ShopSlugs & { id: string; corporation_id: string }>(
    `SELECT id, corporation_id, ${[...SLUG_COLS, ...PROFILE_COLS].join(", ")} FROM shops WHERE id = $1 AND corporation_id = $2`,
    [shopId, viewer.corporationId],
  );
  if (!s) return null;
  const [settings] = await query<BookingSettings>(
    `SELECT ${SETTING_COLS.join(", ")} FROM booking_shop_settings WHERE shop_id = $1`,
    [shopId],
  );
  const areas = await query<AreaRow>(
    `SELECT id, name, name_zh, travel_buffer_minutes, sort FROM shop_dispatch_areas WHERE shop_id = $1 ORDER BY sort, name`,
    [shopId],
  );
  const stations = await query<ShopStationRow>(
    `SELECT ${STATION_COLS}, ss.walk_minutes, ss.sort AS link_sort
       FROM shop_stations ss JOIN stations st ON st.id = ss.station_id
      WHERE ss.shop_id = $1 ORDER BY ss.sort, st.sort, st.name`,
    [shopId],
  );
  const stationChoices = await query<StationRow>(
    `SELECT ${STATION_COLS} FROM stations st
      WHERE NOT EXISTS (SELECT 1 FROM shop_stations ss WHERE ss.shop_id = $1 AND ss.station_id = st.id)
      ORDER BY st.prefecture, st.sort, st.name`,
    [shopId],
  );
  const pick = <K extends string>(keys: readonly K[]) =>
    Object.fromEntries(keys.map((k) => [k, (s as Record<string, unknown>)[k]]));
  return {
    id: s.id,
    corporationId: s.corporation_id,
    slugs: pick(SLUG_COLS) as ShopSlugs,
    profile: pick(PROFILE_COLS) as ShopProfile,
    settings,
    areas,
    stations,
    stationChoices,
  };
}

// ───────────────────────── 校验 ─────────────────────────

const SLUG_RE = /^[a-z0-9-]{1,60}$/;
const PHONE_RE = /^[0-9+\-() ]{6,20}$/;

function checkProfile(p: ShopProfile): void {
  for (const k of ["name", "genre", "prefecture", "city", "area_label"] as const) if (!p[k]) throw invalid(k);
  if (!PHONE_RE.test(p.phone)) throw invalid("phone");
  if (p.business_type !== "store" && p.business_type !== "dispatch") throw invalid("business_type");
  // 店舗型必须有到店地址（無店舗型即使填了也绝不在前台输出，见 shops.ts toPublicShopView）
  if (p.business_type === "store" && !p.public_address) throw invalid("address_required");
  inRange(p.day_cutoff_hour, 0, 12, "cutoff");
  if (![15, 30].includes(p.slot_minutes)) throw invalid("slot");
  inRange(p.open_minute, 0, 1800, "hours");
  inRange(p.close_minute, 0, 1800, "hours");
  if (p.open_minute >= p.close_minute) throw invalid("hours");
  // 营业日 = [切换时刻, 切换时刻+24h)：营业时间必须落在同一个营业日里
  if (p.open_minute < p.day_cutoff_hour * 60 || p.close_minute > 1440 + p.day_cutoff_hour * 60) throw invalid("hours_cutoff");
}

function checkSlugs(s: ShopSlugs): void {
  if (!SLUG_RE.test(s.slug)) throw invalid("slug");
  if (s.area_slug !== null && !SLUG_RE.test(s.area_slug)) throw invalid("slug");
  if (s.genre_slug !== null && !SLUG_RE.test(s.genre_slug)) throw invalid("slug");
}

function checkSettings(s: BookingSettings): void {
  inRange(s.hold_minutes, 1, 180, "hold");
  inRange(s.first_call_minutes, 1, 60, "call_order");
  inRange(s.second_call_minutes, 1, 180, "call_order");
  if (s.second_call_minutes < s.first_call_minutes || s.second_call_minutes > s.hold_minutes) throw invalid("call_order");
  inRange(s.min_prep_minutes, 0, 1440, "prep");
  inRange(s.min_callback_window_minutes, 1, 180, "callback");
  inRange(s.pre_buffer_minutes, 0, 180, "buffer");
  inRange(s.post_buffer_minutes, 0, 180, "buffer");
  inRange(s.advance_booking_days, 1, 365, "advance_days");
  inRange(s.guest_cancel_cutoff_minutes, 0, 2880, "guest_cancel");
  if ((s.staffed_from_minute === null) !== (s.staffed_to_minute === null)) throw invalid("staffed");
  inRange(s.staffed_from_minute, 0, 1800, "staffed");
  inRange(s.staffed_to_minute, 0, 1800, "staffed");
  if (s.staffed_from_minute !== null && s.staffed_from_minute >= (s.staffed_to_minute as number)) throw invalid("staffed");
}

// ───────────────────────── 写入 ─────────────────────────

async function lockShop(c: PoolClient, u: SessionUser, shopId: string): Promise<Record<string, unknown> & ShopRef> {
  if (!isUuid(shopId)) throw new MasterError("not_found");
  const { rows } = await c.query(
    `SELECT *, corporation_id AS "corporationId" FROM shops WHERE id = $1 AND corporation_id = $2 FOR UPDATE`,
    [shopId, u.corporationId],
  );
  if (!rows[0]) throw new MasterError("not_found");
  if (!canEditShop(u, rows[0])) throw new MasterError("forbidden");
  return rows[0];
}

function setClause(cols: readonly string[], offset = 1): string {
  return cols.map((c, i) => `${c} = $${i + offset}`).join(", ");
}

/** 店铺资料・业态・营业时间。slugs 只有本部能改（传了而不是本部 → forbidden）。 */
export async function updateShopProfile(u: SessionUser, shopId: string, p: ShopProfile, slugs?: ShopSlugs): Promise<void> {
  checkProfile(p);
  if (slugs) {
    if (!isHq(u)) throw new MasterError("forbidden");
    checkSlugs(slugs);
  }
  await withTransaction(async (c) => {
    const before = await lockShop(c, u, shopId);
    const cols: string[] = [...PROFILE_COLS, ...(slugs ? SLUG_COLS : [])];
    const vals = cols.map((k) => (k in p ? p[k as keyof ShopProfile] : slugs![k as keyof ShopSlugs]));
    await c.query(`UPDATE shops SET ${setClause(cols)} WHERE id = $${cols.length + 1}`, [...vals, shopId]);
    const after = Object.fromEntries(cols.map((k, i) => [k, vals[i]]));
    await audit(c, u, {
      shopId,
      action: "master.shop_update",
      targetType: "shop",
      targetId: shopId,
      detail: diff(before, after),
    });
  });
}

export async function updateBookingSettings(u: SessionUser, shopId: string, s: BookingSettings): Promise<void> {
  checkSettings(s);
  await withTransaction(async (c) => {
    await lockShop(c, u, shopId);
    const { rows } = await c.query(`SELECT * FROM booking_shop_settings WHERE shop_id = $1 FOR UPDATE`, [shopId]);
    const vals = SETTING_COLS.map((k) => s[k]);
    await c.query(`UPDATE booking_shop_settings SET ${setClause(SETTING_COLS)} WHERE shop_id = $${SETTING_COLS.length + 1}`, [
      ...vals,
      shopId,
    ]);
    await audit(c, u, {
      shopId,
      action: "master.booking_settings",
      targetType: "shop",
      targetId: shopId,
      detail: diff(rows[0] ?? {}, s),
    });
  });
}

/** 新开店铺（本部）。予約運用设定由触发器按默认值建好；価格簿在料金管理里另建。返回新店 id。 */
export async function createShop(u: SessionUser, p: ShopProfile, slugs: ShopSlugs): Promise<string> {
  if (!isHq(u)) throw new MasterError("forbidden");
  checkProfile(p);
  checkSlugs(slugs);
  return withTransaction(async (c) => {
    const cols = ["corporation_id", ...SLUG_COLS, ...PROFILE_COLS];
    const vals = [u.corporationId, ...SLUG_COLS.map((k) => slugs[k]), ...PROFILE_COLS.map((k) => p[k])];
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO shops (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
      vals,
    );
    const id = rows[0].id;
    await audit(c, u, {
      shopId: id,
      action: "master.shop_create",
      targetType: "shop",
      targetId: id,
      detail: { slug: slugs.slug },
    });
    return id;
  });
}

// ── 派遣エリア ──

export type AreaInput = { name: string; name_zh: string | null; travel_buffer_minutes: number; sort: number };

function checkArea(a: AreaInput) {
  if (!a.name || a.name.length > 60) throw invalid("name");
  inRange(a.travel_buffer_minutes, 0, 240, "buffer");
  inRange(a.sort, -9999, 9999, "sort");
}

export async function createArea(u: SessionUser, shopId: string, a: AreaInput): Promise<string> {
  checkArea(a);
  return withTransaction(async (c) => {
    await lockShop(c, u, shopId);
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO shop_dispatch_areas (shop_id, name, name_zh, travel_buffer_minutes, sort) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [shopId, a.name, a.name_zh, a.travel_buffer_minutes, a.sort],
    );
    await audit(c, u, { shopId, action: "master.area_create", targetType: "dispatch_area", targetId: rows[0].id, detail: a });
    return rows[0].id;
  });
}

export async function updateArea(u: SessionUser, shopId: string, areaId: string, a: AreaInput): Promise<void> {
  checkArea(a);
  await withTransaction(async (c) => {
    await lockShop(c, u, shopId);
    if (!isUuid(areaId)) throw new MasterError("not_found");
    const { rows } = await c.query(`SELECT * FROM shop_dispatch_areas WHERE id = $1 AND shop_id = $2 FOR UPDATE`, [
      areaId,
      shopId,
    ]);
    if (!rows[0]) throw new MasterError("not_found");
    await c.query(`UPDATE shop_dispatch_areas SET name = $1, name_zh = $2, travel_buffer_minutes = $3, sort = $4 WHERE id = $5`, [
      a.name,
      a.name_zh,
      a.travel_buffer_minutes,
      a.sort,
      areaId,
    ]);
    await audit(c, u, {
      shopId,
      action: "master.area_update",
      targetType: "dispatch_area",
      targetId: areaId,
      detail: diff(rows[0], a),
    });
  });
}

/** 删除エリア：已被预约或价格簿（交通費）引用时 → in_use（改名即可，不要删） */
export async function deleteArea(u: SessionUser, shopId: string, areaId: string): Promise<void> {
  await withTransaction(async (c) => {
    await lockShop(c, u, shopId);
    if (!isUuid(areaId)) throw new MasterError("not_found");
    const { rows } = await c.query(`DELETE FROM shop_dispatch_areas WHERE id = $1 AND shop_id = $2 RETURNING name`, [
      areaId,
      shopId,
    ]);
    if (!rows[0]) throw new MasterError("not_found");
    await audit(c, u, { shopId, action: "master.area_delete", targetType: "dispatch_area", targetId: areaId, detail: rows[0] });
  });
}

// ── 最寄り駅（车站总表＝本部；挂到本店＝本店店长/本部） ──

export type StationInput = Omit<StationRow, "id">;

function checkStation(s: StationInput) {
  if (!SLUG_RE.test(s.slug)) throw invalid("slug");
  for (const k of ["name", "prefecture", "city"] as const) if (!s[k] || s[k].length > 60) throw invalid(k);
  inRange(s.sort, -9999, 9999, "sort");
}

const STATION_INPUT_COLS = ["slug", "name", "name_zh", "prefecture", "prefecture_zh", "city", "city_zh", "sort"] as const;

export async function createStation(u: SessionUser, s: StationInput): Promise<string> {
  if (!isHq(u)) throw new MasterError("forbidden");
  checkStation(s);
  return withTransaction(async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO stations (${STATION_INPUT_COLS.join(", ")}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      STATION_INPUT_COLS.map((k) => s[k]),
    );
    await audit(c, u, { shopId: null, action: "master.station_create", targetType: "station", targetId: rows[0].id, detail: s });
    return rows[0].id;
  });
}

export async function updateStation(u: SessionUser, stationId: string, s: StationInput): Promise<void> {
  if (!isHq(u)) throw new MasterError("forbidden");
  checkStation(s);
  if (!isUuid(stationId)) throw new MasterError("not_found");
  await withTransaction(async (c) => {
    const { rows } = await c.query(`SELECT * FROM stations WHERE id = $1 FOR UPDATE`, [stationId]);
    if (!rows[0]) throw new MasterError("not_found");
    await c.query(`UPDATE stations SET ${setClause(STATION_INPUT_COLS)} WHERE id = $9`, [
      ...STATION_INPUT_COLS.map((k) => s[k]),
      stationId,
    ]);
    await audit(c, u, {
      shopId: null,
      action: "master.station_update",
      targetType: "station",
      targetId: stationId,
      detail: diff(rows[0], s),
    });
  });
}

export type ShopStationInput = { walk_minutes: number | null; sort: number };

export async function linkStation(u: SessionUser, shopId: string, stationId: string, l: ShopStationInput): Promise<void> {
  inRange(l.walk_minutes, 0, 60, "walk");
  inRange(l.sort, -9999, 9999, "sort");
  await withTransaction(async (c) => {
    await lockShop(c, u, shopId);
    if (!isUuid(stationId)) throw new MasterError("not_found");
    const { rowCount } = await c.query(
      `INSERT INTO shop_stations (shop_id, station_id, walk_minutes, sort) SELECT $1, id, $3, $4 FROM stations WHERE id = $2`,
      [shopId, stationId, l.walk_minutes, l.sort],
    );
    if (!rowCount) throw new MasterError("not_found");
    await audit(c, u, { shopId, action: "master.station_link", targetType: "station", targetId: stationId, detail: l });
  });
}

export async function updateShopStation(u: SessionUser, shopId: string, stationId: string, l: ShopStationInput): Promise<void> {
  inRange(l.walk_minutes, 0, 60, "walk");
  inRange(l.sort, -9999, 9999, "sort");
  await withTransaction(async (c) => {
    await lockShop(c, u, shopId);
    if (!isUuid(stationId)) throw new MasterError("not_found");
    const { rows } = await c.query(
      `UPDATE shop_stations n SET walk_minutes = $3, sort = $4
         FROM shop_stations o WHERE n.shop_id = $1 AND n.station_id = $2 AND o.shop_id = n.shop_id AND o.station_id = n.station_id
       RETURNING o.walk_minutes, o.sort`,
      [shopId, stationId, l.walk_minutes, l.sort],
    );
    if (!rows[0]) throw new MasterError("not_found");
    await audit(c, u, {
      shopId,
      action: "master.station_link_update",
      targetType: "station",
      targetId: stationId,
      detail: diff(rows[0], l),
    });
  });
}

export async function unlinkStation(u: SessionUser, shopId: string, stationId: string): Promise<void> {
  await withTransaction(async (c) => {
    await lockShop(c, u, shopId);
    if (!isUuid(stationId)) throw new MasterError("not_found");
    const { rowCount } = await c.query(`DELETE FROM shop_stations WHERE shop_id = $1 AND station_id = $2`, [shopId, stationId]);
    if (!rowCount) throw new MasterError("not_found");
    await audit(c, u, { shopId, action: "master.station_unlink", targetType: "station", targetId: stationId });
  });
}

// ───────────────────────── 法人（本部） ─────────────────────────

export type CorporationMaster = {
  name: string;
  name_zh: string | null;
  cross_shop_travel_buffer_minutes: number;
  shops: { id: string; slug: string; name: string; name_zh: string | null; business_type: BusinessType; is_public: boolean }[];
  /** 店对单独设定的移动缓冲（没设的对用法人默认值） */
  buffers: { shopAId: string; shopBId: string; minutes: number }[];
  stations: StationRow[];
};

export async function getCorporationMaster(u: SessionUser): Promise<CorporationMaster | null> {
  if (!isHq(u)) return null;
  const [corp] = await query<{ name: string; name_zh: string | null; cross_shop_travel_buffer_minutes: number }>(
    `SELECT name, name_zh, cross_shop_travel_buffer_minutes FROM corporations WHERE id = $1`,
    [u.corporationId],
  );
  const shops = await query<CorporationMaster["shops"][number]>(
    `SELECT id, slug, name, name_zh, business_type, is_public FROM shops WHERE corporation_id = $1 ORDER BY slug`,
    [u.corporationId],
  );
  const buffers = await query<{ shopAId: string; shopBId: string; minutes: number }>(
    `SELECT shop_a_id AS "shopAId", shop_b_id AS "shopBId", minutes FROM shop_travel_buffers WHERE corporation_id = $1`,
    [u.corporationId],
  );
  const stations = await query<StationRow>(`SELECT ${STATION_COLS} FROM stations st ORDER BY st.prefecture, st.sort, st.name`);
  return { ...corp, shops, buffers, stations };
}

export async function updateCorporation(
  u: SessionUser,
  input: { name: string; name_zh: string | null; cross_shop_travel_buffer_minutes: number },
): Promise<void> {
  if (!isHq(u)) throw new MasterError("forbidden");
  if (!input.name || input.name.length > 100) throw invalid("name");
  inRange(input.cross_shop_travel_buffer_minutes, 0, 600, "buffer");
  await withTransaction(async (c) => {
    const { rows } = await c.query(
      `SELECT name, name_zh, cross_shop_travel_buffer_minutes FROM corporations WHERE id = $1 FOR UPDATE`,
      [u.corporationId],
    );
    await c.query(`UPDATE corporations SET name = $1, name_zh = $2, cross_shop_travel_buffer_minutes = $3 WHERE id = $4`, [
      input.name,
      input.name_zh,
      input.cross_shop_travel_buffer_minutes,
      u.corporationId,
    ]);
    await audit(c, u, {
      shopId: null,
      action: "master.corporation_update",
      targetType: "corporation",
      targetId: u.corporationId,
      detail: diff(rows[0], input),
    });
  });
}

/** 两店之间的同日移动缓冲。minutes = null → 删除单独设定，回到法人默认值。 */
export async function setTravelBuffer(u: SessionUser, shopX: string, shopY: string, minutes: number | null): Promise<void> {
  if (!isHq(u)) throw new MasterError("forbidden");
  if (!isUuid(shopX) || !isUuid(shopY) || shopX === shopY) throw invalid("shop_pair");
  inRange(minutes, 0, 600, "buffer");
  const [a, b] = shopX < shopY ? [shopX, shopY] : [shopY, shopX];
  await withTransaction(async (c) => {
    const { rows } = await c.query(`SELECT count(*)::int AS n FROM shops WHERE id IN ($1, $2) AND corporation_id = $3`, [
      a,
      b,
      u.corporationId,
    ]);
    if (rows[0].n !== 2) throw new MasterError("not_found");
    if (minutes === null) {
      await c.query(`DELETE FROM shop_travel_buffers WHERE shop_a_id = $1 AND shop_b_id = $2`, [a, b]);
    } else {
      await c.query(
        `INSERT INTO shop_travel_buffers (corporation_id, shop_a_id, shop_b_id, minutes) VALUES ($1,$2,$3,$4)
         ON CONFLICT (shop_a_id, shop_b_id) DO UPDATE SET minutes = EXCLUDED.minutes`,
        [u.corporationId, a, b, minutes],
      );
    }
    await audit(c, u, {
      shopId: null,
      action: "master.travel_buffer",
      targetType: "shop_pair",
      targetId: `${a}:${b}`,
      detail: { minutes },
    });
  });
}
