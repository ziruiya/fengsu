import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePool, getPool, query, withTransaction } from "@/server/db";
import { fromBusinessMinutes, parseHourLabel, addDays, businessDateOf } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import type { SessionUser } from "@/server/authz";
import { loadUserById } from "@/server/users";
import {
  createDraft,
  deleteDraft,
  getEditorData,
  listCastFees,
  listPriceBooks,
  previewCastTables,
  PriceAdminError,
  publishDraft,
  saveDraft,
  setCastFee,
  withdrawBook,
  type DraftInput,
  type EditorData,
} from "@/server/pricing/admin";
import { getCastPriceTable } from "@/server/pricing/display";
import { createPriceQuote } from "@/server/pricing/repo";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;

/** 编辑数据 → 保存输入（原样往返），测试里在此基础上改几项 */
function toInput(e: EditorData): DraftInput {
  return {
    note: e.note,
    admissionFeeYen: e.admissionFeeYen,
    extraCostNote: e.extraCostNote,
    courses: e.courses.filter((c) => c.amountYen !== null).map((c) => ({ courseId: c.courseId, amountYen: c.amountYen! })),
    nominations: Object.entries(e.nominations)
      .filter(([, v]) => v !== null)
      .map(([code, v]) => ({ code: code as DraftInput["nominations"][number]["code"], amountYen: v! })),
    options: e.options
      .filter((o) => o.amountYen !== null)
      .map((o) => ({ optionId: o.optionId, amountYen: o.amountYen!, includedFromCourseMinutes: o.includedFromCourseMinutes })),
    extensions: e.extensions,
    surcharges: e.surcharges,
    areas: e.areas.filter((a) => a.amountYen !== null).map((a) => ({ areaId: a.areaId, amountYen: a.amountYen! })),
  };
}

const code = (p: Promise<unknown>) => p.then(() => "OK", (e) => (e instanceof PriceAdminError ? e.code : `other:${(e as Error).message}`));

