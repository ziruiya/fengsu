import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseBookingRef } from "@/lib/guest-booking";
import { addDays, fromBusinessMinutes } from "@/lib/time/tokyo";
import type { SessionUser } from "@/server/authz";
import * as kernel from "@/server/booking/kernel";
import { closePool, query, withTransaction } from "@/server/db";
import { claimMemberBooking, submitBooking } from "@/server/guest/booking";
import { decideReview, getShopCastRanking, listPublicReviews, reviewStatus, submitReview } from "@/server/guest/reviews";
import { handleWaitlistTask, listWaitlistTasks, lookupWaitlist, registerWaitlist } from "@/server/guest/waitlist";
import { registerMember } from "@/server/members";
import { createPriceQuote } from "@/server/pricing/repo";
import type { SeedResult } from "@/server/seed";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });
const suite = TEST_DATABASE_URL ? describe : describe.skip;

suite("口コミ双审与取消候补", () => {
  let seed: SeedResult;
  let day = 8;
  const phone = "00000001234";
  const waitingPhone = "00000005678";
  const rating = { rating: 5, body: "テスト口コミ", scores: { service: 4 } };

  beforeAll(async () => {
    seed = await resetTestDatabase();
    await query("UPDATE booking_shop_settings SET staffed_from_minute = 0, staffed_to_minute = 1800");
  });
  afterAll(closePool);

  const scope = (slug: string) => ({ id: seed.shopIds[slug], corporationId: seed.corporationId });
  const manager = (slug: string): SessionUser => ({
    id: seed.userIds[`${slug}.manager`], corporationId: seed.corporationId, displayName: "テスト", castId: null,
    roles: [{ role: "manager" }],
  });
  const hq = (): SessionUser => ({
    id: seed.userIds.hq, corporationId: seed.corporationId, displayName: "テスト", castId: null,
    roles: [{ role: "hq" }],
  });

  async function fixture(slug = "komaki", castId = seed.castIds.aoi) {
    const { id: shopId } = scope(slug);
    const date = addDays(seed.startDate, day++);
    const at = (hour: number) => fromBusinessMinutes(date, hour * 60);
    const staff = manager(slug).id;
    await query(
      `INSERT INTO shifts (shop_id, cast_id, period, status, host_approved_by, host_approved_at)
       VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, now())`,
      [shopId, castId, at(12), at(19), staff],
    );
    const [{ id: courseId, minutes }] = await query<{ id: string; minutes: number }>(
      "SELECT id, minutes FROM courses WHERE shop_id = $1 ORDER BY minutes LIMIT 1", [shopId],
    );
    const [{ id: dispatchAreaId }] = await query<{ id: string }>(
      "SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 ORDER BY sort LIMIT 1", [shopId],
    );
    return { slug, shopId, staff, castId, dispatchAreaId, start: at(13), end: new Date(+at(13) + minutes * 60_000), later: at(16), laterEnd: new Date(+at(16) + minutes * 60_000), courseId };
  }

  async function book(ctx: Awaited<ReturnType<typeof fixture>>, bookingPhone = phone) {
    const result = await submitBooking(
      { shopSlug: ctx.slug, cast: ctx.castId, start: ctx.start.toISOString() },
      { courseId: ctx.courseId, extensionMinutes: 0, nomination: "main", optionIds: [], dispatchAreaId: ctx.dispatchAreaId, venue: { kind: "hotel", name: "架空ホテル", address: "" }, firstVisit: false },
      { phone: bookingPhone, name: null, note: null }, randomUUID(),
    );
    if (!result.ok) throw new Error(result.message);
    const cred = { kind: "ref" as const, ...parseBookingRef(result.bookingRef)!, last4: bookingPhone.slice(-4), clientKey: null };
    const [{ id }] = await query<{ id: string }>("SELECT id FROM bookings WHERE booking_no = $1", [cred.bookingNo]);
    return { id, cred };
  }

  async function finish(ctx: Awaited<ReturnType<typeof fixture>>, id: string) {
    await withTransaction(async (c) => {
      await kernel.setActor(c, { id: ctx.staff, role: "staff", source: "phone" });
      await kernel.claim(c, id, ctx.staff);
      await kernel.confirm(c, id, ctx.staff, true);
      await kernel.dispatch(c, id, ctx.staff);
      await kernel.startService(c, id);
      await kernel.complete(c, id, ctx.end);
    });
  }

  async function review(slug = "komaki", body = rating.body, castId = seed.castIds.aoi, stars = rating.rating, bookingPhone?: string) {
    const ctx = await fixture(slug, castId);
    const { id, cred } = await book(ctx, bookingPhone);
    await finish(ctx, id);
    expect(await submitReview(cred, { ...rating, body, rating: stars })).toBe("submitted");
    const [entry] = await query<{ id: string }>("SELECT id FROM booking_reviews WHERE booking_id = $1", [id]);
    return { ...ctx, id: entry.id, bookingId: id, cred };
  }

  it("未完成与凭证不符均拒绝", async () => {
    const ctx = await fixture();
    const { id, cred } = await book(ctx);
    expect(await submitReview(cred, rating)).toBe("ineligible");
    await finish(ctx, id);
    expect(await submitReview({ ...cred, last4: "9999" }, rating)).toBe("ineligible");
  });

  it("一单一评：并发提交只写一条", async () => {
    const ctx = await fixture();
    const { id, cred } = await book(ctx);
    await finish(ctx, id);
    expect((await Promise.all([submitReview(cred, rating), submitReview(cred, rating)])).sort()).toEqual(["ineligible", "submitted"]);
    expect(await query("SELECT id FROM booking_reviews WHERE booking_id = $1", [id])).toHaveLength(1);
  });

  it("会员只能评价本人已认领的单", async () => {
    const ctx = await fixture();
    const { id, cred } = await book(ctx);
    await finish(ctx, id);
    const name = "テスト会員";
    const member = await registerMember({ name, phone, password: "test-password", corporationId: seed.corporationId, smsCode: "" });
    if (typeof member === "string") throw new Error(member);
    const input = { kind: "member" as const, bookingNo: cred.bookingNo, pin: cred.pin, memberId: member.id };
    expect(await submitReview(input, rating)).toBe("ineligible");
    expect(await claimMemberBooking({ id: member.id, corporation_id: seed.corporationId, phone, name }, cred)).toBe(true);
    expect(await submitReview({ ...input, memberId: randomUUID() }, rating)).toBe("ineligible");
    expect(await submitReview(input, rating)).toBe("submitted");
  });

  it("单审不公开，双审后公开并显示维度分", async () => {
    const row = await review();
    expect(await decideReview(manager("gifu"), "shop", row.id, true, "", scope("gifu"))).toBe(false);
    expect(await decideReview(manager("komaki"), "shop", row.id, true, "", scope("komaki"))).toBe(true);
    expect(await reviewStatus(row.bookingId)).toBe("pending");
    expect((await listPublicReviews({ castId: row.castId }, 1)).reviews.map((r) => r.id)).not.toContain(row.id);
    expect(await decideReview(hq(), "hq", row.id, true, "", scope("komaki"))).toBe(true);
    expect(await reviewStatus(row.bookingId)).toBe("approved");
    const found = (await listPublicReviews({ castId: row.castId }, 1)).reviews.find((r) => r.id === row.id);
    expect(found?.dimensions).toEqual([{ label: "接客", rating: 4 }]);
  });

  it("评价按店展示，女孩页只聚合本人", async () => {
    const a = await review("komaki", "店A");
    const b = await review("komaki", "店B", seed.castIds.hinata);
    for (const entry of [a, b]) {
      expect(await decideReview(hq(), "hq", entry.id, true, "", scope(entry.slug))).toBe(true);
      expect(await decideReview(manager(entry.slug), "shop", entry.id, true, "", scope(entry.slug))).toBe(true);
    }
    const shop = (await listPublicReviews({ shopId: a.shopId }, 1)).reviews.map((r) => r.id);
    expect(shop).toContain(a.id);
    expect(shop).toContain(b.id);
    const girl = await listPublicReviews({ castId: a.castId }, 1);
    expect(girl.reviews.map((r) => r.id)).toContain(a.id);
    expect(girl.reviews.map((r) => r.id)).not.toContain(b.id);
    expect(girl.average).toBe(5);
  });

  it("驳回要求理由并留存人、时间及审计，记录不公开", async () => {
    const row = await review();
    expect(await decideReview(hq(), "hq", row.id, false, " ", scope(row.slug))).toBe(false);
    expect(await decideReview(hq(), "hq", row.id, false, "テスト理由", scope(row.slug))).toBe(true);
    expect(await reviewStatus(row.bookingId)).toBe("rejected");
    expect(await decideReview(manager(row.slug), "shop", row.id, true, "", scope(row.slug))).toBe(false);
    expect((await listPublicReviews({ shopId: row.shopId }, 1)).reviews.map((r) => r.id)).not.toContain(row.id);
    expect(await query("SELECT actor_user_id, reason, decided_at FROM booking_review_decisions WHERE review_id = $1", [row.id]))
      .toEqual([{ actor_user_id: hq().id, reason: "テスト理由", decided_at: expect.any(Date) }]);
    expect(await query("SELECT detail FROM audit_logs WHERE action = 'review.reject' AND target_id = $1", [row.id]))
      .toEqual([{ detail: { stage: "hq", reason: "テスト理由" } }]);
  });

  it("只允许对满格登记，重复登记不会重新发放凭证", async () => {
    const ctx = await fixture();
    const register = () => registerWaitlist(ctx.shopId, ctx.castId, ctx.start, waitingPhone);
    expect(await register()).toBeNull();
    await book(ctx);
    const results = await Promise.all([register(), register()]);
    expect(results).toEqual(expect.arrayContaining([expect.any(String), null]));
    const receipt = results.find((result) => result !== null)!;
    expect((await lookupWaitlist(receipt, waitingPhone))?.status).toBe("waiting");
    expect(await lookupWaitlist(receipt, phone)).toBeNull();
  });

  it("取消释放生成单条通知及台账待办，不创建预约", async () => {
    const ctx = await fixture();
    const { id } = await book(ctx);
    const receipt = (await registerWaitlist(ctx.shopId, ctx.castId, ctx.start, waitingPhone))!;
    const [before] = await query("SELECT count(*) FROM bookings");
    await withTransaction(async (c) => {
      await kernel.setActor(c, { id: ctx.staff, role: "staff", source: "phone" });
      await kernel.terminate(c, id, "cancelled_by_store", "テスト取消");
    });
    expect((await lookupWaitlist(receipt, waitingPhone))?.status).toBe("available");
    expect(await query("SELECT waitlist_id FROM booking_waitlist_notifications WHERE waitlist_id = $1", [receipt])).toHaveLength(1);
    expect(await query("SELECT count(*) FROM bookings")).toEqual([before]);
    const actor = manager(ctx.slug);
    expect((await listWaitlistTasks(actor, scope(ctx.slug))).map((task) => task.id)).toContain(receipt);
    expect(await handleWaitlistTask(manager("gifu"), scope("gifu"), receipt, "reveal")).toBeNull();
    expect(await handleWaitlistTask(actor, scope(ctx.slug), receipt, "reveal")).toEqual({ phone: waitingPhone });
    expect(await handleWaitlistTask(actor, scope(ctx.slug), receipt, "contacted")).toEqual({});
    expect((await listWaitlistTasks(actor, scope(ctx.slug))).map((task) => task.id)).not.toContain(receipt);
  });

  it("改期释放原时间并生成通知", async () => {
    const ctx = await fixture();
    const { id } = await book(ctx);
    const receipt = (await registerWaitlist(ctx.shopId, ctx.castId, ctx.start, waitingPhone))!;
    await withTransaction(async (c) => {
      await kernel.setActor(c, { id: ctx.staff, role: "staff", source: "phone" });
      const quote = await createPriceQuote(c, ctx.shopId, {
        startAt: ctx.later, courseId: ctx.courseId, nomination: "main", castId: ctx.castId,
        dispatchAreaId: ctx.dispatchAreaId,
      });
      await kernel.reschedule(c, id, { castId: ctx.castId, startsAt: ctx.later, endsAt: ctx.laterEnd, priceQuoteId: quote.id, customerConsented: true });
    });
    expect((await lookupWaitlist(receipt, waitingPhone))?.status).toBe("available");
  });

  it("候补过期自动失效并退出待办", async () => {
    const ctx = await fixture();
    const { id } = await book(ctx, "00000001235");
    const receipt = (await registerWaitlist(ctx.shopId, ctx.castId, ctx.start, waitingPhone))!;
    await withTransaction(async (c) => {
      await kernel.setActor(c, { id: ctx.staff, role: "staff", source: "phone" });
      await kernel.terminate(c, id, "cancelled_by_store", "テスト取消");
    });
    await query("UPDATE booking_waitlist SET starts_at = clock_timestamp() - interval '1 minute' WHERE id = $1", [receipt]);
    expect((await lookupWaitlist(receipt, waitingPhone))?.status).toBe("expired");
    expect((await listWaitlistTasks(manager(ctx.slug), scope(ctx.slug))).map((task) => task.id)).not.toContain(receipt);
  });

  it("店の人気順は両方が承認した口コミの件数、平均点の順で決まる", async () => {
    const slug = "komaki";
    const { aoi, sakura, mio } = seed.castIds;
    // あおいには前段の用例で承認済み 5 点が 2 件ある（単審不公开・评价按店展示）
    const entries = [
      { castId: sakura, stars: 3, approved: true },
      { castId: sakura, stars: 4, approved: true },
      { castId: mio, stars: 5, approved: true },
      { castId: aoi, stars: 4, approved: true },
      { castId: aoi, stars: 5, approved: false },
    ];
    let phoneSeq = 0;
    for (const { castId, stars, approved } of entries) {
      const row = await review(slug, rating.body, castId, stars, "0907777000" + phoneSeq++);
      expect(await decideReview(manager(slug), "shop", row.id, true, "", scope(slug))).toBe(true);
      if (approved) expect(await decideReview(hq(), "hq", row.id, true, "", scope(slug))).toBe(true);
    }

    const ranking = await getShopCastRanking(seed.shopIds[slug]);
    expect(ranking.slice(0, 2)).toEqual([
      { castId: aoi, stageName: "あおい", count: 3, average: 4.7, photo: null },
      { castId: sakura, stageName: "さくら", count: 2, average: 3.5, photo: null },
    ]);
    // 残りは 1 件・平均 5 点で並ぶ（みおと、前段で承認済みのひなた）；同点の順序は cast_id 順で不定にしない
    expect(ranking.slice(2)).toEqual(expect.arrayContaining([
      { castId: mio, stageName: "みお", count: 1, average: 5, photo: null },
      { castId: seed.castIds.hinata, stageName: "ひなた", count: 1, average: 5, photo: null },
    ]));
    expect(ranking).toHaveLength(4);
    expect(await getShopCastRanking(seed.shopIds[slug], 2)).toEqual(ranking.slice(0, 2));
  });
});
