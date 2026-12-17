import "server-only";
import { createHash } from "node:crypto";
import { normalizePhone } from "@/lib/guest-booking";
import { businessDateOf, businessSlots, fromBusinessMinutes } from "@/lib/time/tokyo";
import { canAccessSiteShop, type SessionUser } from "../authz";
import { query, withTransaction } from "../db";
import { getShopById, getSiteShop, siteCastCondition, siteShopPinned } from "../shops";
import { displayPriceBook, shortestCourseMinutes } from "./timetable";

type ShopScope = { id: string; corporationId: string };
const operators = ["staff", "manager"] as const;

export async function registerWaitlist(shopId: string, castId: string, start: Date, rawPhone: string) {
  const phone = normalizePhone(rawPhone);
  if (!phone || !Number.isFinite(start.getTime())) return null;
  const shop = await getShopById(shopId);
  const site = await getSiteShop();
  if (!shop || (!shop.is_public && !siteShopPinned()) || !shop.accepting_reservations || shop.id !== site?.id) return null;
  const date = businessDateOf(start, shop.day_cutoff_hour);
  if (!businessSlots(shop.open_minute, shop.close_minute, shop.slot_minutes)
    .some((m) => +fromBusinessMinutes(date, m) === +start)) return null;
  const minutes = shortestCourseMinutes(await displayPriceBook(shopId, new Date()));
  if (minutes === null) return null;

  return withTransaction(async (c) => {
    await c.query("SELECT fs_lock_waitlist($1)", [castId]);
    const { rows: [entry] } = await c.query<{ id: string }>(
      `WITH slot AS (
         SELECT tstzrange($3, $3::timestamptz + make_interval(mins => $5), '[)') AS service,
                tstzrange($3::timestamptz - make_interval(mins => pre_buffer_minutes),
                          $3::timestamptz + make_interval(mins => $5 + post_buffer_minutes), '[)') AS occupied
           FROM booking_shop_settings WHERE shop_id = $1
       )
       INSERT INTO booking_waitlist (shop_id, cast_id, starts_at, phone, service_period, occupied)
       SELECT $1, $2, $3, $4, service, occupied FROM slot
        WHERE EXISTS (SELECT 1 FROM casts c JOIN shops home ON home.id = c.home_shop_id
                       WHERE c.id = $2 AND c.status = 'active' AND c.profile_public
                         AND ${siteCastCondition("c", "home", "$1")})
          AND fs_waitlist_eligible($1, $2, service) AND fs_waitlist_blocked($2, occupied)
       ON CONFLICT (shop_id, cast_id, starts_at, phone) DO NOTHING
       RETURNING id`, [shopId, castId, start, phone, minutes],
    );
    return entry?.id ?? null;
  });
}

export async function lookupWaitlist(id: string, rawPhone: string) {
  const phone = normalizePhone(rawPhone);
  if (!phone) return null;
  const [row] = await query<{ status: "expired" | "available" | "waiting"; starts_at: Date; cast_id: string; day_cutoff_hour: number }>(
    `SELECT w.starts_at, w.cast_id, s.day_cutoff_hour, CASE
       WHEN w.starts_at <= clock_timestamp() THEN 'expired'
       WHEN n.waitlist_id IS NOT NULL AND fs_waitlist_eligible(w.shop_id, w.cast_id, w.service_period)
         AND NOT fs_waitlist_blocked(w.cast_id, w.occupied) THEN 'available'
       ELSE 'waiting' END AS status
       FROM booking_waitlist w JOIN shops s ON s.id = w.shop_id
       LEFT JOIN booking_waitlist_notifications n ON n.waitlist_id = w.id
      WHERE w.id = $1 AND w.phone = $2`, [id, phone],
  );
  return row ?? null;
}

export async function listWaitlistTasks(user: SessionUser, shop: ShopScope) {
  if (!canAccessSiteShop(user, shop, operators)) return [];
  return query<{ id: string; cast: string; starts_at: Date; last4: string }>(
    `SELECT w.id, c.stage_name AS cast, w.starts_at, right(w.phone, 4) AS last4
       FROM booking_waitlist_notifications n JOIN booking_waitlist w ON w.id = n.waitlist_id
       JOIN casts c ON c.id = w.cast_id
      WHERE w.shop_id = $1 AND n.contacted_at IS NULL AND w.starts_at > clock_timestamp()
        AND fs_waitlist_eligible(w.shop_id, w.cast_id, w.service_period)
        AND NOT fs_waitlist_blocked(w.cast_id, w.occupied)
      ORDER BY w.starts_at, w.created_at, w.id`, [shop.id],
  );
}

export function waitlistTaskVersion(tasks: { id: string }[]) {
  return createHash("sha256").update(tasks.map((task) => task.id).join(",")).digest("hex");
}

export async function handleWaitlistTask(user: SessionUser, shop: ShopScope, id: string, operation: "reveal" | "contacted") {
  if (!canAccessSiteShop(user, shop, operators)) return null;
  return withTransaction(async (c) => {
    const { rows: [entry] } = await c.query<{ phone: string }>(
      `SELECT w.phone FROM booking_waitlist_notifications n JOIN booking_waitlist w ON w.id = n.waitlist_id
        WHERE w.id = $1 AND w.shop_id = $2 AND n.contacted_at IS NULL AND w.starts_at > clock_timestamp()
          AND fs_waitlist_eligible(w.shop_id, w.cast_id, w.service_period)
          AND NOT fs_waitlist_blocked(w.cast_id, w.occupied) FOR UPDATE OF n`, [id, shop.id],
    );
    if (!entry) return null;
    if (operation === "contacted") {
      await c.query("UPDATE booking_waitlist_notifications SET contacted_at = clock_timestamp(), contacted_by = $2 WHERE waitlist_id = $1", [id, user.id]);
    }
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id)
       VALUES ($1, $2, $3, 'booking_waitlist', $4)`, [user.id, shop.id, `waitlist.${operation}`, id],
    );
    return operation === "reveal" ? { phone: entry.phone } : {};
  });
}
