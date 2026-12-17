import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/media/p/[token]/[file]/route";
import { closePool, query } from "@/server/db";
import { getDiary, listDiaries, listLatestDiaries, listSitemapDiaries } from "@/server/content/diaries";
import {
  approveSubmission, getPrivateMedia, listMySubmissions, listReviewQueue, rejectSubmission, submitDiary,
  withdrawSubmission, type CastViewer,
} from "@/server/content/submissions";
import { LocalMediaStorage, setMediaStorage } from "@/server/media/storage";
import { setFavorite } from "@/server/members";
import { getShopWeekBoard } from "@/server/shops";
import { loadUserById } from "@/server/users";
import type { SeedResult } from "@/server/seed";
import type { SessionUser } from "@/server/authz";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

const { getCurrentMember } = vi.hoisted(() => ({ getCurrentMember: vi.fn() }));
vi.mock("@/lib/auth/member-session", () => ({ getCurrentMember }));
vi.mock("next/server", () => ({ connection: async () => {} }));

const d = TEST_DATABASE_URL ? describe : describe.skip;
const input = { title: "テスト日記", body: "架空のテスト本文", consent: true, audience: "public" } as const;

d("日記の投稿・審査・掲載", () => {
  let seed: SeedResult;
  let owner: CastViewer;
  let reviewer: SessionUser;
  let memberId: string;
  let root: string;
  let image: Buffer;

  beforeAll(async () => {
    seed = await resetTestDatabase(new Date());
    root = await mkdtemp(path.join(os.tmpdir(), "fengsu-diary-"));
    setMediaStorage(new LocalMediaStorage(root));
    owner = (await loadUserById(seed.userIds["cast.aoi"])) as CastViewer;
    reviewer = (await loadUserById(seed.userIds["komaki.manager"]))!;
    const [member] = await query<{ id: string }>(
      "INSERT INTO members (corporation_id, phone, name, password_hash) VALUES ($1, '00000000000', 'テスト会員', 'test') RETURNING id",
      [seed.corporationId],
    );
    memberId = member.id;
    image = await sharp({ create: { width: 400, height: 480, channels: 3, background: "#369" } })
      .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "35/1 0/1 0/1" } }).jpeg().toBuffer();
  }, 60_000);

  afterAll(async () => {
    await closePool();
    if (root) await rm(root, { recursive: true, force: true });
  });

  async function imageResponse(url: string, id?: string) {
    getCurrentMember.mockResolvedValue(id ? { id } : null);
    const [, , , token, file] = url.split("/");
    return GET(new Request(`http://localhost${url}`), { params: Promise.resolve({ token, file }) });
  }

  it("審査前は詳細・一覧・sitemapに出ず、審査画面で本文と私有写真を確認できる", async () => {
    const { submissionId: id } = await submitDiary(owner, { ...input, bytes: image });
    expect(await getDiary(owner.castId, id)).toBeNull();
    expect(await listDiaries([owner.castId], undefined, 10)).toHaveLength(0);
    expect(await listSitemapDiaries()).toHaveLength(0);
    const queue = await listReviewQueue(reviewer, { id: seed.shopIds.komaki, corporationId: seed.corporationId });
    expect(queue?.find((entry) => entry.id === id)).toMatchObject({
      kind: "diary", diary: { body: input.body }, photo: { hadGps: true },
    });
    const master = await getPrivateMedia(owner, id);
    expect(master).not.toBeNull();
    expect((await sharp(master!.bytes).metadata()).exif).toBeUndefined();
  });

  it("却下理由は必須で、本人の投稿履歴に表示される", async () => {
    const { submissionId: id } = await submitDiary(owner, input);
    await expect(rejectSubmission(reviewer, id, " ")).rejects.toMatchObject({ code: "reason_required" });
    await rejectSubmission(reviewer, id, "背景を確認してください");
    expect((await listMySubmissions(owner, 10, true)).find((entry) => entry.id === id)).toMatchObject({
      status: "rejected", rejectReason: "背景を確認してください",
    });
    expect(await getDiary(owner.castId, id)).toBeNull();
  });

  it("未ログインと未登録の会員には限定日記・タイトル・派生画像を公開しない", async () => {
    const { submissionId: id } = await submitDiary(owner, { ...input, bytes: image, audience: "favorites" });
    await approveSubmission(reviewer, id);
    const own = (await listMySubmissions(owner, 10, true)).find((entry) => entry.id === id)!;
    for (const viewer of [undefined, memberId]) {
      expect(await getDiary(owner.castId, id, viewer)).toBeNull();
      expect(await listDiaries([owner.castId], viewer, 1)).toHaveLength(0);
      expect((await imageResponse(own.publicUrl!, viewer)).status).toBe(404);
    }
    expect(await listSitemapDiaries()).toHaveLength(0);
  });

  it("マイガール登録後は読めて、登録解除は画像URLにも即時反映される", async () => {
    const { submissionId: id } = await submitDiary(owner, { ...input, bytes: image, audience: "favorites" });
    await approveSubmission(reviewer, id);
    await setFavorite(memberId, owner.castId, true);
    try {
      const diary = await getDiary(owner.castId, id, memberId);
      expect(diary).toMatchObject({ body: input.body });
      expect((await listDiaries([owner.castId], memberId, 1))[0].id).toBe(id);
      const response = await imageResponse(diary!.imageUrl!, memberId);
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      await setFavorite(memberId, owner.castId, false);
      expect(await getDiary(owner.castId, id, memberId)).toBeNull();
      expect((await imageResponse(diary!.imageUrl!, memberId)).status).toBe(404);
    } finally {
      await setFavorite(memberId, owner.castId, false);
    }
  });

  it("本人の掲載取り下げで既知の画像URLと本文が失効する", async () => {
    const { submissionId: id } = await submitDiary(owner, { ...input, bytes: image });
    await approveSubmission(reviewer, id);
    const diary = await getDiary(owner.castId, id);
    expect((await imageResponse(diary!.imageUrl!)).status).toBe(200);
    expect((await listSitemapDiaries()).map((entry) => entry.id)).toContain(id);
    await expect(withdrawSubmission(owner, id)).resolves.toEqual({ status: "taken_down" });
    expect((await imageResponse(diary!.imageUrl!)).status).toBe(404);
    expect(await getPrivateMedia(owner, id)).toBeNull();
    expect(await getDiary(owner.castId, id)).toBeNull();
    expect((await listSitemapDiaries()).map((entry) => entry.id)).not.toContain(id);
  });

  it("所属店の出勤表から日記を出し、個人ページには一度だけ出す", async () => {
    const { submissionId: id } = await submitDiary(owner, input);
    const { submissionId: newerId } = await submitDiary(owner, { ...input, title: "新しいテスト日記" });
    await approveSubmission(reviewer, id);
    await approveSubmission(reviewer, newerId);
    const [home, other] = await Promise.all(["komaki", "nagoya"].map(async (slug) => {
      const [shop] = await query<{ id: string; day_cutoff_hour: number }>(
        "SELECT id, day_cutoff_hour FROM shops WHERE id = $1", [seed.shopIds[slug]],
      );
      return getShopWeekBoard(shop, seed.startDate, 7, { publicOnly: true });
    }));
    expect(home.casts.some((cast) => cast.castId === owner.castId)).toBe(true);
    expect(other.casts.some((cast) => cast.castId === owner.castId)).toBe(false);
    expect(await listDiaries(home.casts.map((cast) => cast.castId), undefined, 5)).toMatchObject([
      { id: newerId, castId: owner.castId }, { id, castId: owner.castId },
    ]);
    expect(await listDiaries([owner.castId], undefined, 1)).toMatchObject([{ id: newerId }]);
    expect(await listDiaries([owner.castId], undefined, 1, 1)).toMatchObject([{ id }]);
    expect(await listDiaries([owner.castId], undefined, 1, 2)).toHaveLength(0);
    expect(await getDiary(seed.castIds.nana, id)).toBeNull();
  });

  it("新着日記は本站の女孩で並び、公開対象と承認状態を守る（単店化 B-3）", async () => {
    const otherOwner = (await loadUserById(seed.userIds["cast.hinata"])) as CastViewer;
    const otherReviewer = (await loadUserById(seed.userIds["komaki.manager"]))!;
    const { submissionId: first } = await submitDiary(owner, input);
    const { submissionId: second } = await submitDiary(otherOwner, input);
    const { submissionId: limited } = await submitDiary(otherOwner, { ...input, audience: "favorites" });
    const { submissionId: pending } = await submitDiary(otherOwner, input);
    await approveSubmission(reviewer, first);
    await approveSubmission(otherReviewer, second);
    await approveSubmission(otherReviewer, limited);
    await query(
      "UPDATE content_submissions SET reviewed_at = now() + ord * interval '1 hour' FROM unnest($1::uuid[]) WITH ORDINALITY AS fixture(id, ord) WHERE content_submissions.id = fixture.id",
      [[first, second, limited]],
    );

    const guestEntries = await listLatestDiaries(undefined, 6);
    expect(guestEntries.slice(0, 2)).toMatchObject([
      { id: second, castId: otherOwner.castId },
      { id: first, castId: owner.castId },
    ]);
    expect(guestEntries.map(({ id }) => id)).not.toContain(limited);
    expect(guestEntries.map(({ id }) => id)).not.toContain(pending);
    expect(await listLatestDiaries(undefined, 1)).toMatchObject([{ id: second }]);
    await setFavorite(memberId, otherOwner.castId, true);
    try {
      expect(await listLatestDiaries(memberId, 1)).toMatchObject([{ id: limited }]);
    } finally {
      await setFavorite(memberId, otherOwner.castId, false);
    }
  });
});
