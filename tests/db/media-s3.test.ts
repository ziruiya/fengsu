import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SeedResult } from "@/server/seed";
import type { SessionUser } from "@/server/authz";
import { loadUserById } from "@/server/users";
import { closePool } from "@/server/db";
import { LocalMediaStorage, setMediaStorage, type MediaStorage } from "@/server/media/storage";
import { S3MediaStorage, s3StorageFromEnv } from "@/server/media/s3-storage";
import {
  approveSubmission,
  getPrivateMedia,
  getPublicMedia,
  submitPhoto,
  sweepMedia,
  takeDownSubmission,
  type CastViewer,
} from "@/server/content/submissions";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

/**
 * 照片存储的 S3 适配（docs/media.md §5）。不连真实 AWS：S3_TEST_ENDPOINT 指向本地 S3 兼容服务
 * （docker compose up -d s3 → http://localhost:8333，CI 同样起一个）。没设就整组跳过。
 * 同一套「存储契约」对本地目录与 S3 各跑一遍，保证两种实现语义一致。
 */
const S3_ENDPOINT = process.env.S3_TEST_ENDPOINT;
const creds = { accessKeyId: process.env.S3_TEST_ACCESS_KEY ?? "fengsu-test", secretAccessKey: process.env.S3_TEST_SECRET_KEY ?? "fengsu-test-secret" };
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

// Every bucket created by this file is emptied and removed at the end, so repeated local runs do not pile up.
const created: { storage: S3MediaStorage; bucket: string }[] = [];
afterAll(async () => {
  for (const { storage, bucket } of created) {
    const listed = await storage.client.send(new ListObjectsV2Command({ Bucket: bucket }));
    for (const o of listed.Contents ?? []) await storage.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: o.Key! }));
    await storage.client.send(new DeleteBucketCommand({ Bucket: bucket }));
  }
});

async function makeS3(): Promise<S3MediaStorage> {
  const suffix = randomUUID().slice(0, 8);
  const storage = new S3MediaStorage({
    privateBucket: `fengsu-private-${suffix}`,
    publicBucket: `fengsu-public-${suffix}`,
    endpoint: S3_ENDPOINT,
    ...creds,
  });
  for (const b of [`fengsu-private-${suffix}`, `fengsu-public-${suffix}`]) {
    await storage.client.send(new CreateBucketCommand({ Bucket: b }));
    created.push({ storage, bucket: b });
  }
  return storage;
}

const masterKey = () => `private/${randomUUID()}.jpg`;
const publicKey = (v = "w640") => `public/${randomUUID().replace(/-/g, "").slice(0, 22)}/${v}.webp`;

function contract(name: string, make: () => Promise<{ storage: MediaStorage; done: () => Promise<void> }>) {
  describe(`存储契约：${name}`, () => {
    let storage: MediaStorage;
    let done: () => Promise<void>;
    beforeAll(async () => ({ storage, done } = await make()));
    afterAll(async () => done?.());

    it("写入、读取、删除；不存在返回 null；删除幂等", async () => {
      const k = masterKey();
      expect(await storage.get(k)).toBeNull();
      await storage.put(k, Buffer.from("master-bytes"));
      expect((await storage.get(k))!.toString()).toBe("master-bytes");
      await storage.put(k, Buffer.from("replaced"));
      expect((await storage.get(k))!.toString()).toBe("replaced");
      await storage.delete(k);
      expect(await storage.get(k)).toBeNull();
      await storage.delete(k);
    });

    it("视频范围读取只返回指定区间，删除后无法再打开", async () => {
      const key = `private/${randomUUID()}.mp4`;
      await storage.put(key, Buffer.from("0123456789"));
      const body = await storage.open(key, { start: 2, end: 5 });
      expect(body).not.toBeNull();
      expect(await new Response(body).text()).toBe("2345");
      await storage.delete(key);
      expect(await storage.open(key)).toBeNull();
    });

    it("只接受两种键形态（防路径穿越）", async () => {
      for (const bad of ["../etc/passwd", "private/x.jpg", "public/short/w640.webp", "public/AAAAAAAAAAAAAAAAAAAAAA/w999.webp", "other/a"]) {
        await expect(storage.put(bad, Buffer.from("x"))).rejects.toThrow("invalid media key");
      }
    });

    it("list 覆盖 private/ 与 public/，带写入时刻", async () => {
      const a = masterKey();
      const b = publicKey("w320");
      await storage.put(a, Buffer.from("a"));
      await storage.put(b, Buffer.from("b"));
      const listed = await storage.list();
      const keys = listed.map((x) => x.key);
      expect(keys).toEqual(expect.arrayContaining([a, b]));
      for (const x of listed) expect(x.modifiedAt.getTime()).toBeGreaterThan(Date.now() - 10 * 60_000);
      await storage.delete(a);
      await storage.delete(b);
      expect((await storage.list()).map((x) => x.key)).not.toEqual(expect.arrayContaining([a]));
    });
  });
}

