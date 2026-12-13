import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import { parseBookingRef } from "@/lib/guest-booking";
import { closePool, query, withTransaction } from "@/server/db";
import * as kernel from "@/server/booking/kernel";
import {
  cancelBooking, claimMemberBooking, listMemberBookings, previewBooking, submitBooking,
  type DraftRef, type Selection,
} from "@/server/guest/booking";
import {
  authenticateMember, createMemberSession, deleteMemberSession, listFavorites, loadMemberByToken,
  memberPoints, memberRegistrationCorporations, registerMember, setFavorite, type Member,
} from "@/server/members";
import type { SeedResult } from "@/server/seed";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("会员与积分", () => {
  let seed: SeedResult;
  let slot = 8;
  let phoneSequence = 3000;
  const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));

  beforeAll(async () => {
    seed = await resetTestDatabase();
    await query("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
  });
  afterAll(closePool);

  async function member(): Promise<Member> {
    const phone = `090${phoneSequence++}5678`;
    const name = "テスト会員";
    const result = await registerMember({
      phone, name, password: "test-password", corporationId: seed.corporationId, smsCode: "",
    });
    if (typeof result === "string") throw new Error(result);
    return { id: result.id, corporation_id: seed.corporationId, phone, name };
  }

  async function draft(shop = "komaki", cast = "sakura") {
    const date = addDays(seed.startDate, slot++);
    const staff = seed.userIds[`${shop}.manager`];
    const shopId = seed.shopIds[shop];
    const homeStaff = seed.homeShopOf[cast] === shop ? null : seed.userIds[`${seed.homeShopOf[cast]}.manager`];
    await query(
      `INSERT INTO shifts (shop_id, cast_id, period, status, host_approved_by, host_approved_at, home_approved_by, home_approved_at)
       VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, now(), $6, CASE WHEN $6::uuid IS NULL THEN NULL ELSE now() END)`,
      [shopId, seed.castIds[cast], at(date, "12:00"), at(date, "18:00"), staff, homeStaff],
    );
    const [{ id: courseId }] = await query<{ id: string }>("SELECT id FROM courses WHERE shop_id = $1 AND minutes = 60", [shopId]);
    const ref: DraftRef = { shopSlug: shop, cast: seed.castIds[cast], start: at(date, "13:00").toISOString() };
    const [{ id: dispatchAreaId }] = await query<{ id: string }>(
      "SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 ORDER BY sort LIMIT 1", [shopId],
    );
    const selection: Selection = {
      courseId, extensionMinutes: 0, nomination: "main", optionIds: [], dispatchAreaId, venue: { kind: "hotel", name: "架空ホテル", address: "" }, firstVisit: false,
    };
    return { ref, selection, staff, shopId, endsAt: at(date, "14:00") };
  }

  async function book(ctx: Awaited<ReturnType<typeof draft>>, m: Member, points = 0, asGuest = false) {
    const result = await submitBooking(
      ctx.ref, { ...ctx.selection, points }, { phone: m.phone, name: m.name, note: null },
      randomUUID(), new Date(), "ja", asGuest ? null : m,
    );
    if (!result.ok) throw new Error(result.message);
    const credential = { kind: "ref" as const, ...parseBookingRef(result.bookingRef)!, last4: m.phone.slice(-4), clientKey: null };
    const [{ id }] = await query<{ id: string }>("SELECT id FROM bookings WHERE booking_no = $1", [credential.bookingNo]);
    return { ...result, id, credential };
  }

  async function finish(ctx: Awaited<ReturnType<typeof draft>>, bookingId: string) {
    await withTransaction(async (c) => {
      await kernel.setActor(c, { id: ctx.staff, role: "staff", source: "phone" });
      await kernel.claim(c, bookingId, ctx.staff);
      await kernel.confirm(c, bookingId, ctx.staff, true);
      await kernel.dispatch(c, bookingId, ctx.staff);
      await kernel.startService(c, bookingId);
      await kernel.complete(c, bookingId, ctx.endsAt);
      await kernel.complete(c, bookingId, ctx.endsAt);
    });
  }

  async function grant(memberId: string, bookingId: string, expires: "future" | "past") {
    await query(
      `INSERT INTO points (member_id, booking_id, kind, delta, expires_at)
       VALUES ($1, $2, 'earn', 100, clock_timestamp() + make_interval(days => $3))`,
      [memberId, bookingId, expires === "future" ? 30 : -1],
    );
  }

  it("重复触发完了只付与一次，按快照净价和默认 100 円 = 1pt 计算", async () => {
    const m = await member();
    const ctx = await draft();
    const b = await book(ctx, m);
    expect((await listMemberBookings(m.id)).map((row) => row.bookingRef)).toEqual([b.bookingRef]);
    await finish(ctx, b.id);
    const result = await memberPoints(m.id);
    expect(result.balance).toBe(Math.floor(b.totalYen / 100));
    expect(result.entries).toMatchObject([{ kind: "earn", delta: result.balance }]);
    await expect(query("UPDATE points SET delta = 999 WHERE booking_id = $1", [b.id])).rejects.toThrow("append-only");
  });

  it("店员退款冲回发放，重复退款流水只冲回一次", async () => {
    const m = await member();
    const ctx = await draft();
    const b = await book(ctx, m);
    await finish(ctx, b.id);
    const payment = (kind: string, amount: number) => query(
      `INSERT INTO booking_payments (booking_id, shop_id, kind, method, amount_yen, note, recorded_by)
       VALUES ($1, $2, $3, 'cash', $4, 'テスト返金', $5)`,
      [b.id, ctx.shopId, kind, amount, ctx.staff],
    );
    await payment("receive", b.totalYen);
    await payment("refund", 100);
    await payment("refund", 100);
    const result = await memberPoints(m.id);
    expect(result.balance).toBe(0);
    expect(result.entries).toMatchObject([
      { kind: "earn_reversal", delta: -Math.floor(b.totalYen / 100) }, { kind: "earn" },
    ]);
  });

  it("同法人跨店抵扣与预览、快照同源，取消退回一次并保留流水", async () => {
    const m = await member();
    const origin = await book(await draft(), m);
    await grant(m.id, origin.id, "future");
    const ctx = await draft("nagoya", "aoi");
    const normal = await previewBooking(ctx.ref, ctx.selection, new Date(), "ja", m);
    const preview = await previewBooking(ctx.ref, { ...ctx.selection, points: 100 }, new Date(), "ja", m);
    if (!normal.ok || !preview.ok) throw new Error("quote unavailable");
    const b = await book(ctx, m, 100);
    expect(b.totalYen).toBe(normal.totalYen - 100);
    expect(preview.totalYen).toBe(b.totalYen);
    const [{ lines, total_yen }] = await query<{ lines: unknown; total_yen: number }>(
      "SELECT q.lines, q.total_yen FROM price_quotes q JOIN bookings b ON q.id = b.price_quote_id WHERE b.id = $1",
      [b.id],
    );
    expect(total_yen).toBe(b.totalYen);
    expect(lines).toEqual(preview.lines);
    expect(lines).toContainEqual(expect.objectContaining({ kind: "points_discount", amountYen: -100 }));
    expect((await memberPoints(m.id)).balance).toBe(0);
    expect((await cancelBooking(b.credential)).ok).toBe(true);
    expect((await cancelBooking(b.credential)).ok).toBe(false);
    const result = await memberPoints(m.id);
    expect(result.balance).toBe(100);
    expect(result.entries).toMatchObject([
      { kind: "redeem_return", delta: 100 }, { kind: "redeem", delta: -100 }, { kind: "earn", delta: 100 },
    ]);
  });

  it("并发预约不能双花同一批积分，失败的一单不占枠", async () => {
    const m = await member();
    const origin = await book(await draft(), m);
    await grant(m.id, origin.id, "future");
    const attempts = await Promise.all([await draft(), await draft()].map((ctx, index) =>
      submitBooking(ctx.ref, { ...ctx.selection, points: 100 },
        { phone: `090900${index}5678`, name: m.name, note: null }, randomUUID(), new Date(), "ja", m),
    ));
    expect(attempts.filter((r) => r.ok)).toHaveLength(1);
    expect(await listMemberBookings(m.id)).toHaveLength(2);
    const result = await memberPoints(m.id);
    expect(result.balance).toBe(0);
    expect(result.entries).toMatchObject([{ kind: "redeem", delta: -100 }, { kind: "earn", delta: 100 }]);
  });

  it("同手机号未认领订单不出现在会员页，错误和不存在的凭证统一失败", async () => {
    const m = await member();
    const other = await member();
    const b = await book(await draft(), m, 0, true);
    expect(await listMemberBookings(m.id)).toEqual([]);
    expect(await claimMemberBooking(m, { ...b.credential, last4: "0001" })).toBe(false);
    expect(await claimMemberBooking(m, { ...b.credential, bookingNo: b.credential.bookingNo + 1_000_000 })).toBe(false);
    expect(await listMemberBookings(m.id)).toEqual([]);
    expect(await claimMemberBooking(m, b.credential)).toBe(true);
    expect(await claimMemberBooking(other, b.credential)).toBe(false);
    expect((await listMemberBookings(m.id)).map((row) => row.bookingRef)).toEqual([b.bookingRef]);
    expect(await listMemberBookings(other.id)).toEqual([]);
  });

  it("到期积分在写失效流水前即不可抵扣，重复读取只写一次过期", async () => {
    const m = await member();
    const origin = await book(await draft(), m);
    await grant(m.id, origin.id, "past");
    const ctx = await draft();
    const selected = { ...ctx.selection, points: 100 };
    expect((await previewBooking(ctx.ref, selected, new Date(), "ja", m)).ok).toBe(false);
    const rejected = await submitBooking(ctx.ref, selected, { phone: m.phone, name: m.name, note: null },
      randomUUID(), new Date(), "ja", m);
    expect(rejected.ok).toBe(false);
    expect(await listMemberBookings(m.id)).toHaveLength(1);
    expect((await memberPoints(m.id)).balance).toBe(0);
    expect((await memberPoints(m.id)).entries).toMatchObject([{ kind: "expire", delta: -100 }, { kind: "earn", delta: 100 }]);
  });

  it("会员密码与令牌分别存哈希，收藏以跨店女孩身份去重", async () => {
    const m = await member();
    expect(await authenticateMember(m.phone, "wrong-password")).toBeNull();
    expect(await authenticateMember(m.phone, "test-password")).toBe(m.id);
    const { token } = await createMemberSession(m.id);
    expect(await loadMemberByToken(token)).toEqual(m);
    await deleteMemberSession(token);
    expect(await loadMemberByToken(token)).toBeNull();
    await Promise.all([setFavorite(m.id, seed.castIds.aoi, true), setFavorite(m.id, seed.castIds.aoi, true)]);
    expect(await listFavorites(m.id)).toMatchObject([{ id: seed.castIds.aoi }]);
    await setFavorite(m.id, seed.castIds.aoi, false);
    expect(await listFavorites(m.id)).toEqual([]);
  });

  it("打开 SMS 配置且未接验证服务时拒绝注册", async () => {
    expect(await memberRegistrationCorporations()).toContainEqual(expect.objectContaining({
      id: seed.corporationId, smsRequired: false,
    }));
    await query("INSERT INTO corporation_member_settings (corporation_id, sms_verification_required) VALUES ($1, true)", [seed.corporationId]);
    try {
      expect(await memberRegistrationCorporations()).toContainEqual(expect.objectContaining({
        id: seed.corporationId, smsRequired: true,
      }));
      const result = await registerMember({
        phone: "09099995678", name: "テスト会員", password: "test-password", corporationId: seed.corporationId, smsCode: "123456",
      });
      expect(result).toBe("sms");
      expect(await authenticateMember("09099995678", "test-password")).toBeNull();
    } finally {
      await query("DELETE FROM corporation_member_settings WHERE corporation_id = $1", [seed.corporationId]);
    }
  });
});
