import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, getPool, query, withTransaction } from "@/server/db";
import { addDays, businessDateOf, fromBusinessMinutes } from "@/lib/time/tokyo";
import { createHold, setActor, terminate } from "@/server/booking/kernel";
import { cancelBooking, previewBooking, submitBooking, type Selection } from "@/server/guest/booking";
import { getShopDayTimetable } from "@/server/guest/timetable";
import { getShopById } from "@/server/shops";
import { createDraftFrom, createPriceQuote, getPriceQuote, publishPriceBook } from "@/server/pricing/repo";
import { issueCoupon, listHeldCoupons, type CouponSelection } from "@/server/pricing/coupons";
import type { QuoteInput } from "@/server/pricing/engine";
import type { Member } from "@/server/members";
import type { SeedResult } from "@/server/seed";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const db = TEST_DATABASE_URL ? describe : describe.skip;

db("§7.2–7.3、§11 二期优惠券、人数倍率和先行预约", () => {
  let seed: SeedResult;
  let member: Member;
  let courseId: string;
  let shopId: string;
  let day = 8;
  const now = () => new Date();
  const contact = { phone: "09000009998", name: "テスト客", note: null };
  const holder = () => ({ memberId: member.id });
  const dateAt = (offset: number) => addDays(businessDateOf(now(), 6), offset);
  const at = (date: string, hour: number) => fromBusinessMinutes(date, hour * 60);

  async function shift(castId: string, date: string) {
    await query(
      `INSERT INTO shifts (shop_id, cast_id, period, status, host_approved_by, host_approved_at)
       VALUES ($1, $2, tstzrange($3,$4,'[)'), 'confirmed', $5, now())`,
      [shopId, castId, at(date, 12), at(date, 18), seed.userIds["komaki.manager"]],
    );
  }

  async function fixture(cast = "sakura", date = dateAt(day++)) {
    const castId = seed.castIds[cast];
    await shift(castId, date);
    const [{ id: dispatchAreaId }] = await query<{ id: string }>(
      "SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 ORDER BY sort LIMIT 1", [shopId],
    );
    const input: QuoteInput = { startAt: at(date, 13), courseId, castId, nomination: "main", dispatchAreaId };
    const selection: Selection = {
      courseId, nomination: "main", extensionMinutes: 0, optionIds: [], dispatchAreaId, venue: { kind: "hotel", name: "架空ホテル", address: "" }, firstVisit: false,
    };
    return { input, castId, date, ref: { shopSlug: "komaki", cast: castId, start: input.startAt.toISOString() }, selection };
  }

  async function campaign({ stackable = true, declared = false, exclusions = [] as string[], kind = "fixed" } = {}) {
    const [{ id }] = await query<{ id: string }>(
      `INSERT INTO coupon_campaigns (corporation_id, shop_id, title, kind, discount_yen, stackable, exclusions,
          declaration_required, public_claim, starts_at, expires_at, total_limit, person_limit)
       VALUES ($1,$2,'テスト券',$3,1000,$4,$5,$6,true,now() - interval '1 day',now() + interval '60 days',10,1)
       RETURNING id`,
      [seed.corporationId, shopId, kind, stackable, exclusions, declared],
    );
    return id;
  }

  async function issue(id: string) {
    return withTransaction((c) => issueCoupon(c, shopId, id, holder()));
  }

  function selectCoupon(code: string, castId: string, declared = true): CouponSelection {
    return { codes: [code], declared, castId, holder: holder(), channel: "web" };
  }

  async function hold(f: Awaited<ReturnType<typeof fixture>>, quoteId: string) {
    return withTransaction(async (c) => {
      await setActor(c, { id: null, role: "guest", source: "web" });
      return createHold(c, {
        shopId, castId: f.castId, startsAt: f.input.startAt, endsAt: at(f.date, 14),
        priceQuoteId: quoteId, channel: "web", phone: contact.phone,
        dispatchAreaId: f.input.dispatchAreaId ?? null,
      });
    });
  }

  beforeAll(async () => {
    seed = await resetTestDatabase(now());
    shopId = seed.shopIds.komaki;
    await query("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800 WHERE shop_id = $1", [shopId]);
    const [course] = await query<{ id: string }>("SELECT id FROM courses WHERE shop_id = $1 AND minutes = 60", [shopId]);
    courseId = course.id;
    const [row] = await query<{ id: string }>(
      "INSERT INTO members (corporation_id, phone, name, password_hash) VALUES ($1,$2,$3,'test') RETURNING id",
      [seed.corporationId, contact.phone, contact.name],
    );
    member = { ...row, corporation_id: seed.corporationId, phone: contact.phone, name: contact.name };
  }, 60_000);
  afterAll(closePool);

  it("两个不同空档持同码并发写预约，仅一笔核销成功", async () => {
    const a = await fixture("sakura");
    const b = await fixture("mio", a.date);
    const code = await issue(await campaign());
    // 两份报价都先出炉，以便真正测试数据库而非只测预览时的已核销判断。
    const [qa, qb] = await Promise.all([a, b].map((f) => withTransaction((c) =>
      createPriceQuote(c, shopId, f.input, { coupons: selectCoupon(code, f.castId) }))));
    const results = await Promise.allSettled([hold(a, qa.id), hold(b, qb.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "coupon_unavailable" } });
    const rows = await query(
      `SELECT r.booking_id FROM coupon_redemptions r JOIN coupon_codes cc ON cc.id = r.code_id
        WHERE cc.code = $1 AND r.released_at IS NULL`, [code],
    );
    expect(rows).toHaveLength(1);
  });

  it("客人取消后同码恢复，保留原核销和释放流水", async () => {
    const a = await fixture();
    const b = await fixture();
    const code = await issue(await campaign());
    const submit = (f: typeof a) => submitBooking(f.ref, { ...f.selection, couponCodes: [code] }, contact, randomUUID(), now(), "ja", member);
    const first = await submit(a);
    if (!first.ok || !first.guestToken) throw new Error("first coupon booking failed");
    expect((await listHeldCoupons(getPool(), shopId, holder(), now())).map((c) => c.code)).not.toContain(code);
    expect(await cancelBooking({ kind: "token", token: first.guestToken })).toMatchObject({ ok: true });
    expect((await listHeldCoupons(getPool(), shopId, holder(), now())).map((c) => c.code)).toContain(code);
    expect(await submit(b)).toMatchObject({ ok: true });
    expect(await query(
      `SELECT r.release_reason FROM coupon_redemptions r JOIN coupon_codes cc ON cc.id = r.code_id
        WHERE cc.code = $1 ORDER BY r.id`, [code],
    )).toEqual([{ release_reason: "cancelled_by_customer" }, { release_reason: null }]);
  });

  it("计价入口拒绝不可并用券与积分或另一张券同用", async () => {
    const { input, castId } = await fixture();
    const code = await issue(await campaign({ stackable: false }));
    const other = await issue(await campaign());
    await expect(withTransaction((c) => createPriceQuote(c, shopId, { ...input, pointsDiscountYen: 100 },
      { coupons: selectCoupon(code, castId) }))).rejects.toMatchObject({ code: "COUPON_NOT_STACKABLE" });
    await expect(withTransaction((c) => createPriceQuote(c, shopId, input,
      { coupons: { ...selectCoupon(code, castId), codes: [code, other] } }))).rejects.toMatchObject({ code: "COUPON_NOT_STACKABLE" });
  });

  it("本指名命中多选排除集合时禁止核销", async () => {
    const { input, castId } = await fixture();
    const code = await issue(await campaign({ exclusions: ["main_nomination", "repeat_cast"] }));
    await expect(withTransaction((c) => createPriceQuote(c, shopId, input,
      { coupons: selectCoupon(code, castId) }))).rejects.toMatchObject({ code: "COUPON_UNAVAILABLE" });
  });

  it("申告制未申告时不进快照，显式申告后预览扣减", async () => {
    const f = await fixture();
    const code = await issue(await campaign({ declared: true }));
    const selection = { ...f.selection, couponCodes: [code] };
    const baseline = await previewBooking(f.ref, selection, now(), "ja", member);
    const declared = await previewBooking(f.ref, { ...selection, couponDeclared: true }, now(), "ja", member);
    if (!baseline.ok || !declared.ok) throw new Error("coupon preview failed");
    expect(baseline.lines.some((l) => l.kind === "coupon_discount")).toBe(false);
    expect(declared.totalYen).toBe(baseline.totalYen - 1000);
    const unclaimed = await withTransaction((c) => createPriceQuote(c, shopId, f.input,
      { coupons: selectCoupon(code, f.castId, false) }));
    expect((await getPriceQuote(getPool(), unclaimed.id))?.lines).toEqual(baseline.lines);
  });

  it("版本化人数倍率只乘套餐，其他各行一致，读回快照金额与版本", async () => {
    const f = await fixture();
    const [book] = await query<{ id: string }>("SELECT id FROM price_books WHERE shop_id = $1 AND status = 'published'", [shopId]);
    await withTransaction(async (c) => {
      const draftId = await createDraftFrom(c, book.id, new Date(Date.now() - 1000));
      await c.query(
        "INSERT INTO price_book_party_rates (price_book_id, party_size, multiplier_bp) VALUES ($1,2,15000),($1,3,20000)",
        [draftId],
      );
      await publishPriceBook(c, draftId, seed.userIds["komaki.manager"]);
    });
    const [option] = await query<{ id: string }>("SELECT id FROM options WHERE shop_id = $1 ORDER BY sort LIMIT 1", [shopId]);
    const [area] = await query<{ id: string }>("SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 AND name = '春日井市'", [shopId]);
    const quoteInput = { ...f.input, optionIds: [option.id], extensionMinutes: 30, dispatchAreaId: area.id, firstVisit: true };
    const [single, party] = await withTransaction(async (c) => [
      await createPriceQuote(c, shopId, quoteInput),
      await createPriceQuote(c, shopId, { ...quoteInput, partySize: 3 }),
    ]);
    expect(party.lines.map((l) => l.kind)).toEqual(single.lines.map((l) => l.kind));
    expect(party.lines.find((l) => l.kind === "course")?.amountYen).toBe(30_000);
    expect(party.lines.filter((l) => l.kind !== "course")).toEqual(single.lines.filter((l) => l.kind !== "course"));
    expect(await getPriceQuote(getPool(), party.id)).toMatchObject({
      partySize: 3, partyMultiplierBp: 20_000, priceBookVersion: 2, totalYen: single.totalYen + 15_000,
    });
  });

  it("可约天数边界按营业日截断，改小后既有远期单保留", async () => {
    const inside = await fixture("sakura", dateAt(20));
    const outside = await fixture("sakura", dateAt(21));
    await query("UPDATE booking_shop_settings SET advance_booking_days = 21 WHERE shop_id = $1", [shopId]);
    const shop = (await getShopById(shopId))!;
    const getMark = async (f: typeof inside) => (await getShopDayTimetable(shop, f.date, now())).slots
      .find((s) => s.start.getTime() === f.input.startAt.getTime())?.mark;
    expect(await getMark(inside)).not.toBe("none");
    expect(await getMark(outside)).toBe("none");
    const qa = await withTransaction((c) => createPriceQuote(c, shopId, inside.input));
    const qb = await withTransaction((c) => createPriceQuote(c, shopId, outside.input));
    const original = await hold(inside, qa.id);
    await expect(hold(outside, qb.id)).rejects.toMatchObject({ code: "too_far" });
    await query("UPDATE booking_shop_settings SET advance_booking_days = 1 WHERE shop_id = $1", [shopId]);
    expect(await query("SELECT status FROM bookings WHERE id = $1", [original.bookingId])).toEqual([{ status: "hold_awaiting_call" }]);
    await withTransaction(async (c) => {
      await setActor(c, { id: null, role: "guest", source: "web" });
      await terminate(c, original.bookingId, "cancelled_by_customer");
    });
  });

  it("即ヒメ券只接受正在当班且符合即时窗口的格子", async () => {
    const f = await fixture("mio");
    const code = await issue(await campaign({ kind: "immediate" }));
    const options = { at: at(f.date, 12), coupons: selectCoupon(code, f.castId) };
    const current = await withTransaction((c) => createPriceQuote(c, shopId, f.input, options));
    expect(current.lines).toContainEqual(expect.objectContaining({ kind: "coupon_discount", amountYen: -1000 }));
    await expect(withTransaction((c) => createPriceQuote(c, shopId, { ...f.input, startAt: at(f.date, 15) }, options)))
      .rejects.toMatchObject({ code: "COUPON_UNAVAILABLE" });
  });

  it("公开领券并发受每人限领约束", async () => {
    const id = await campaign();
    const claims = await Promise.allSettled([issue(id), issue(id)]);
    expect(claims.filter((c) => c.status === "fulfilled")).toHaveLength(1);
    expect(claims.find((c) => c.status === "rejected")).toMatchObject({ reason: { code: "COUPON_UNAVAILABLE" } });
  });
});
