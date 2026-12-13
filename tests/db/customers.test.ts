import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { businessDateOf } from "@/lib/time/tokyo";
import { addCustomerNote, getCustomerProfile, getCustomerStrip, setCustomerBlacklist } from "@/server/admin/customers";
import { getBookingDetail, getLedger, shopScope, type ShopScope } from "@/server/admin/ledger";
import type { SessionUser } from "@/server/authz";
import { closePool, query, withTransaction } from "@/server/db";
import { generateDemo } from "@/server/demo/generate";
import { loadUserById } from "@/server/users";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;

d("電話番号軸の顧客管理", () => {
  let staff: SessionUser;
  let hq: SessionUser;
  let shop: ShopScope;
  let booking: { id: string; customer_phone: string; updated_at: Date };
  const now = new Date();

  beforeAll(async () => {
    const seed = await resetTestDatabase(now);
    await withTransaction((client) => generateDemo(client, seed, {
      castsPerShop: 4, daysBack: 2, daysAhead: 3, seed: 11, now,
    }));
    const [fixture] = await query<typeof booking & {
      slug: string; shop_id: string; corporation_id: string; day_cutoff_hour: number;
    }>(
      `SELECT b.id, b.customer_phone, b.updated_at, s.slug, b.shop_id, s.corporation_id, s.day_cutoff_hour
         FROM bookings b JOIN shops s ON s.id = b.shop_id
        WHERE b.channel = 'web' AND b.status = 'confirmed' ORDER BY b.starts_at, b.id LIMIT 1`,
    );
    booking = fixture;
    shop = shopScope({ ...fixture, id: fixture.shop_id });
    staff = (await loadUserById(seed.userIds[`${fixture.slug}.staff`]))!;
    hq = (await loadUserById(seed.userIds.hq))!;
  }, 120_000);

  afterAll(closePool);

  async function ledgerRow() {
    const ledger = (await getLedger(staff, shop, businessDateOf(now, shop.dayCutoffHour)))!;
    return Object.values(ledger).flat().find((row) => row.id === booking.id);
  }

  it("別法人の同一番号は無視し、自法人の登録・解除は台帳と予約詳細に即時反映する", async () => {
    const phone = booking.customer_phone;
    const [foreign] = await query<{ id: string }>(`INSERT INTO corporations (name) VALUES ('テスト別法人') RETURNING id`);
    await query(
      `INSERT INTO customer_flags (corporation_id, phone, is_blacklisted, blacklist_reason, updated_by)
       VALUES ($1, $2, true, '別法人の理由', $3)`, [foreign.id, phone, staff.id],
    );

    expect(await getCustomerStrip(staff, { ...shop, corporationId: foreign.id }, phone)).toBeNull();
    expect(await ledgerRow()).toMatchObject({ isBlacklistedWebBooking: false });
    expect((await getBookingDetail(staff, shop, booking.id))?.customer).toMatchObject({
      isBlacklisted: false, blacklistReason: null,
    });

    const formatted = `${phone.slice(0, 3)}-${phone.slice(3, -4)}-${phone.slice(-4)}`;
    expect(await setCustomerBlacklist(staff, shop, formatted, true, "確認時に注意")).toBe(true);
    expect(await ledgerRow()).toMatchObject({ isBlacklistedWebBooking: true });
    expect((await getBookingDetail(staff, shop, booking.id))?.customer).toMatchObject({
      isBlacklisted: true, blacklistReason: "確認時に注意",
    });
    expect(await getCustomerProfile(hq, shop, formatted)).toMatchObject({
      phone, isBlacklisted: true, history: expect.arrayContaining([expect.objectContaining({ id: booking.id })]),
    });
    expect(await setCustomerBlacklist(hq, shop, phone, false, "")).toBe(true);
    expect(await ledgerRow()).toMatchObject({ isBlacklistedWebBooking: false });
    expect(await query(`SELECT updated_at FROM bookings WHERE id = $1`, [booking.id])).toEqual([
      { updated_at: booking.updated_at },
    ]);
    expect(await query(
      `SELECT detail FROM audit_logs WHERE action = 'customer.blacklist' AND shop_id = $1 ORDER BY id`, [shop.id],
    )).toEqual([{ detail: { isBlacklisted: true } }, { detail: { isBlacklisted: false } }]);
  });

  it("備考に記録者と日時を保存し、監査を1件追加する", async () => {
    const phone = booking.customer_phone;
    const started = Date.now();
    const auditRows = () => query<{ actor_user_id: string; target_id: string; detail: object }>(
      `SELECT actor_user_id, target_id, detail FROM audit_logs WHERE action = 'customer.note.add' AND shop_id = $1`,
      [shop.id],
    );
    const before = await auditRows();
    expect(await addCustomerNote(staff, shop, phone, "  折り返し希望  ")).toBe(true);

    const [note] = await query<{ id: string; body: string; created_by: string; created_at: Date }>(
      `SELECT id, body, created_by, created_at FROM customer_notes WHERE corporation_id = $1 AND phone = $2`,
      [shop.corporationId, phone],
    );
    expect(note).toMatchObject({ body: "折り返し希望", created_by: staff.id });
    expect(note.created_at.getTime()).toBeGreaterThanOrEqual(started);
    expect(note.created_at.getTime()).toBeLessThanOrEqual(Date.now());
    expect((await getCustomerProfile(hq, shop, phone))?.notes).toEqual([
      { id: note.id, body: note.body, author: staff.displayName, createdAt: note.created_at },
    ]);
    const after = await auditRows();
    expect(after).toHaveLength(before.length + 1);
    expect(after).toContainEqual({ actor_user_id: staff.id, target_id: note.id, detail: {} });
  });
});
