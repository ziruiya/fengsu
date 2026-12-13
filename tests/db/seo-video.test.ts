import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as publicGet } from "@/app/media/p/[token]/[file]/route";
import {
  approveSubmission,
  getPublicCastVideos,
  listSitemapVideos,
  submitVideo,
  takeDownSubmission,
  type CastViewer,
} from "@/server/content/submissions";
import { closePool } from "@/server/db";
import { LocalMediaStorage, setMediaStorage } from "@/server/media/storage";
import type { SessionUser } from "@/server/authz";
import type { SeedResult } from "@/server/seed";
import { loadUserById } from "@/server/users";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (ageConfirmed ? { value: "1" } : undefined) }) }));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: async () => currentUser }));

const exec = promisify(execFile);
let currentUser: SessionUser | null = null;
let ageConfirmed = false;

const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const BROWSER = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15";

const publicRequest = (token: string, ua: string, range?: string) =>
  publicGet(
    new Request("http://localhost/media/p/video", {
      headers: { "user-agent": ua, ...(range ? { range } : {}) },
    }),
    { params: Promise.resolve({ token, file: "video" }) },
  );

const integration = TEST_DATABASE_URL ? describe : describe.skip;
integration("SEO 审计：公开视频的爬虫抓取与 sitemap 数据（2026-12-13）", () => {
  let root: string;
  let s: SeedResult;
  let owner: CastViewer;
  let manager: SessionUser;
  let mp4: Buffer;

  beforeAll(async () => {
    s = await resetTestDatabase();
    owner = (await loadUserById(s.userIds["cast.aoi"])) as CastViewer;
    manager = (await loadUserById(s.userIds["komaki.manager"]))!;
    root = await mkdtemp(path.join(tmpdir(), "fengsu-seo-video-test-"));
    setMediaStorage(new LocalMediaStorage(path.join(root, "media")));
    const file = path.join(root, "fixture.mp4");
    await exec("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=64x64:r=10:d=2", "-threads", "1", "-c:v", "libx264", file]);
    mp4 = await readFile(file);
  }, 60_000);

  afterEach(() => {
    currentUser = null;
    ageConfirmed = false;
  });
  afterAll(async () => {
    await closePool();
    if (root) await rm(root, { recursive: true, force: true });
  });

  async function publishVideo(): Promise<string> {
    const { submissionId } = await submitVideo(owner, { bytes: mp4, consent: true });
    await approveSubmission(manager, submissionId);
    const item = (await getPublicCastVideos(owner.castId)).find((v) => v.id === submissionId)!;
    return item.src.split("/")[3];
  }

  it("未确认年龄时：普通 UA 404，Googlebot 可抓全文/区间且响应不带 noindex", async () => {
    const token = await publishVideo();
    ageConfirmed = false;

    const human = await publicRequest(token, BROWSER);
    expect(human.status).toBe(404);

    const bot = await publicRequest(token, GOOGLEBOT);
    expect(bot.status).toBe(200);
    expect(bot.headers.get("content-type")).toBe("video/mp4");
    expect(bot.headers.get("x-robots-tag")).toBeNull();
    const bytes = Buffer.from(await bot.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(0);

    const botRange = await publicRequest(token, GOOGLEBOT, "bytes=0-7");
    expect(botRange.status).toBe(206);
    await botRange.arrayBuffer();

    ageConfirmed = true;
    const confirmed = await publicRequest(token, BROWSER);
    expect(confirmed.status).toBe(200);
    expect(confirmed.headers.get("x-robots-tag")).toBe("noindex");
    await confirmed.arrayBuffer();
  });

  it("listSitemapVideos：审核通过后入列（含时长与艺名/店名），下架后消失", async () => {
    const { submissionId } = await submitVideo(owner, { bytes: mp4, consent: true });
    const keyOf = async () =>
      (await getPublicCastVideos(owner.castId)).find((v) => v.id === submissionId)?.src.split("/")[3];
    expect(await keyOf()).toBeUndefined();
    await approveSubmission(manager, submissionId);
    const key = await keyOf();
    expect(key).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const row = (await listSitemapVideos()).find((v) => v.publicKey === key);
    expect(row).toMatchObject({ castId: owner.castId, stageName: "あおい", durationMs: 2000 });
    expect(row!.shopName).toBeTruthy();
    expect(row!.reviewedAt).toBeInstanceOf(Date);
    await takeDownSubmission(manager, submissionId, "SEO 审计测试下架");
    expect((await listSitemapVideos()).some((v) => v.publicKey === key)).toBe(false);
  });
});
