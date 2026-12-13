import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  approveSubmission,
  getCastPrimaryPhotos,
  getPublicCastPhotos,
  submitPhoto,
  type CastViewer,
} from "@/server/content/submissions";
import { closePool, query } from "@/server/db";
import { getShopCastCards, shopBySlug } from "@/server/guest/pages";
import { LocalMediaStorage, setMediaStorage } from "@/server/media/storage";
import type { SeedResult } from "@/server/seed";
import { loadUserById } from "@/server/users";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const d = TEST_DATABASE_URL ? describe : describe.skip;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

d("客人端卡片照片与新人徽章", () => {
  const now = new Date("2026-12-13T03:00:00Z");
  let s: SeedResult;
  let root: string;
  let primaryId: string;

  beforeAll(async () => {
    s = await resetTestDatabase(now);
    root = await mkdtemp(path.join(os.tmpdir(), "fengsu-guest-visual-"));
    setMediaStorage(new LocalMediaStorage(root));
    const manager = (await loadUserById(s.userIds["komaki.manager"]))!;
    const aoi = (await loadUserById(s.userIds["cast.aoi"])) as CastViewer;
    const hinata = (await loadUserById(s.userIds["cast.hinata"])) as CastViewer;
    const bytes = await sharp({ create: { width: 640, height: 800, channels: 3, background: "#c63" } }).png().toBuffer();

    const first = await submitPhoto(aoi, { bytes, caption: "先に承認した写真", consent: true });
    await approveSubmission(manager, first.submissionId);
    const primary = await submitPhoto(aoi, { bytes, caption: "先頭の写真", consent: true });
    await approveSubmission(manager, primary.submissionId);
    primaryId = primary.submissionId;
    await query("UPDATE content_submissions SET sort = -1 WHERE id = $1", [primaryId]);

    await submitPhoto(hinata, { bytes, consent: true });
    await query("UPDATE casts SET created_at = $2 WHERE id = $1", [s.castIds.aoi, new Date("2026-11-13T03:00:00Z")]);
    await query("UPDATE casts SET created_at = $2 WHERE id = $1", [s.castIds.hinata, new Date("2026-11-13T02:59:59Z")]);
  });

  afterAll(async () => {
    await closePool();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("批量首图优先按 sort 排序，只包含公开照片，空输入返回空 Map", async () => {
    const { aoi, hinata, mio } = s.castIds;
    const photos = await getCastPrimaryPhotos([aoi, hinata, mio]);
    const [first] = await getPublicCastPhotos(aoi);

    expect([...photos.keys()]).toEqual([aoi]);
    expect(photos.get(aoi)).toEqual(first);
    expect(first).toMatchObject({ id: primaryId, caption: "先頭の写真", width: 640, height: 800 });
    expect(await getCastPrimaryPhotos([])).toEqual(new Map());
  });

  it("店铺卡片带首图和 30 天新人标记，没有公开照片时返回 null", async () => {
    const shop = await shopBySlug("komaki");
    expect(shop).not.toBeNull();
    const { cards } = await getShopCastCards(shop!, now);

    expect(cards.find((card) => card.castId === s.castIds.aoi)).toMatchObject({ photo: { id: primaryId }, isNew: true });
    expect(cards.find((card) => card.castId === s.castIds.hinata)).toMatchObject({ photo: null, isNew: false });
  });
});
