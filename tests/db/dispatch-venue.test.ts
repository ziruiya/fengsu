import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guestMessages } from "@/i18n/messages/guest";
import { parseBookingRef } from "@/lib/guest-booking";
import { addDays, fromBusinessMinutes } from "@/lib/time/tokyo";
import { getBookingDetail, shopScope } from "@/server/admin/ledger";
import { confirmBooking, logCallAttempt } from "@/server/admin/operations";
import { closePool, query } from "@/server/db";
import { submitBooking, type Selection } from "@/server/guest/booking";
import { shopJsonLd } from "@/server/guest/seo";
import type { SeedResult } from "@/server/seed";
import { getPublicShopBySlug, getShopById, toPublicShopView } from "@/server/shops";
import { loadUserById } from "@/server/users";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const db = TEST_DATABASE_URL ? describe : describe.skip;

db("無店舗型の派遣先", () => {
  let seed: SeedResult;
  let selection: Selection;
  let ref: { shopSlug: string; cast: string; start: string };
  const hotel = { kind: "hotel", name: "架空ホテル", address: "" } as const;

  beforeAll(async () => {
    seed = await resetTestDatabase();
    const shopId = seed.shopIds.komaki;
    const cast = seed.castIds.sakura;
    const date = addDays(seed.startDate, 8);
    const at = (hour: number) => fromBusinessMinutes(date, hour * 60);
    await query("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
    await query(
      `INSERT INTO shifts (shop_id, cast_id, period, status, host_approved_by, host_approved_at)
       VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, now())`,
      [shopId, cast, at(12), at(18), seed.userIds["komaki.manager"]],
    );
    const [{ id: courseId }] = await query<{ id: string }>(
      "SELECT id FROM courses WHERE shop_id = $1 AND minutes = 60", [shopId],
    );
    const [{ id: dispatchAreaId }] = await query<{ id: string }>(
      "SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 ORDER BY sort LIMIT 1", [shopId],
    );
    ref = { shopSlug: "komaki", cast, start: at(13).toISOString() };
    selection = { courseId, dispatchAreaId, venue: null, nomination: "main", optionIds: [], extensionMinutes: 0, firstVisit: false };
  }, 60_000);
  afterAll(closePool);

  const submit = (venue: Selection["venue"]) => submitBooking(
    ref, { ...selection, venue }, { phone: "00001234567", name: null, note: null }, randomUUID(),
  );

  it("公開ビューと構造化データに内部住所を出さない；客人端 slug 只认本站", async () => {
    for (const slug of ["komaki", "gifu", "nagoya"]) {
      const shop = (await getShopById(seed.shopIds[slug]))!;
      expect(shop.business_type).toBe("dispatch");
      expect(shop.public_address).toBeTruthy();
      const view = toPublicShopView(shop, []);
      expect(view.location.mode).toBe("dispatch");
      expect(JSON.stringify(view)).not.toContain(shop.public_address!);
      expect(JSON.stringify(shopJsonLd(view, null))).not.toContain("streetAddress");
    }
    expect(await getPublicShopBySlug("komaki")).not.toBeNull();
    expect(await getPublicShopBySlug("gifu")).toBeNull();
    expect(await getPublicShopBySlug("nagoya")).toBeNull();
  });

  it("派遣先の種別、ホテル名、自宅の住所を検証する", async () => {
    expect(await submit(null)).toEqual({ ok: false, message: guestMessages.ja.errors.chooseVenue });
    expect(await submit({ ...hotel, name: " " })).toEqual({ ok: false, message: guestMessages.ja.errors.venueNameRequired });
    expect(await submit({ kind: "home", name: "", address: "" })).toEqual({
      ok: false, message: guestMessages.ja.errors.venueAddressRequired,
    });
  });

  it("ホテル名だけで仮予約でき、交通費と派遣先を保存し、復唱後に確定できる", async () => {
    const hold = await submit(hotel);
    if (!hold.ok) throw new Error(hold.message);
    const [booking] = await query<{ id: string }>(
      `SELECT b.id, b.venue_kind, b.venue_name, b.venue_address, q.lines
         FROM bookings b JOIN price_quotes q ON q.id = b.price_quote_id WHERE b.booking_no = $1`,
      [parseBookingRef(hold.bookingRef)!.bookingNo],
    );
    expect(booking).toMatchObject({
      venue_kind: "hotel", venue_name: hotel.name, venue_address: null,
      lines: expect.arrayContaining([expect.objectContaining({ kind: "area_fee", refId: selection.dispatchAreaId })]),
    });
    const user = (await loadUserById(seed.userIds["komaki.staff"]))!;
    const scope = shopScope((await getShopById(seed.shopIds.komaki))!);
    expect(await getBookingDetail(user, scope, booking.id)).toMatchObject({
      venueKind: "hotel", venueName: hotel.name, venueAddress: null,
    });
    await logCallAttempt(user, scope, booking.id, { result: "connected", nextContactAt: null, note: null });
    const readback = { time: true, course: true, total: true, cancelPolicy: true };
    await expect(confirmBooking(user, scope, booking.id, readback)).rejects.toMatchObject({
      detail: { code: "invalid", reason: "readback" },
    });
    await confirmBooking(user, scope, booking.id, { ...readback, venue: true });
    expect(await getBookingDetail(user, scope, booking.id)).toMatchObject({ status: "confirmed" });
  });
});
