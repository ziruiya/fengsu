import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { businessDateOf } from "@/lib/time/tokyo";
import { listCustomers, setCustomerBlacklist } from "@/server/admin/customers";
import { getDispatchBoard } from "@/server/admin/reports";
import { shopScope, type ShopScope } from "@/server/admin/ledger";
import type { SessionUser } from "@/server/authz";
import { closePool, query, withTransaction } from "@/server/db";
import { generateDemo } from "@/server/demo/generate";
import { loadUserById } from "@/server/users";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;

/** 第 2 轮管理端整改（2026-12-13）的服务端回归：第 5 条顧客一覧聚合、第 4 条派遣看板派遣先字段。 */
d("管理端第2轮整改：顧客一覧と派遣看板", () => {
  let staff: SessionUser;
  let shop: ShopScope;
  let userIds: Record<string, string>;
  const now = new Date();

  beforeAll(async () => {
    const seed = await resetTestDatabase(now);
    userIds = seed.userIds;
    await withTransaction((client) => generateDemo(client, seed, {
      castsPerShop: 4, daysBack: 2, daysAhead: 3, seed: 11, now,
    }));
    const [fixture] = await query<{ slug: string; shop_id: string; corporation_id: string; day_cutoff_hour: number }>(
      `SELECT s.slug, s.id AS shop_id, s.corporation_id, s.day_cutoff_hour
         FROM shops s WHERE s.slug = 'komaki' LIMIT 1`,
    );
    shop = shopScope({ ...fixture, id: fixture.shop_id });
    staff = (await loadUserById(userIds["komaki.staff"]))!;
    expect(staff).toBeTruthy();
  }, 120_000);

  afterAll(closePool);

  it("顧客一覧：本店の電話番号が件数つきで並び、件数順ソートが効く", async () => {
    const rows = await listCustomers(staff, shop);
    expect(rows.length).toBeGreaterThan(0);
    const [known] = await query<{ customer_phone: string; completed: string }>(
      `SELECT customer_phone, COUNT(*) FILTER (WHERE status = 'completed') AS completed
         FROM bookings WHERE shop_id = $1 AND customer_phone IS NOT NULL AND pii_anonymized_at IS NULL
        GROUP BY customer_phone ORDER BY completed DESC LIMIT 1`,
      [shop.id],
    );
    const row = rows.find((r) => r.phone === known.customer_phone);
    expect(row).toBeTruthy();
    expect(row!.total).toBeGreaterThanOrEqual(Number(known.completed));
    expect(row!.completed).toBe(Number(known.completed));
    expect(row!.last_booking_at).toBeInstanceOf(Date);

    const byCount = await listCustomers(staff, shop, { sort: "count" });
    const totals = byCount.map((r) => r.total);
    expect(totals).toEqual([...totals].sort((a, b) => b - a));
  });

  it("顧客一覧：ブラックリスト絞り込みは登録した番号だけを返す", async () => {
    const rows = await listCustomers(staff, shop);
    const target = rows[0];
    expect(await setCustomerBlacklist(staff, shop, target.phone, true, "一覧テスト")).toBe(true);
    try {
      const only = await listCustomers(staff, shop, { blacklistOnly: true });
      expect(only.length).toBeGreaterThan(0);
      expect(only.every((r) => r.is_blacklisted)).toBe(true);
      expect(only.some((r) => r.phone === target.phone)).toBe(true);
    } finally {
      expect(await setCustomerBlacklist(staff, shop, target.phone, false, "")).toBe(true);
    }
  });

  it("派遣看板：行に派遣先種別・ホテル名・エリア名が付く", async () => {
    const [fixture] = await query<{
      id: string; shop_id: string; corporation_id: string; day_cutoff_hour: number; slug: string;
      starts_at: Date; venue_kind: string; venue_name: string;
    }>(
      `SELECT b.id, b.shop_id, s.corporation_id, s.day_cutoff_hour, s.slug, b.starts_at, b.venue_kind, b.venue_name
         FROM bookings b JOIN shops s ON s.id = b.shop_id
        WHERE b.venue_kind = 'hotel' AND b.venue_name IS NOT NULL
          AND b.status IN ('confirmed', 'dispatched', 'in_service')
        ORDER BY b.starts_at LIMIT 1`,
    );
    expect(fixture).toBeTruthy();
    const scope = shopScope({ ...fixture, id: fixture.shop_id });
    const viewer = (await loadUserById(userIds[`${fixture.slug}.staff`]))!;
    const board = (await getDispatchBoard(viewer, scope, businessDateOf(fixture.starts_at, fixture.day_cutoff_hour)))!;
    const row = board.find((r) => r.id === fixture.id);
    expect(row).toBeTruthy();
    expect(row!.venueKind).toBe("hotel");
    expect(row!.venueName).toBe(fixture.venue_name);
    expect("areaName" in row!).toBe(true);
  });
});
