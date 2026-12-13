"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { Role, SessionUser } from "@/server/authz";
import { formReader, invalid, masterErrorCode } from "@/server/admin/master-common";
import {
  createArea,
  createShop,
  createStation,
  deleteArea,
  linkStation,
  setTravelBuffer,
  unlinkStation,
  updateArea,
  updateBookingSettings,
  updateCorporation,
  updateShopProfile,
  updateShopStation,
  updateStation,
  type BookingSettings,
  type ShopProfile,
  type ShopSlugs,
  type StationInput,
} from "@/server/admin/master-shops";
import {
  LINE_KINDS,
  addContract,
  createCast,
  saveCastPrices,
  saveCastPlayItems,
  transferCast,
  updateCastProfile,
  type CastProfile,
} from "@/server/admin/master-casts";
import {
  createCastLogin,
  createStaffUser,
  grantRole,
  resetPassword,
  revokeRole,
  setUserActive,
  updateUserProfile,
} from "@/server/admin/master-staff";
import { savePlayItem } from "@/server/admin/master-play-items";
import { withFlash } from "./shops/[shopId]/flash";

/**
 * 主数据录入画面（店舗設定・キャスト・スタッフ・本部マスタ）的 Server Actions。
 * 每个动作重新取登录用户；权限、法人隔离、审计都在 src/server/admin/master-*.ts。
 * 结果只以码回跳到表单里的 back（必须是 /admin/ 下的站内路径）。
 */

type Reader = ReturnType<typeof formReader>;

function backOf(f: FormData): string {
  const v = f.get("back");
  return typeof v === "string" && /^\/admin\/[A-Za-z0-9/_-]*$/.test(v) ? v : "/admin";
}

async function run(f: FormData, ok: string, op: (u: SessionUser, r: Reader) => Promise<string | void>) {
  const user = await requireAdmin();
  const back = backOf(f);
  const anchor = /^[a-z-]{1,20}$/.test(String(f.get("anchor") ?? "")) ? `#${f.get("anchor")}` : "";
  let target: string;
  try {
    const next = await op(user, formReader(f));
    target = withFlash(next ?? back, "ok", ok) + (next ? "" : anchor);
  } catch (err) {
    target = withFlash(back, "err", masterErrorCode(err)) + anchor;
  }
  redirect(target);
}

const hm = (r: Reader, k: string): number => {
  try {
    return parseHourLabel(r.str(k));
  } catch {
    throw invalid("time_format");
  }
};
const optHm = (r: Reader, k: string): number | null => (r.str(k) === "" ? null : hm(r, k));

// ───────────────────────── 店铺 ─────────────────────────

function shopProfile(r: Reader): ShopProfile {
  const bt = r.str("business_type");
  return {
    name: r.req("name"),
    name_zh: r.zh("name_zh"),
    genre: r.req("genre"),
    genre_zh: r.zh("genre_zh"),
    prefecture: r.req("prefecture"),
    prefecture_zh: r.zh("prefecture_zh"),
    city: r.req("city"),
    city_zh: r.zh("city_zh"),
    area_label: r.req("area_label"),
    area_label_zh: r.zh("area_label_zh"),
    phone: r.req("phone", "phone", 20),
    business_type:
      bt === "dispatch"
        ? "dispatch"
        : bt === "store"
          ? "store"
          : (() => {
              throw invalid("business_type");
            })(),
    public_address: r.opt("public_address", "address_required", 200),
    concept: r.opt("concept", "concept", 1000),
    concept_zh: r.zh("concept_zh", 1000),
    public_address_zh: r.zh("public_address_zh"),
    open_minute: hm(r, "open"),
    close_minute: hm(r, "close"),
    day_cutoff_hour: r.reqInt("day_cutoff_hour", "cutoff"),
    slot_minutes: r.reqInt("slot_minutes", "slot"),
    accepting_reservations: r.bool("accepting_reservations"),
    is_public: r.bool("is_public"),
    show_ouen_badge: r.bool("show_ouen_badge"),
  };
}

function shopSlugs(r: Reader): ShopSlugs {
  return { slug: r.str("slug"), area_slug: r.str("area_slug") || null, genre_slug: r.str("genre_slug") || null };
}

export async function saveShopProfileAction(f: FormData) {
  await run(f, "shop_saved", (u, r) =>
    updateShopProfile(u, r.str("shopId"), shopProfile(r), r.bool("editSlugs") ? shopSlugs(r) : undefined),
  );
}