d("管理端价格维护", () => {
  // 用真实时钟：撤回规则由数据库 now() 判定
  const now = new Date();
  let s: SeedResult;
  const users: Record<string, SessionUser> = {};
  const tx = withTransaction;

  beforeAll(async () => {
    s = await resetTestDatabase(now);
    for (const login of ["komaki.manager", "nagoya.manager", "komaki.staff", "hq"]) {
      users[login] = (await loadUserById(s.userIds[login]))!;
    }
  });
  afterAll(closePool);

  it("草稿：以最新发布版复制；每店只能有一份草稿", async () => {
    const shop = s.shopIds.komaki;
    const draft = await tx((c) => createDraft(c, users["komaki.manager"].id, shop, now));
    expect(draft.version).toBe(2);
    const e = await getEditorData(getPool(), shop, draft.id);
    expect(e.status).toBe("draft");
    expect(e.courses.every((c) => c.amountYen !== null)).toBe(true); // 明细已从 v1 拷贝
    expect(await code(tx((c) => createDraft(c, users["hq"].id, shop, now)))).toBe("DRAFT_EXISTS");
  });

  it("店铺隔离：别店的价格簿 id 一律 NOT_FOUND；别店的コース写不进本店草稿（整笔回滚）", async () => {
    const komaki = s.shopIds.komaki;
    const nagoya = s.shopIds.nagoya;
    const [komakiDraft] = (await listPriceBooks(getPool(), komaki, now)).filter((b) => b.status === "draft");
    const nagoyaDraft = await tx((c) => createDraft(c, users["nagoya.manager"].id, nagoya, now));

    expect(await code(getEditorData(getPool(), komaki, nagoyaDraft.id))).toBe("NOT_FOUND");
    const e = await getEditorData(getPool(), nagoya, nagoyaDraft.id);
    expect(await code(tx((c) => saveDraft(c, users["komaki.manager"].id, komaki, nagoyaDraft.id, toInput(e))))).toBe("NOT_FOUND");
    expect(await code(tx((c) => publishDraft(c, users["komaki.manager"].id, komaki, nagoyaDraft.id, now, now)))).toBe("NOT_FOUND");
    expect(await code(tx((c) => deleteDraft(c, users["komaki.manager"].id, komaki, nagoyaDraft.id)))).toBe("NOT_FOUND");

    const ke = await getEditorData(getPool(), komaki, komakiDraft.id);
    const before = JSON.stringify(ke.courses);
    const bad = toInput(ke);
    bad.courses[0].amountYen = 1; // 先改一项，再混入名古屋的コース
    bad.courses.push({ courseId: e.courses[0].courseId, amountYen: 999 });
    const err = await tx((c) => saveDraft(c, users["komaki.manager"].id, komaki, komakiDraft.id, bad)).catch((x) => x);
    expect(err).toBeInstanceOf(PriceAdminError);
    expect(err.details).toContain("invalid.foreign_item");
    expect(JSON.stringify((await getEditorData(getPool(), komaki, komakiDraft.id)).courses)).toBe(before);

    await tx((c) => deleteDraft(c, users["nagoya.manager"].id, nagoya, nagoyaDraft.id));
  });

  it("输入校验：负的コース价、30:00 以后的时间带被拒绝", async () => {
    const shop = s.shopIds.komaki;
    const [draft] = (await listPriceBooks(getPool(), shop, now)).filter((b) => b.status === "draft");
    const input = toInput(await getEditorData(getPool(), shop, draft.id));
    input.courses[0].amountYen = -100;
    input.surcharges.push({ label: "x", dayKind: "all", fromMinute: 1700, toMinute: 1900, amountYen: 100 });
    const err = await tx((c) => saveDraft(c, users["komaki.manager"].id, shop, draft.id, input)).catch((x) => x);
    expect(err.code).toBe("INVALID");
    expect(err.details).toEqual(expect.arrayContaining(["invalid.course_amount", "invalid.surcharge_range"]));
  });

  it("发布：未定价的在售コース不能发布；预约生效；更早的发布被拒；撤回后可发布；生效中版本不可撤回", async () => {
    const shop = s.shopIds.komaki;
    const actor = users["komaki.manager"].id;
    const [draft] = (await listPriceBooks(getPool(), shop, now)).filter((b) => b.status === "draft");
    const e = await getEditorData(getPool(), shop, draft.id);
    const c60 = e.courses[0];

    // 去掉一个在售コース → INCOMPLETE
    const missing = toInput(e);
    missing.courses = missing.courses.slice(1);
    await tx((c) => saveDraft(c, actor, shop, draft.id, missing));
    const inc = await tx((c) => publishDraft(c, actor, shop, draft.id, now, now)).catch((x) => x);
    expect(inc.code).toBe("INCOMPLETE");
    expect(inc.details).toContain(`incomplete.course:${c60.courseId}`);

    // 改价后预约到明天生效
    const raised = toInput(e);
    raised.courses[0].amountYen = c60.amountYen! + 1000;
    await tx((c) => saveDraft(c, actor, shop, draft.id, raised));
    const tomorrow = new Date(now.getTime() + 86400_000);
    const r = await tx((c) => publishDraft(c, actor, shop, draft.id, tomorrow, now));
    expect(r.effectiveFrom.getTime()).toBe(tomorrow.getTime());
    const list = await listPriceBooks(getPool(), shop, now);
    expect(list.find((b) => b.id === draft.id)).toMatchObject({ status: "published", isScheduled: true, isCurrent: false });
    expect(list.find((b) => b.isCurrent)?.version).toBe(1);
    // 已发布 → 不能再保存
    expect(await code(tx((c) => saveDraft(c, actor, shop, draft.id, raised)))).toBe("NOT_DRAFT");

    // 新草稿想「立即」发布 → 早于明天那版 → EFFECTIVE_ORDER
    const d3 = await tx((c) => createDraft(c, actor, shop, now));
    expect(await code(tx((c) => publishDraft(c, actor, shop, d3.id, now, now)))).toBe("EFFECTIVE_ORDER");

    // 撤回明天那版，再立即发布 d3
    await tx((c) => withdrawBook(c, actor, shop, draft.id));
    const p3 = await tx((c) => publishDraft(c, actor, shop, d3.id, new Date(now.getTime() - 3600_000), now));
    expect(p3.effectiveFrom.getTime()).toBe(now.getTime()); // 不允许倒填：过去时刻按「立即」
    const after = await listPriceBooks(getPool(), shop, new Date());
    expect(after.find((b) => b.id === draft.id)?.status).toBe("withdrawn");
    expect(after.find((b) => b.isCurrent)?.id).toBe(d3.id);

    // 生效中的版本不可撤回；撤回过的版本不能再动
    expect(await code(tx((c) => withdrawBook(c, actor, shop, d3.id)))).toBe("CANNOT_WITHDRAW");
    expect(await code(tx((c) => withdrawBook(c, actor, shop, draft.id)))).toBe("CANNOT_WITHDRAW");
    await expect(query("DELETE FROM price_books WHERE id = $1", [draft.id])).rejects.toMatchObject({ code: "P0001" });

    const logs = await query<{ action: string }>(
      "SELECT action FROM audit_logs WHERE shop_id = $1 AND action LIKE 'price_book.%' ORDER BY id",
      [shop],
    );
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(["price_book.draft_create", "price_book.draft_save", "price_book.publish", "price_book.withdraw"]),
    );
  });

  it("预览与客人端同源：草稿预览的女孩料金表 = 发布后客人端女孩页的料金表", async () => {
    const shop = s.shopIds.gifu;
    const actor = users["hq"].id;
    const draft = await tx((c) => createDraft(c, actor, shop, now));
    const input = toInput(await getEditorData(getPool(), shop, draft.id));
    input.courses = input.courses.map((c) => ({ ...c, amountYen: c.amountYen + 500 }));
    input.nominations = input.nominations.map((n) => (n.code === "main" ? { ...n, amountYen: 2500 } : n));
    await tx((c) => saveDraft(c, actor, shop, draft.id, input));

    const castIds = [s.castIds.yui, s.castIds.rin, s.castIds.kaede];
    const preview = await previewCastTables(getPool(), shop, draft.id, castIds, now);
    await tx((c) => publishDraft(c, actor, shop, draft.id, now, now));
    const later = new Date(Date.now() + 1000);
    for (const [i, castId] of castIds.entries()) {
      expect(await getCastPriceTable(shop, castId, later)).toEqual(preview[i]);
    }
    // かえで（特別指名料 2000）本指名の最初のコース
    const first = preview[2].rows[0];
    expect(first.byNomination.main).toBe(13000 + 500 + 2500 + 2000);
  });

  it("特別指名料跟人走：只有所属店店长/总部能改；受入店店长不能；改后在応援先的计价也用新价", async () => {
    const aoi = s.castIds.aoi; // 所属小牧、応援名古屋
    expect(await code(tx((c) => setCastFee(c, users["nagoya.manager"], aoi, 5000, now, now)))).toBe("FORBIDDEN");
    expect(await code(tx((c) => setCastFee(c, users["komaki.staff"], aoi, 5000, now, now)))).toBe("FORBIDDEN");
    await tx((c) => setCastFee(c, users["komaki.manager"], aoi, 4000, now, now));
    // 总部可改任何人；名古屋所属的なな
    await tx((c) => setCastFee(c, users["hq"], s.castIds.nana, 3500, now, now));

    const nagoyaFees = await listCastFees(getPool(), s.shopIds.nagoya, new Date());
    const aoiRow = nagoyaFees.find((r) => r.castId === aoi);
    expect(aoiRow).toMatchObject({ isOuen: true, current: { amountYen: 4000 } });

    const [course] = await query<{ id: string; minutes: number }>(
      "SELECT id, minutes FROM courses WHERE shop_id = $1 ORDER BY sort LIMIT 1",
      [s.shopIds.nagoya],
    );
    const startAt = fromBusinessMinutes(addDays(businessDateOf(now), 2), parseHourLabel("16:00"));
    const q = await tx((c) =>
      createPriceQuote(c, s.shopIds.nagoya, { startAt, courseId: course.id, nomination: "main", castId: aoi }, { at: new Date() }),
    );
    expect(q.lines.find((l) => l.kind === "cast_fee")?.amountYen).toBe(4000);
  });
});
