import "server-only";
import { normalizeStaffPhone } from "@/lib/staff-phone";
import { canAccessShop, CUSTOMER_ROLES, type SessionUser } from "../authz";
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

const BOOKING_SCOPE = `WHERE s.corporation_id = $1 AND b.customer_phone = $2 AND b.pii_anonymized_at IS NULL`;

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
  if (!phone || !canAccessShop(viewer, shop, CUSTOMER_ROLES)) return null;
  const [metadata, [counts]] = await Promise.all([
    readCustomerMetadata(shop.corporationId, phone, 3),
    query<{ total: number }>(`SELECT count(*)::int AS total FROM bookings b JOIN shops s ON s.id = b.shop_id ${BOOKING_SCOPE}`, [shop.corporationId, phone]),
  ]);
  return { ...metadata, total: counts.total };
}

type HistoryRow = {
  id: string;
  shop_name: string;
  shop_name_zh: string | null;
  stage_name: string;
  starts_at: Date;
  status: BookingStatus;
};

export async function getCustomerProfile(viewer: SessionUser, shop: ShopScope, rawPhone: string, page = 0) {
  const phone = normalizeStaffPhone(rawPhone);
  if (!phone || !canAccessShop(viewer, shop, CUSTOMER_ROLES)) return null;
  const params = [shop.corporationId, phone];
  const [metadata, [counts]] = await Promise.all([
    readCustomerMetadata(shop.corporationId, phone, null),
    query<{ total: number; completed: number; cancelled: number; no_show: number }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE b.status = 'completed')::int AS completed,
              count(*) FILTER (WHERE b.status IN ('cancelled_by_customer', 'cancelled_by_store'))::int AS cancelled,
              count(*) FILTER (WHERE b.status = 'no_show')::int AS no_show
         FROM bookings b JOIN shops s ON s.id = b.shop_id ${BOOKING_SCOPE}`, params,
    ),
  ]);
  const lastPage = Math.max(0, Math.ceil(counts.total / CUSTOMER_HISTORY_PAGE_SIZE) - 1);
  const currentPage = Math.max(0, Math.min(page, lastPage));
  const history = await query<HistoryRow>(
    `SELECT b.id, s.name AS shop_name, s.name_zh AS shop_name_zh, c.stage_name, b.starts_at, b.status
       FROM bookings b JOIN shops s ON s.id = b.shop_id JOIN casts c ON c.id = b.cast_id
       ${BOOKING_SCOPE}
      ORDER BY b.starts_at DESC, b.id DESC LIMIT $3 OFFSET $4`,
    [...params, CUSTOMER_HISTORY_PAGE_SIZE, currentPage * CUSTOMER_HISTORY_PAGE_SIZE],
  );
  return { phone, ...metadata, counts, history, page: currentPage, lastPage };
}

export type CustomerProfile = NonNullable<Awaited<ReturnType<typeof getCustomerProfile>>>;

export async function setCustomerBlacklist(
  viewer: SessionUser, shop: ShopScope, rawPhone: string, isBlacklisted: boolean, rawReason: string,
): Promise<boolean> {
  const phone = normalizeStaffPhone(rawPhone);
  const reason = isBlacklisted ? rawReason.trim() : null;
  if (!phone || !canAccessShop(viewer, shop, CUSTOMER_ROLES) || (isBlacklisted && (!reason || reason.length > 1000))) return false;
  return withTransaction(async (c) => {
    const { rowCount } = await c.query(
      `INSERT INTO customer_flags (corporation_id, phone, is_blacklisted, blacklist_reason, updated_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (corporation_id, phone) DO UPDATE SET
         is_blacklisted = EXCLUDED.is_blacklisted, blacklist_reason = EXCLUDED.blacklist_reason,
         updated_by = EXCLUDED.updated_by, updated_at = now()
       WHERE (customer_flags.is_blacklisted, customer_flags.blacklist_reason)
          IS DISTINCT FROM (EXCLUDED.is_blacklisted, EXCLUDED.blacklist_reason)`,
      [shop.corporationId, phone, isBlacklisted, reason, viewer.id],
    );
    if (rowCount) await audit(c, viewer, {
      shopId: shop.id, action: "customer.blacklist", targetType: "corporation", targetId: shop.corporationId,
      detail: { isBlacklisted },
    });
    return true;
  });
}

export async function addCustomerNote(viewer: SessionUser, shop: ShopScope, rawPhone: string, rawBody: string): Promise<boolean> {
  const phone = normalizeStaffPhone(rawPhone);
  const body = rawBody.trim();
  if (!phone || !body || body.length > 2000 || !canAccessShop(viewer, shop, CUSTOMER_ROLES)) return false;
  return withTransaction(async (c) => {
    const { rows: [note] } = await c.query<{ id: string }>(
      `INSERT INTO customer_notes (corporation_id, phone, body, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
      [shop.corporationId, phone, body, viewer.id],
    );
    await audit(c, viewer, {
      shopId: shop.id, action: "customer.note.add", targetType: "customer_note", targetId: note.id,
    });
    return true;
  });
}