export async function saveBookingSettingsAction(f: FormData) {
  await run(f, "settings_saved", (u, r) => {
    const s: BookingSettings = {
      hold_minutes: r.reqInt("hold_minutes", "hold"),
      first_call_minutes: r.reqInt("first_call_minutes", "call_order"),
      second_call_minutes: r.reqInt("second_call_minutes", "call_order"),
      min_prep_minutes: r.reqInt("min_prep_minutes", "prep"),
      min_callback_window_minutes: r.reqInt("min_callback_window_minutes", "callback"),
      pre_buffer_minutes: r.reqInt("pre_buffer_minutes", "buffer"),
      post_buffer_minutes: r.reqInt("post_buffer_minutes", "buffer"),
      staffed_from_minute: optHm(r, "staffed_from"),
      staffed_to_minute: optHm(r, "staffed_to"),
      advance_booking_days: r.reqInt("advance_booking_days", "advance_days"),
      guest_cancel_cutoff_minutes: r.reqInt("guest_cancel_cutoff_minutes", "guest_cancel"),
    };
    return updateBookingSettings(u, r.str("shopId"), s);
  });
}

export async function createShopAction(f: FormData) {
  await run(f, "shop_created", async (u, r) => {
    const id = await createShop(u, { ...shopProfile(r), is_public: false }, shopSlugs(r));
    return `/admin/shops/${id}/settings`;
  });
}

const area = (r: Reader) => ({
  name: r.req("name", "name", 60),
  name_zh: r.zh("name_zh", 60),
  travel_buffer_minutes: r.reqInt("travel_buffer_minutes", "buffer"),
  sort: r.int("sort", "sort") ?? 0,
});

export async function addAreaAction(f: FormData) {
  await run(f, "area_added", async (u, r) => {
    await createArea(u, r.str("shopId"), area(r));
  });
}
export async function saveAreaAction(f: FormData) {
  await run(f, "area_saved", (u, r) => updateArea(u, r.str("shopId"), r.str("areaId"), area(r)));
}
export async function deleteAreaAction(f: FormData) {
  await run(f, "area_deleted", (u, r) => deleteArea(u, r.str("shopId"), r.str("areaId")));
}

const link = (r: Reader) => ({ walk_minutes: r.int("walk_minutes", "walk"), sort: r.int("sort", "sort") ?? 0 });

export async function linkStationAction(f: FormData) {
  await run(f, "station_linked", (u, r) => linkStation(u, r.str("shopId"), r.str("stationId"), link(r)));
}
export async function saveShopStationAction(f: FormData) {
  await run(f, "station_link_saved", (u, r) => updateShopStation(u, r.str("shopId"), r.str("stationId"), link(r)));
}
export async function unlinkStationAction(f: FormData) {
  await run(f, "station_unlinked", (u, r) => unlinkStation(u, r.str("shopId"), r.str("stationId")));
}

// ───────────────────────── 本部 ─────────────────────────

const station = (r: Reader): StationInput => ({
  slug: r.str("slug"),
  name: r.req("name", "name", 60),
  name_zh: r.zh("name_zh", 60),
  prefecture: r.req("prefecture", "prefecture", 60),
  prefecture_zh: r.zh("prefecture_zh", 60),
  city: r.req("city", "city", 60),
  city_zh: r.zh("city_zh", 60),
  sort: r.int("sort", "sort") ?? 0,
});

export async function createStationAction(f: FormData) {
  await run(f, "station_created", async (u, r) => {
    await createStation(u, station(r));
  });
}
export async function saveStationAction(f: FormData) {
  await run(f, "station_saved", (u, r) => updateStation(u, r.str("stationId"), station(r)));
}

export async function saveCorporationAction(f: FormData) {
  await run(f, "corp_saved", (u, r) =>
    updateCorporation(u, {
      name: r.req("name", "name", 100),
      name_zh: r.zh("name_zh", 100),
      cross_shop_travel_buffer_minutes: r.reqInt("cross_shop_travel_buffer_minutes", "buffer"),
    }),
  );
}

export async function saveTravelBufferAction(f: FormData) {
  await run(f, "buffer_saved", (u, r) => setTravelBuffer(u, r.str("shopA"), r.str("shopB"), r.int("minutes", "buffer")));
}

// ───────────────────────── 女孩 ─────────────────────────

function castProfile(r: Reader): CastProfile {
  const st = r.str("status") || "active";
  if (st !== "active" && st !== "retired") throw invalid("input");
  return {
    legal_name: r.req("legal_name", "legal_name", 60),
    stage_name: r.req("stage_name", "stage_name", 30),
    age: r.reqInt("age", "age"),
    height_cm: r.int("height_cm", "size"),
    bust_cm: r.int("bust_cm", "size"),
    cup: r.str("cup").toUpperCase() || null,
    waist_cm: r.int("waist_cm", "size"),
    hip_cm: r.int("hip_cm", "size"),
    catch_copy: r.opt("catch_copy", "input", 100),
    catch_copy_zh: r.zh("catch_copy_zh", 100),
    shop_comment: r.opt("shop_comment", "input", 2000),
    shop_comment_zh: r.zh("shop_comment_zh"),
    appeal_comment: r.opt("appeal_comment", "input", 2000),
    appeal_comment_zh: r.zh("appeal_comment_zh"),
    profile_public: r.bool("profile_public"),
    status: st,
    sort: r.int("sort", "sort") ?? 0,
    is_pickup: r.bool("is_pickup"),
    pickup_sort: r.int("pickup_sort", "sort") ?? 0,
  };
}

