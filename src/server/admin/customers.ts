import "server-only";
import type { PoolClient } from "pg";
import { normalizeStaffPhone } from "@/lib/staff-phone";
import { canAccessSiteShop, CUSTOMER_ROLES, type SessionUser } from "../authz";
import type { BookingStatus } from "../booking/kernel";
import { query, withTransaction } from "../db";
import type { ShopScope } from "./ledger";
import { audit } from "./master-common";

const CUSTOMER_HISTORY_PAGE_SIZE = 20;

export type CustomerNote = { id: string; body: string; author: string; createdAt: Date };
export type CustomerStripData = {
  isBlacklisted: boolean;
  blacklistReason: string | null;
  total: number;
  notes: CustomerNote[];
};

/** 单店化 B-2：客人计数/历史只含本站预约（$3 = 本站 shop id）；黑名单/备注仍为客人级法人数据。 */
const BOOKING_SCOPE = `WHERE s.corporation_id = $1 AND b.customer_phone = $2 AND b.shop_id = $3 AND b.pii_anonymized_at IS NULL`;

const BOOKING_COUNTS = `count(*)::int AS total,
  count(*) FILTER (WHERE b.status = 'completed')::int AS completed,
  count(*) FILTER (WHERE b.status IN ('cancelled_by_customer', 'cancelled_by_store'))::int AS cancelled,
  count(*) FILTER (WHERE b.status = 'no_show')::int AS no_show`;

type BookingCounts = { total: number; completed: number; cancelled: number; no_show: number };

type CustomerListRow = BookingCounts & {
  phone: string;
  name: string | null;
  last_booking_at: Date | null;
  is_blacklisted: boolean;
};

export async function listCustomers(
  viewer: SessionUser, shop: ShopScope, { blacklistOnly = false, sort = "last" }: {
    blacklistOnly?: boolean; sort?: "count" | "last";
  } = {},
): Promise<CustomerListRow[]> {
  if (!canAccessSiteShop(viewer, shop, CUSTOMER_ROLES)) return [];
  return query<CustomerListRow>(
    `WITH phones AS (
       SELECT customer_phone AS phone FROM bookings
        WHERE shop_id = $2 AND pii_anonymized_at IS NULL AND customer_phone IS NOT NULL
       UNION
       SELECT phone FROM customer_flags WHERE corporation_id = $1 AND updated_shop_id = $2
       UNION
       SELECT phone FROM customer_notes WHERE corporation_id = $1 AND shop_id = $2
     ), scoped_bookings AS (
       SELECT b.id, b.customer_phone, b.customer_name, b.starts_at, b.status FROM bookings b JOIN shops s ON s.id = b.shop_id JOIN phones p ON p.phone = b.customer_phone
        WHERE s.corporation_id = $1 AND b.shop_id = $2 AND b.pii_anonymized_at IS NULL
     ), counts AS (
       SELECT b.customer_phone AS phone, ${BOOKING_COUNTS}
         FROM scoped_bookings b GROUP BY b.customer_phone
     ), latest AS (
       SELECT DISTINCT ON (customer_phone) customer_phone AS phone, customer_name, starts_at
         FROM scoped_bookings ORDER BY customer_phone, starts_at DESC, id DESC
     )
     SELECT p.phone, l.customer_name AS name, l.starts_at AS last_booking_at,
            coalesce(c.total, 0) AS total, coalesce(c.completed, 0) AS completed,
            coalesce(c.cancelled, 0) AS cancelled, coalesce(c.no_show, 0) AS no_show,
            coalesce(f.is_blacklisted, false) AS is_blacklisted
       FROM phones p LEFT JOIN counts c USING (phone) LEFT JOIN latest l USING (phone)
       LEFT JOIN customer_flags f ON f.corporation_id = $1 AND f.phone = p.phone
      WHERE NOT $3 OR f.is_blacklisted
      ORDER BY CASE WHEN $4 THEN c.total END DESC NULLS LAST, l.starts_at DESC NULLS LAST, p.phone`,
    [shop.corporationId, shop.id, blacklistOnly, sort === "count"],
  );
}

async function readCustomerMetadata(corporationId: string, phone: string, noteLimit: number | null) {
  const [flags, notes] = await Promise.all([
    query<{ is_blacklisted: boolean; blacklist_reason: string | null }>(
      `SELECT is_blacklisted, blacklist_reason FROM customer_flags WHERE corporation_id = $1 AND phone = $2`,
      [corporationId, phone],
    ),
    query<CustomerNote>(
      `SELECT n.id, n.body, u.display_name AS author, n.created_at AS "createdAt"
         FROM customer_notes n JOIN users u ON u.id = n.created_by
        WHERE n.corporation_id = $1 AND n.phone = $2
        ORDER BY n.created_at DESC, n.id DESC LIMIT $3`,
      [corporationId, phone, noteLimit],
    ),
  ]);
  return {
    isBlacklisted: flags[0]?.is_blacklisted ?? false,
    blacklistReason: flags[0]?.is_blacklisted ? flags[0].blacklist_reason : null,
    notes,
  };
}