contract("本地目录", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "fengsu-contract-"));
  return { storage: new LocalMediaStorage(root), done: () => rm(root, { recursive: true, force: true }) };
});

const s3d = S3_ENDPOINT ? describe : describe.skip;

s3d("S3 兼容服务", () => {
  contract("S3", async () => ({ storage: await makeS3(), done: async () => {} }));

  it("私有母版与公开派生图分桶存放", async () => {
    const s3 = await makeS3();
    const k = masterKey();
    const p = publicKey();
    await s3.put(k, Buffer.from("m"));
    await s3.put(p, Buffer.from("d"));
    const privOnly = new S3MediaStorage({ privateBucket: (s3 as unknown as { privateBucket: string }).privateBucket, endpoint: S3_ENDPOINT, ...creds });
    // 只认私有桶的实例读不到公开桶里的派生图（publicBucket 缺省＝私有桶）
    expect(await privOnly.get(p)).toBeNull();
    expect((await privOnly.get(k))!.toString()).toBe("m");
  });

  it("环境变量：设了 STORAGE_BUCKET 才启用 S3", () => {
    expect(s3StorageFromEnv({})).toBeNull();
    expect(s3StorageFromEnv({ STORAGE_BUCKET: "b", STORAGE_ENDPOINT: S3_ENDPOINT })).toBeInstanceOf(S3MediaStorage);
  });
});

const flow = S3_ENDPOINT && TEST_DATABASE_URL ? describe : describe.skip;

flow("S3 上的照片全流程（投稿→通过→公开→下架→文件删除）", () => {
  let s: SeedResult;
  let pool: Pool;
  let s3: S3MediaStorage;
  let aoi: CastViewer;
  let mgr: SessionUser;

  beforeAll(async () => {
    s = await resetTestDatabase(new Date());
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 2 });
    s3 = await makeS3();
    setMediaStorage(s3);
    aoi = (await loadUserById(s.userIds["cast.aoi"])) as CastViewer;
    mgr = (await loadUserById(s.userIds["komaki.manager"]))!;
  });
  afterAll(async () => {
    await pool?.end();
    await closePool();
  });

  it("母版与派生图都在 S3，下架后读不到、对象被删除；sweep 只清孤儿", async () => {
    const img = await sharp({ create: { width: 640, height: 800, channels: 3, background: "#58a" } })
      .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "35/1 0/1 0/1" } })
      .jpeg()
      .toBuffer();
    const { submissionId, hadGps } = await submitPhoto(aoi, { bytes: img, consent: true });
    expect(hadGps).toBe(true);
    expect(await getPrivateMedia(mgr, submissionId)).not.toBeNull();
    await approveSubmission(mgr, submissionId);
    const [row] = (await pool.query(`SELECT public_key FROM content_submissions WHERE id = $1`, [submissionId])).rows;
    const pub = (await getPublicMedia(row.public_key, "w320"))!;
    expect((await sharp(pub.bytes).metadata()).exif).toBeUndefined();
    const keys = (await s3.list()).map((x) => x.key);
    expect(keys.filter((k) => k.startsWith(`public/${row.public_key}/`))).toHaveLength(3);

    const orphan = masterKey();
    await s3.put(orphan, Buffer.from("orphan"));
    const swept = await sweepMedia(0);
    expect(swept.deleted).toEqual([orphan]);

    await takeDownSubmission(mgr, submissionId, "テスト");
    expect(await getPublicMedia(row.public_key, "w320")).toBeNull();
    expect((await s3.list()).length).toBe(0);
  });
});
