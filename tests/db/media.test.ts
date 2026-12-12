import { mkdtemp, readdir, rm, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SeedResult } from "@/server/seed";
import type { SessionUser } from "@/server/authz";
import { loadUserById } from "@/server/users";
import { closePool } from "@/server/db";
import { LocalMediaStorage, setMediaStorage } from "@/server/media/storage";
import { exifHasGps } from "@/server/media/image";
import {
  approveSubmission,
  ContentError,
  getPrivateMedia,
  getPublicCastPhotos,
  getPublicMedia,
  listMySubmissions,
  listPublishedPhotos,
  listReviewQueue,
  rejectSubmission,
  submitPhoto,
  submitProfileChange,
  sweepMedia,
  takeDownSubmission,
  withdrawSubmission,
  type CastViewer,
} from "@/server/content/submissions";
import {
  exportInterShopReportCsv,
  getInterShopReport,
  interShopReportCsv,
} from "@/server/dispatch/inter-shop-report";
import { addDays } from "@/lib/time/tokyo";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 照片与媒体（docs/media.md）、店间分账报表（docs/cross-shop-dispatch.md）。
 * 测试图全部由 sharp 现场生成（纯色块 + 虚构 EXIF/GPS），不使用任何真实照片。
 */
const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

/** 400×600、EXIF Orientation=6（需顺时针转 90°）、带相机型号与虚构 GPS 的 JPEG */
async function gpsPhoto(color = "#36c"): Promise<Buffer> {
  return sharp({ create: { width: 400, height: 600, channels: 3, background: color } })
    .withMetadata({ orientation: 6 })
    .withExif({
      IFD0: { Make: "TestCam", Model: "Fictional-1" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "35/1 0/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "136/1 0/1 0/1" },
    })
    .jpeg()
    .toBuffer();
}

async function plainPng(w = 800, h = 1000): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: "#c63" } }).png().toBuffer();
}