export async function getCustomerStrip(viewer: SessionUser, shop: ShopScope, rawPhone: string): Promise<CustomerStripData | null> {
  const phone = normalizeStaffPhone(rawPhone);
  if (!phone || !canAccessSiteShop(viewer, shop, CUSTOMER_ROLES)) return null;
  const [metadata, [counts]] = await Promise.all([
    readCustomerMetadata(shop.corporationId, phone, 3),
    query<{ total: number }>(`SELECT count(*)::int AS total FROM bookings b JOIN shops s ON s.id = b.shop_id ${BOOKING_SCOPE}`, [shop.corporationId, phone, shop.id]),
  ]);
  return { ...metadata, total: counts.total };
}

type HistoryRow = {
  id: string;
  stage_name: string;
  starts_at: Date;
  status: BookingStatus;
};

export async function getCustomerProfile(viewer: SessionUser, shop: ShopScope, rawPhone: string, page = 0) {
  const phone = normalizeStaffPhone(rawPhone);
  if (!phone || !canAccessSiteShop(viewer, shop, CUSTOMER_ROLES)) return null;
  const params = [shop.corporationId, phone, shop.id];
  const [metadata, [counts]] = await Promise.all([
    readCustomerMetadata(shop.corporationId, phone, null),
    query<BookingCounts>(
      `SELECT ${BOOKING_COUNTS}
         FROM bookings b JOIN shops s ON s.id = b.shop_id ${BOOKING_SCOPE}`, params,
    ),
  ]);
  const lastPage = Math.max(0, Math.ceil(counts.total / CUSTOMER_HISTORY_PAGE_SIZE) - 1);
  const currentPage = Math.max(0, Math.min(page, lastPage));
  const history = await query<HistoryRow>(
    `SELECT b.id, c.stage_name, b.starts_at, b.status
       FROM bookings b JOIN shops s ON s.id = b.shop_id JOIN casts c ON c.id = b.cast_id
       ${BOOKING_SCOPE}
      ORDER BY b.starts_at DESC, b.id DESC LIMIT $4 OFFSET $5`,
    [...params, CUSTOMER_HISTORY_PAGE_SIZE, currentPage * CUSTOMER_HISTORY_PAGE_SIZE],
  );
  return { phone, ...metadata, counts, history, page: currentPage, lastPage };
}

export type CustomerProfile = NonNullable<Awaited<ReturnType<typeof getCustomerProfile>>>;

export async function setCustomerBlacklist(
  viewer: SessionUser, shop: ShopScope, rawPhone: string, isBlacklisted: boolean, rawReason: string, client?: PoolClient,
): Promise<boolean> {
  const phone = normalizeStaffPhone(rawPhone);
  const reason = isBlacklisted ? rawReason.trim() : null;
  if (!phone || !canAccessSiteShop(viewer, shop, CUSTOMER_ROLES) || (isBlacklisted && (!reason || reason.length > 1000))) return false;
  const write = async (c: PoolClient) => {
    const { rowCount } = await c.query(
      `INSERT INTO customer_flags (corporation_id, phone, is_blacklisted, blacklist_reason, updated_by, updated_shop_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (corporation_id, phone) DO UPDATE SET
         is_blacklisted = EXCLUDED.is_blacklisted, blacklist_reason = EXCLUDED.blacklist_reason,
         updated_by = EXCLUDED.updated_by, updated_shop_id = EXCLUDED.updated_shop_id, updated_at = now()
       WHERE (customer_flags.is_blacklisted, customer_flags.blacklist_reason, customer_flags.updated_shop_id)
          IS DISTINCT FROM (EXCLUDED.is_blacklisted, EXCLUDED.blacklist_reason, EXCLUDED.updated_shop_id)`,
      [shop.corporationId, phone, isBlacklisted, reason, viewer.id, shop.id],
    );
    if (rowCount) await audit(c, viewer, {
      shopId: shop.id, action: "customer.blacklist", targetType: "corporation", targetId: shop.corporationId,
      detail: { isBlacklisted },
    });
    return true;
  };
  return client ? write(client) : withTransaction(write);
}

export async function addCustomerNote(viewer: SessionUser, shop: ShopScope, rawPhone: string, rawBody: string, client?: PoolClient): Promise<boolean> {
  const phone = normalizeStaffPhone(rawPhone);
  const body = rawBody.trim();
  if (!phone || !body || body.length > 2000 || !canAccessSiteShop(viewer, shop, CUSTOMER_ROLES)) return false;
  const write = async (c: PoolClient) => {
    const { rows: [note] } = await c.query<{ id: string }>(
      `INSERT INTO customer_notes (corporation_id, phone, body, created_by, shop_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [shop.corporationId, phone, body, viewer.id, shop.id],
    );
    await audit(c, viewer, {
      shopId: shop.id, action: "customer.note.add", targetType: "customer_note", targetId: note.id,
    });
    return true;
  };
  return client ? write(client) : withTransaction(write);
}
