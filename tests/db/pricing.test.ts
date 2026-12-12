import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { closePool, getPool, query, withTransaction } from "@/server/db";
import { fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SeedResult } from "@/server/seed";
import {
  createDraftFrom,
  addCastSpecialFee,
  createPriceQuote,
  findEffectiveBookId,
  getPriceQuote,
  loadEffectivePriceBook,
  publishPriceBook,
} from "@/server/pricing/repo";
import { toCastPriceTable, toPriceListView } from "@/server/pricing/display";
import { NOMINATION_CODES } from "@/server/pricing/engine";
import { CastPriceTable } from "@/components/PriceTable";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;

const at = (date: string, label: string) => fromBusinessMinutes(date, parseHourLabel(label));
/** 「现在」：2026-12-12 15:00 JST（种子价格簿 v1 自 30 天前生效） */
const NOW = new Date("2026-12-12T06:00:00Z");
/** 2026-12-14 月曜 16:00：三店都没有时间带加价 */
const PLAIN_START = at("2026-12-14", "16:00");

d("版本化计价引擎（价格簿 + 快照）", () => {
  let s: SeedResult;
  const courseIds = async (shop: string) =>
    (await query<{ id: string }>("SELECT id FROM courses WHERE shop_id = $1 ORDER BY sort", [s.shopIds[shop]])).map(
      (r) => r.id,
    );

  beforeAll(async () => {
    s = await resetTestDatabase(NOW);
  });
  afterAll(closePool);

  it("验收⑨：抽 3 名女孩（三店各一）全コース×全指名种类，女孩页展示价 = 下单计价，且同一版本", async () => {
    const samples = ["komaki:sakura", "gifu:kaede", "nagoya:nana"]; // 三人都有特別指名料
    let checked = 0;
    for (const key of samples) {
      const shop = key.split(":")[0];
      const shopId = s.shopIds[shop];
      const castId = s.castIds[key.split(":")[1]];
      const book = (await loadEffectivePriceBook(getPool(), shopId, NOW))!;
      const table = toCastPriceTable(book, castId);

      // 实际渲染女孩页的料金表组件，从 HTML 里读出展示金额
      const html = renderToStaticMarkup(createElement(CastPriceTable, { table }));
      const shown = (courseId: string, code: string) => {
        const row = html.split(`data-course-id="${courseId}"`)[1].split("</tr>")[0];
        const cell = row.split(`data-nomination="${code}">`)[1].split("</td>")[0];
        return Number(cell.replace(/[円,]/g, ""));
      };
      expect(html).toContain(`料金版 v${book.version}`);

      const allCourses = await courseIds(shop);
      expect(table.rows.map((r) => r.courseId)).toEqual(allCourses); // 全コース都在表里
      for (const courseId of allCourses) {
        for (const code of NOMINATION_CODES.filter((c) => c !== "free")) {
          const q = await withTransaction((c) =>
            createPriceQuote(c, shopId, { startAt: PLAIN_START, courseId, nomination: code, castId }, { at: NOW }),
          );
          expect(shown(courseId, code)).toBe(q.totalYen);
          expect(q.priceBookId).toBe(table.priceBookId);
          expect(q.priceBookVersion).toBe(table.version);
          checked++;
        }
      }
    }
    expect(checked).toBe((3 + 3 + 4) * 3);
  });

  it("验收⑨：店铺页コース价（フリー）= フリー下单计价（岐阜含フリー割引）", async () => {
    for (const shop of ["komaki", "gifu", "nagoya"]) {
      const book = (await loadEffectivePriceBook(getPool(), s.shopIds[shop], NOW))!;
      const view = toPriceListView(book);
      for (const c of view.courses) {
        const q = await withTransaction((cl) =>
          createPriceQuote(cl, s.shopIds[shop], { startAt: PLAIN_START, courseId: c.courseId, nomination: "free" }, { at: NOW }),
        );
        expect(c.amountYen).toBe(q.totalYen);
        expect(q.priceBookVersion).toBe(view.version);
      }
    }
    const gifu = toPriceListView((await loadEffectivePriceBook(getPool(), s.shopIds.gifu, NOW))!);
    expect(gifu.courses[0].amountYen).toBe(13000 - 1000);
  });

  it("§15.4 价格跟勤務店走、特別指名料跟人走：あおい在小牧/名古屋按各店价目，特別指名料两店同价", async () => {
    const [komakiCourse] = await courseIds("komaki");
    const [nagoyaCourse] = await courseIds("nagoya");
    const quoteAt = (shop: string, courseId: string, castKey: string) =>
      withTransaction((c) =>
        createPriceQuote(
          c,
          s.shopIds[shop],
          { startAt: PLAIN_START, courseId, nomination: "main", castId: s.castIds[castKey] },
          { at: NOW },
        ),
      );
    // 种子里あおい没有特別指名料：只有各店コース＋本指名料
    expect((await quoteAt("komaki", komakiCourse, "aoi")).totalYen).toBe(15000 + 2000);
    expect((await quoteAt("nagoya", nagoyaCourse, "aoi")).totalYen).toBe(18000 + 3000);

    // 登记人级特別指名料 1,500 円（从 NOW 前 1 小时起）→ 两店都加同一个 1,500 円，快照记下所用版本
    const feeId = await withTransaction((c) =>
      addCastSpecialFee(c, s.castIds.aoi, 1500, new Date(NOW.getTime() - 3600_000), { note: "テスト" }),
    );
    const k = await quoteAt("komaki", komakiCourse, "aoi");
    const n = await quoteAt("nagoya", nagoyaCourse, "aoi");
    expect(k.totalYen).toBe(15000 + 2000 + 1500);
    expect(n.totalYen).toBe(18000 + 3000 + 1500);
    for (const q of [k, n]) {
      expect(q.lines.find((l) => l.kind === "cast_fee")).toMatchObject({ amountYen: 1500, refId: s.castIds.aoi });
      const [row] = await query<{ cast_id: string; cast_special_fee_id: string }>(
        "SELECT cast_id, cast_special_fee_id FROM price_quotes WHERE id = $1",
        [q.id],
      );
      expect(row).toEqual({ cast_id: s.castIds.aoi, cast_special_fee_id: feeId });
    }
    // 人级价只追加不改：改价＝加一行
    await expect(query("UPDATE cast_special_fees SET amount_yen = 1 WHERE id = $1", [feeId])).rejects.toMatchObject({
      code: "P0001",
    });

    // 小牧的价格簿给名古屋的コース定价 → 外键拒绝
    const komakiBook = await findEffectiveBookId(getPool(), s.shopIds.komaki, NOW);
    const draft = await withTransaction((c) => createDraftFrom(c, komakiBook!, NOW));
    await expect(
      query(`INSERT INTO price_book_courses (price_book_id, shop_id, course_id, amount_yen) VALUES ($1,$2,$3,1)`, [
        draft,
        s.shopIds.komaki,
        nagoyaCourse,
      ]),
    ).rejects.toMatchObject({ code: "23503" });
    await query("DELETE FROM price_books WHERE id = $1", [draft]); // 草稿可删

    // 小牧下单用名古屋コース → 引擎拒绝；不存在的女孩 → 快照外键拒绝
    await expect(quoteAt("komaki", nagoyaCourse, "aoi")).rejects.toMatchObject({ code: "COURSE_NOT_PRICED" });
    await expect(
      withTransaction((c) =>
        createPriceQuote(
          c,
          s.shopIds.komaki,
          { startAt: PLAIN_START, courseId: komakiCourse, nomination: "main", castId: "00000000-0000-0000-0000-000000000000" },
          { at: NOW },
        ),
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("时间带与オプション等全部计入快照（名古屋 27:00 深夜 + 120 分アロマ込み + 延長 + 交通費）", async () => {
    const [, , c120] = await courseIds("nagoya");
    const opts = await query<{ id: string; name: string }>("SELECT id, name FROM options WHERE shop_id = $1", [
      s.shopIds.nagoya,
    ]);
    const [area] = await query<{ id: string }>(
      "SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 AND name = '名古屋市中村区'",
      [s.shopIds.nagoya],
    );
    const q = await withTransaction((c) =>
      createPriceQuote(
        c,
        s.shopIds.nagoya,
        {
          startAt: at("2026-12-14", "27:00"),
          courseId: c120,
          nomination: "net",
          castId: s.castIds.saki,
          optionIds: opts.filter((o) => ["アロマ", "コスプレA"].includes(o.name)).map((o) => o.id),
          extensionMinutes: 30,
          dispatchAreaId: area.id,
        },
        { at: NOW },
      ),
    );
    // 32000 + ネット 1000 + 特別 1000 + 深夜 2000 + アロマ 0 + コスプレA 2000 + 延長 10000 + 交通費 1000
    expect(q.totalYen).toBe(49000);
    const stored = await getPriceQuote(getPool(), q.id);
    expect(stored?.totalYen).toBe(49000);
    expect(stored?.lines).toEqual(q.lines);
  });

  it("改价：新版本发布后展示与计价同时切换；旧快照不变；未来生效的版本不提前生效", async () => {
    const shopId = s.shopIds.komaki;
    const [c60] = await courseIds("komaki");
    const old = await withTransaction((c) =>
      createPriceQuote(c, shopId, { startAt: PLAIN_START, courseId: c60, nomination: "free" }, { at: NOW }),
    );
    expect(old.priceBookVersion).toBe(1);

    const v1 = await findEffectiveBookId(getPool(), shopId, NOW);
    // v2：1 小时前生效，60 分涨到 16000
    const v2 = await withTransaction(async (c) => {
      const id = await createDraftFrom(c, v1!, new Date(NOW.getTime() - 3600_000), "値上げテスト");
      await c.query("UPDATE price_book_courses SET amount_yen = 16000 WHERE price_book_id = $1 AND course_id = $2", [
        id,
        c60,
      ]);
      await publishPriceBook(c, id, s.userIds["komaki.manager"]);
      return id;
    });
    // v3：明天才生效
    await withTransaction(async (c) => {
      const id = await createDraftFrom(c, v2, new Date(NOW.getTime() + 86400_000));
      await c.query("UPDATE price_book_courses SET amount_yen = 99999 WHERE price_book_id = $1 AND course_id = $2", [
        id,
        c60,
      ]);
      await publishPriceBook(c, id, s.userIds["komaki.manager"]);
    });

    const view = toPriceListView((await loadEffectivePriceBook(getPool(), shopId, NOW))!);
    const fresh = await withTransaction((c) =>
      createPriceQuote(c, shopId, { startAt: PLAIN_START, courseId: c60, nomination: "free" }, { at: NOW }),
    );
    expect(view.version).toBe(2);
    expect(fresh.priceBookVersion).toBe(2);
    expect(view.courses.find((x) => x.courseId === c60)?.amountYen).toBe(16000);
    expect(fresh.totalYen).toBe(16000);

    const oldAgain = await getPriceQuote(getPool(), old.id);
    expect(oldAgain?.totalYen).toBe(15000);
    expect(oldAgain?.priceBookVersion).toBe(1);

    const [log] = await query<{ cnt: number }>(
      "SELECT count(*)::int AS cnt FROM audit_logs WHERE action = 'price_book.publish' AND shop_id = $1",
      [shopId],
    );
    expect(log.cnt).toBe(2);
  });

  it("发布后冻结：已发布价格簿的明细/版本头不可改不可删；快照不可改不可删", async () => {
    const bookId = (await findEffectiveBookId(getPool(), s.shopIds.gifu, NOW))!;
    await expect(
      query("UPDATE price_book_courses SET amount_yen = 1 WHERE price_book_id = $1", [bookId]),
    ).rejects.toMatchObject({ code: "P0001" });
    await expect(
      query("INSERT INTO price_book_extensions (price_book_id, shop_id, minutes, amount_yen) VALUES ($1,$2,60,1)", [
        bookId,
        s.shopIds.gifu,
      ]),
    ).rejects.toMatchObject({ code: "P0001" });
    await expect(query("DELETE FROM price_book_nominations WHERE price_book_id = $1", [bookId])).rejects.toMatchObject({
      code: "P0001",
    });
    await expect(query("UPDATE price_books SET note = 'x' WHERE id = $1", [bookId])).rejects.toMatchObject({
      code: "P0001",
    });
    await expect(query("DELETE FROM price_books WHERE id = $1", [bookId])).rejects.toMatchObject({ code: "P0001" });

    const [anyQuote] = await query<{ id: string }>("SELECT id FROM price_quotes LIMIT 1");
    await expect(query("UPDATE price_quotes SET total_yen = 0 WHERE id = $1", [anyQuote.id])).rejects.toMatchObject({
      code: "P0001",
    });
    await expect(query("DELETE FROM price_quotes WHERE id = $1", [anyQuote.id])).rejects.toMatchObject({
      code: "P0001",
    });
  });

  it("快照只认已发布版本；事务回滚时不留快照", async () => {
    const bookId = (await findEffectiveBookId(getPool(), s.shopIds.gifu, NOW))!;
    const draft = await withTransaction((c) => createDraftFrom(c, bookId, NOW));
    const [course] = await courseIds("gifu");
    await expect(
      query(
        `INSERT INTO price_quotes (shop_id, price_book_id, price_book_version, engine_version, start_at, course_id,
           course_minutes, nomination_code, lines, total_yen)
         SELECT shop_id, id, version, 'x', now(), $2, 50, 'free', '[]', 0 FROM price_books WHERE id = $1`,
        [draft, course],
      ),
    ).rejects.toMatchObject({ code: "P0001" });

    const before = (await query<{ cnt: number }>("SELECT count(*)::int AS cnt FROM price_quotes"))[0].cnt;
    await expect(
      withTransaction(async (c) => {
        await createPriceQuote(c, s.shopIds.gifu, { startAt: PLAIN_START, courseId: course, nomination: "free" }, { at: NOW });
        throw new Error("booking failed later in the same transaction");
      }),
    ).rejects.toThrow("booking failed");
    const after = (await query<{ cnt: number }>("SELECT count(*)::int AS cnt FROM price_quotes"))[0].cnt;
    expect(after).toBe(before);
  });
});