d("照片与媒体", () => {
  let s: SeedResult;
  let pool: Pool;
  let root: string;
  let aoi: CastViewer;
  let hinata: CastViewer;
  let nana: CastViewer;
  const u: Record<string, SessionUser> = {};
  const komaki = () => ({ id: s.shopIds.komaki, corporationId: s.corporationId });
  const sql = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
    (await pool.query(text, params)).rows as T[];
  const files = async () => {
    const out: string[] = [];
    const walk = async (rel: string) => {
      for (const e of await readdir(path.join(root, rel), { withFileTypes: true }).catch(() => [])) {
        const p = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) await walk(p);
        else out.push(p);
      }
    };
    await walk("");
    return out.sort();
  };
  const expectCode = async (p: Promise<unknown>, code: string) => {
    await expect(p).rejects.toBeInstanceOf(ContentError);
    await expect(p).rejects.toMatchObject({ code });
  };

  beforeAll(async () => {
    s = await resetTestDatabase(new Date());
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 4 });
    root = await mkdtemp(path.join(os.tmpdir(), "fengsu-media-"));
    setMediaStorage(new LocalMediaStorage(root));
    aoi = (await loadUserById(s.userIds["cast.aoi"])) as CastViewer;
    hinata = (await loadUserById(s.userIds["cast.hinata"])) as CastViewer;
    nana = (await loadUserById(s.userIds["cast.nana"])) as CastViewer;
    for (const k of ["komaki.manager", "komaki.staff", "nagoya.manager", "hq", "finance"]) {
      u[k] = (await loadUserById(s.userIds[k]))!;
    }
  });
  afterAll(async () => {
    await pool?.end();
    await closePool();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("上传：转正、去掉全部元数据存为私有母版，记录原图带过 EXIF/GPS；原始字节不落盘", async () => {
    const input = await gpsPhoto();
    expect(exifHasGps((await sharp(input).metadata()).exif!)).toBe(true);
    const r = await submitPhoto(aoi, { bytes: input, caption: "テスト写真", consent: true });
    expect(r).toMatchObject({ hadExif: true, hadGps: true });
    const stored = await files();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatch(/^private\/[0-9a-f-]{36}\.jpg$/);
    const master = await sharp(path.join(root, stored[0])).metadata();
    expect(master.exif).toBeUndefined();
    expect(master.xmp).toBeUndefined();
    expect(master.iptc).toBeUndefined();
    expect(master.orientation).toBeUndefined();
    expect([master.width, master.height]).toEqual([600, 400]); // 已按 Orientation=6 转正
    const [row] = await sql<{ had_exif: boolean; had_gps: boolean; review_shop_id: string; status: string }>(
      `SELECT m.had_exif, m.had_gps, s.review_shop_id, s.status FROM media_objects m JOIN content_submissions s ON s.id = m.submission_id
        WHERE s.id = $1`,
      [r.submissionId],
    );
    expect(row).toMatchObject({ had_exif: true, had_gps: true, review_shop_id: s.shopIds.komaki, status: "pending" });

    const plain = await submitPhoto(aoi, { bytes: await plainPng(), consent: true });
    expect(plain).toMatchObject({ hadExif: false, hadGps: false });
    await withdrawSubmission(aoi, plain.submissionId);
  });

  it("不合格的图片与未同意一律拒收，不留文件", async () => {
    const before = await files();
    await expectCode(submitPhoto(aoi, { bytes: await plainPng(), consent: false }), "consent_required");
    const gif = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#000" } }).gif().toBuffer();
    await expectCode(submitPhoto(aoi, { bytes: gif, consent: true }), "unsupported_format");
    await expectCode(submitPhoto(aoi, { bytes: await plainPng(200, 200), consent: true }), "too_small");
    await expectCode(submitPhoto(aoi, { bytes: Buffer.from("not an image"), consent: true }), "broken_image");
    await expectCode(submitPhoto(aoi, { bytes: Buffer.alloc(13 * 1024 * 1024), consent: true }), "too_large");
    expect(await files()).toEqual(before);
  });

  it("审核前：公开路由拿不到；母版只给本人与所属店店长/本部，受入店店长、店员、其他女孩都当不存在", async () => {
    const { submissionId } = await submitPhoto(aoi, { bytes: await gpsPhoto("#393"), consent: true });
    expect(await getPrivateMedia(aoi, submissionId)).not.toBeNull();
    expect(await getPrivateMedia(u["komaki.manager"], submissionId)).not.toBeNull();
    expect(await getPrivateMedia(u.hq, submissionId)).not.toBeNull();
    expect(await getPrivateMedia(u["nagoya.manager"], submissionId)).toBeNull();
    expect(await getPrivateMedia(u["komaki.staff"], submissionId)).toBeNull();
    expect(await getPrivateMedia(u.finance, submissionId)).toBeNull();
    expect(await getPrivateMedia(hinata, submissionId)).toBeNull();

    const queue = (await listReviewQueue(u["komaki.manager"], komaki()))!;
    const item = queue.find((q) => q.id === submissionId)!;
    expect(item.photo).toMatchObject({ hadExif: true, hadGps: true, width: 600, height: 400 });
    expect(await listReviewQueue(u["nagoya.manager"], komaki())).toBeNull();
    expect(await listReviewQueue(u["komaki.staff"], komaki())).toBeNull();
    await expectCode(approveSubmission(u["nagoya.manager"], submissionId), "not_found");
    await expectCode(approveSubmission(u["komaki.staff"], submissionId), "not_found");
  });

  it("通过：生成 w320/w640/w1280 webp（无元数据）挂在随机 token 下；下架后立刻 404、文件删除", async () => {
    const { submissionId } = await submitPhoto(aoi, { bytes: await gpsPhoto("#933"), caption: "下架テスト", consent: true });
    await approveSubmission(u["komaki.manager"], submissionId);
    await expectCode(approveSubmission(u["komaki.manager"], submissionId), "not_pending");

    const [sub] = await sql<{ public_key: string; reviewed_by: string }>(
      `SELECT public_key, reviewed_by FROM content_submissions WHERE id = $1`,
      [submissionId],
    );
    expect(sub.public_key).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(sub.reviewed_by).toBe(s.userIds["komaki.manager"]);
    for (const [v, w] of [["w320", 320], ["w640", 600], ["w1280", 600]] as const) {
      const m = (await getPublicMedia(sub.public_key, v))!;
      expect(m.mime).toBe("image/webp");
      const meta = await sharp(m.bytes).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(w); // 不放大
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
    }
    expect(await getPublicMedia(sub.public_key, "master")).toBeNull();
    expect(await getPublicMedia("A".repeat(22), "w640")).toBeNull();

    const photos = await getPublicCastPhotos(s.castIds.aoi);
    const p = photos.find((x) => x.id === submissionId)!;
    expect(p.caption).toBe("下架テスト");
    expect(p.src).toBe(`/media/p/${sub.public_key}/w640.webp`);
    expect(p.srcSet.split(", ")).toHaveLength(3);
    expect((await listPublishedPhotos(u["komaki.manager"], komaki()))!.map((x) => x.id)).toContain(submissionId);
    expect((await files()).filter((f) => f.startsWith(`public/${sub.public_key}/`))).toHaveLength(3);

    await expectCode(takeDownSubmission(u["komaki.manager"], submissionId, "  "), "reason_required");
    await expectCode(takeDownSubmission(u["nagoya.manager"], submissionId, "他店"), "not_found");
    await takeDownSubmission(u["komaki.manager"], submissionId, "本人の申し出（テスト）");

    expect(await getPublicMedia(sub.public_key, "w640")).toBeNull();
    expect(await getPrivateMedia(aoi, submissionId)).toBeNull();
    expect((await getPublicCastPhotos(s.castIds.aoi)).map((x) => x.id)).not.toContain(submissionId);
    expect((await files()).filter((f) => f.includes(sub.public_key))).toEqual([]);
    const media = await sql<{ deleted_at: Date | null; storage_key: string }>(
      `SELECT deleted_at, storage_key FROM media_objects WHERE submission_id = $1`,
      [submissionId],
    );
    expect(media).toHaveLength(4);
    expect(media.every((m) => m.deleted_at !== null)).toBe(true);
    expect(await files()).not.toContain(media.find((m) => m.storage_key.startsWith("private/"))!.storage_key);
    const [after] = await sql<{ status: string; public_key: string | null }>(
      `SELECT status, public_key FROM content_submissions WHERE id = $1`,
      [submissionId],
    );
    expect(after).toEqual({ status: "taken_down", public_key: null });
    const audit = await sql<{ action: string }>(`SELECT action FROM audit_logs WHERE target_id = $1 ORDER BY id`, [submissionId]);
    expect(audit.map((a) => a.action)).toEqual(["content.approve", "content.take_down"]);
  });

  it("本人撤回：待审→撤回、公开中→撤回掲載同意（下架）；他人的投稿当作不存在", async () => {
    const a = await submitPhoto(aoi, { bytes: await gpsPhoto("#399"), consent: true });
    await approveSubmission(u.hq, a.submissionId);
    await expectCode(withdrawSubmission(hinata, a.submissionId), "not_found");
    expect(await withdrawSubmission(aoi, a.submissionId)).toEqual({ status: "taken_down" });
    const [row] = await sql<{ taken_down_by: string; taken_down_reason: string }>(
      `SELECT taken_down_by, taken_down_reason FROM content_submissions WHERE id = $1`,
      [a.submissionId],
    );
    expect(row.taken_down_by).toBe(aoi.id);
    expect(row.taken_down_reason).toContain("同意の撤回");
    await expectCode(withdrawSubmission(aoi, a.submissionId), "not_withdrawable");

    const mine = await listMySubmissions(aoi);
    const listed = mine.find((m) => m.id === a.submissionId)!;
    expect(listed).toMatchObject({ kind: "photo", status: "taken_down", previewUrl: null, publicUrl: null });
    expect(mine.some((m) => m.status === "pending" && m.previewUrl?.startsWith("/media/private/"))).toBe(true);
  });

  it("驳回必须写理由；驳回后母版删除", async () => {
    const { submissionId } = await submitPhoto(nana, { bytes: await plainPng(), consent: true });
    const [master] = await sql<{ storage_key: string }>(`SELECT storage_key FROM media_objects WHERE submission_id = $1`, [submissionId]);
    expect(await files()).toContain(master.storage_key);
    await expectCode(rejectSubmission(u["nagoya.manager"], submissionId, ""), "reason_required");
    await expectCode(rejectSubmission(u["komaki.manager"], submissionId, "他店"), "not_found");
    await rejectSubmission(u["nagoya.manager"], submissionId, "背景に住所がわかるものが写っています");
    expect(await files()).not.toContain(master.storage_key);
    const [mine] = (await listMySubmissions(nana)).filter((m) => m.id === submissionId);
    expect(mine).toMatchObject({ status: "rejected", rejectReason: "背景に住所がわかるものが写っています", previewUrl: null });
  });

  it("资料修改：只收白名单字段与合法值；新申请覆盖旧申请；通过才写进公开资料", async () => {
    await expectCode(submitProfileChange(aoi, { age: 17, consent: true }), "invalid_profile");
    await expectCode(submitProfileChange(aoi, { catch_copy: "x", consent: false }), "consent_required");
    await expectCode(submitProfileChange(aoi, { stage_name: "あおい", consent: true }), "no_changes");
    await expectCode(
      submitProfileChange(aoi, { ...({ legal_name: "X" } as object), consent: true } as Parameters<typeof submitProfileChange>[1]),
      "invalid_profile",
    );
    const first = await submitProfileChange(aoi, { catch_copy: "旧い申請", consent: true });
    const second = await submitProfileChange(aoi, { catch_copy: "新しいキャッチ（テスト）", height_cm: 159, consent: true });
    const statuses = await sql<{ id: string; status: string }>(
      `SELECT id, status FROM content_submissions WHERE id = ANY($1::uuid[])`,
      [[first.submissionId, second.submissionId]],
    );
    expect(Object.fromEntries(statuses.map((r) => [r.id, r.status]))).toEqual({
      [first.submissionId]: "withdrawn",
      [second.submissionId]: "pending",
    });
    // 待审中前台不变
    let [cast] = await sql<{ catch_copy: string; height_cm: number }>(`SELECT catch_copy, height_cm FROM casts WHERE id = $1`, [aoi.castId]);
    expect(cast.height_cm).toBe(158);
    const item = (await listReviewQueue(u["komaki.manager"], komaki()))!.find((q) => q.id === second.submissionId)!;
    expect(item.profileDiff).toEqual([
      { field: "height_cm", from: 158, to: 159 },
      { field: "catch_copy", from: cast.catch_copy, to: "新しいキャッチ（テスト）" },
    ]);
    await approveSubmission(u["komaki.manager"], second.submissionId);
    [cast] = await sql(`SELECT catch_copy, height_cm FROM casts WHERE id = $1`, [aoi.castId]);
    expect(cast).toEqual({ catch_copy: "新しいキャッチ（テスト）", height_cm: 159 });

    // 艺名法人内唯一：撞名在通过时报错，申请保持待审
    const clash = await submitProfileChange(aoi, { stage_name: "ひなた", consent: true });
    await expectCode(approveSubmission(u["komaki.manager"], clash.submissionId), "stage_name_taken");
    const [still] = await sql<{ status: string }>(`SELECT status FROM content_submissions WHERE id = $1`, [clash.submissionId]);
    expect(still.status).toBe("pending");
    await rejectSubmission(u["komaki.manager"], clash.submissionId, "源氏名が重複しています");
  });

  it("数据库兜底：媒体行不可删不可改、派生图不能挂在未通过的投稿上", async () => {
    const { submissionId } = await submitPhoto(hinata, { bytes: await plainPng(), consent: true });
    const [m] = await sql<{ id: string }>(`SELECT id FROM media_objects WHERE submission_id = $1`, [submissionId]);
    await expect(sql(`DELETE FROM media_objects WHERE id = $1`, [m.id])).rejects.toMatchObject({ code: "FS110" });
    await expect(sql(`UPDATE media_objects SET storage_key = 'x' WHERE id = $1`, [m.id])).rejects.toMatchObject({ code: "FS110" });
    await expect(
      sql(
        `INSERT INTO media_objects (submission_id, role, variant, storage_key, visibility, mime, bytes, width, height, sha256)
         VALUES ($1, 'derivative', 'w640', 'public/AAAAAAAAAAAAAAAAAAAAAA/w640.webp', 'public', 'image/webp', 1, 1, 1, $2)`,
        [submissionId, "0".repeat(64)],
      ),
    ).rejects.toMatchObject({ code: "FS111" });
    // 0007 的守卫仍然有效：内容不可改
    await expect(sql(`UPDATE content_submissions SET original_key = 'y' WHERE id = $1`, [submissionId])).rejects.toMatchObject({
      code: "FS090",
    });
  });

  it("sweep：删掉没有在用媒体行对应的旧文件，在用文件与宽限期内的新文件保留", async () => {
    const storage = new LocalMediaStorage(root);
    const oldOrphan = "private/00000000-0000-0000-0000-000000000001.jpg";
    const newOrphan = "public/BBBBBBBBBBBBBBBBBBBBBB/w320.webp";
    await storage.put(oldOrphan, Buffer.from("x"));
    await storage.put(newOrphan, Buffer.from("y"));
    const past = new Date(Date.now() - 2 * 3600_000);
    await utimes(path.join(root, oldOrphan), past, past);
    const liveBefore = (await sql<{ storage_key: string }>(`SELECT storage_key FROM media_objects WHERE deleted_at IS NULL`)).map(
      (r) => r.storage_key,
    );
    const r = await sweepMedia();
    expect(r.deleted).toEqual([oldOrphan]);
    const now = await files();
    expect(now).toContain(newOrphan);
    for (const k of liveBefore) expect(now).toContain(k);
    expect((await sweepMedia(0)).deleted).toEqual([newOrphan]);
  });
});