export async function createCastAction(f: FormData) {
  await run(f, "cast_created", async (u, r) => {
    const shopId = r.str("shopId");
    const id = await createCast(u, shopId, castProfile(r));
    return `/admin/shops/${shopId}/casts/${id}`;
  });
}

export async function saveCastPricesAction(f: FormData) {
  await run(f, "cast_prices_saved", (u, r) => saveCastPrices(u, r.str("shopId"), r.str("castId"), f));
}

export async function saveCastAction(f: FormData) {
  await run(f, "cast_saved", (u, r) => updateCastProfile(u, r.str("castId"), castProfile(r)));
}

export async function transferCastAction(f: FormData) {
  await run(f, "cast_transferred", async (u, r) => {
    const castId = r.str("castId");
    const to = await transferCast(u, castId, r.str("toShopId"));
    // 转走后原店画面看不到她了：跳到新所属店的档案（无权看新店时回原店一览）
    return u.roles.some((g) => g.role === "hq" || (g.role === "manager" && g.shopId === to))
      ? `/admin/shops/${to}/casts/${castId}`
      : `/admin/shops/${r.str("shopId")}/casts`;
  });
}

export async function addContractAction(f: FormData) {
  await run(f, "contract_added", (u, r) => {
    const date = r.str("effective_date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw invalid("date");
    const time = r.str("effective_time") || "00:00";
    const minutes = (() => {
      try {
        return parseHourLabel(time);
      } catch {
        throw invalid("time_format");
      }
    })();
    if (minutes >= 24 * 60) throw invalid("time_format");
    const rules = LINE_KINDS.map((kind) => {
      const pct = r.str(`rate_${kind}`) || "0";
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(pct)) throw invalid("rate");
      return { lineKind: kind, rateBp: Math.round(Number(pct) * 100), fixedYen: r.int(`fixed_${kind}`, "fixed") ?? 0 };
    });
    return addContract(u, r.str("castId"), {
      effectiveFrom: fromBusinessMinutes(date, minutes),
      note: r.opt("note", "note", 500),
      rules,
    }).then(() => undefined);
  });
}

export async function createCastLoginAction(f: FormData) {
  await run(f, "login_created", async (u, r) => {
    await createCastLogin(u, r.str("castId"), r.str("loginId"), r.str("password"));
  });
}

// ───────────────────────── 账号 ─────────────────────────

const ROLES: readonly Role[] = ["staff", "manager", "hq", "finance"];
function grantOf(r: Reader) {
  const role = r.str("role") as Role;
  if (!ROLES.includes(role)) throw invalid("role");
  const shopScoped = role === "staff" || role === "manager";
  return { role, shopId: shopScoped ? r.str("grantShopId") || null : null };
}

export async function createUserAction(f: FormData) {
  await run(f, "user_created", async (u, r) => {
    await createStaffUser(u, {
      loginId: r.str("loginId"),
      displayName: r.str("displayName"),
      password: r.str("password"),
      grants: [grantOf(r)],
    });
  });
}
export async function saveUserAction(f: FormData) {
  await run(f, "user_saved", (u, r) => updateUserProfile(u, r.str("userId"), r.str("displayName")));
}
export async function resetPasswordAction(f: FormData) {
  await run(f, "password_reset", (u, r) => resetPassword(u, r.str("userId"), r.str("password")));
}
export async function setUserActiveAction(f: FormData) {
  const active = f.get("active") === "1";
  await run(f, active ? "user_activated" : "user_deactivated", (u, r) => setUserActive(u, r.str("userId"), active));
}
export async function grantRoleAction(f: FormData) {
  await run(f, "role_granted", (u, r) => grantRole(u, r.str("userId"), grantOf(r)));
}
export async function revokeRoleAction(f: FormData) {
  await run(f, "role_revoked", (u, r) => revokeRole(u, r.str("userId"), r.str("grantId")));
}

export async function savePlayItemAction(f: FormData) {
  await run(f, "play_items_saved", (user) => savePlayItem(user, f));
}

export async function saveCastPlayItemsAction(f: FormData) {
  await run(f, "play_items_saved", (user, r) => saveCastPlayItems(user, r.str("shopId"), r.str("castId"), f));
}