d("店间分账报表", () => {
  let s: SeedResult;
  const u: Record<string, SessionUser> = {};
  let pool: Pool;

  beforeAll(async () => {
    s = await resetTestDatabase(new Date());
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 2 });
    for (const k of ["komaki.manager", "hq", "finance"]) u[k] = (await loadUserById(s.userIds[k]))!;
  });
  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("只给本部/财务看；范围非法返回 null；种子里的応援出勤（小牧→名古屋）出现在矩阵里", async () => {
    const from = addDays(s.startDate, -1);
    const to = addDays(s.startDate, 14);
    expect(await getInterShopReport(u["komaki.manager"], from, to)).toBeNull();
    expect(await getInterShopReport(u.hq, to, from)).toBeNull();
    expect(await getInterShopReport(u.hq, "2026-01-01", "2027-06-01")).toBeNull();
    const r = (await getInterShopReport(u.hq, from, to))!;
    expect(r.shops.map((x) => x.slug)).toEqual(["gifu", "komaki", "nagoya"]);
    const ouen = r.rows.find((x) => x.homeShopId === s.shopIds.komaki && x.workingShopId === s.shopIds.nagoya)!;
    expect(ouen.isOuen).toBe(true);
    expect(ouen.ouenShifts).toBeGreaterThan(0);
    expect(ouen.ouenCasts).toBe(1);
    expect(r.totals.ouenShifts).toBe(r.rows.filter((x) => x.isOuen).reduce((n, x) => n + x.ouenShifts, 0));
  });

  it("CSV 导出单独授权：只给财务，每次写审计；本部能看不能导", async () => {
    const from = s.startDate;
    const to = addDays(s.startDate, 7);
    expect(await exportInterShopReportCsv(u.hq, from, to)).toBeNull();
    const csv = (await exportInterShopReportCsv(u.finance, from, to))!;
    expect(csv.startsWith("﻿期間開始,期間終了,所属店,勤務店")).toBe(true);
    expect(csv).toContain("応援");
    const logs = (await pool.query(`SELECT actor_user_id, action, detail FROM audit_logs WHERE action = 'report.inter_shop.export'`)).rows;
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ actor_user_id: s.userIds.finance, detail: { from, to } });
  });

  it("CSV 转义与公式注入防护", () => {
    const csv = interShopReportCsv({
      from: "2026-12-01",
      to: "2026-12-31",
      shops: [
        { id: "a", name: '=HYPERLINK("x")', slug: "a" },
        { id: "b", name: "店,B", slug: "b" },
      ],
      rows: [{ homeShopId: "a", workingShopId: "b", isOuen: true, bookings: -1, revenueYen: -5000, backYen: 0, ouenShifts: 1, ouenCasts: 1 }],
      totals: { ouenBookings: -1, ouenRevenueYen: -5000, ouenBackYen: 0, ouenShifts: 1 },
    });
    const line = csv.split("\r\n")[1];
    expect(line).toBe(`2026-12-01,2026-12-31,"'=HYPERLINK(""x"")","店,B",応援,-1,-5000,0,1,1`);
  });
});
