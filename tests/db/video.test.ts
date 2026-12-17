import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as publicGet } from "@/app/media/p/[token]/[file]/route";
import { GET as privateGet } from "@/app/media/private/[submissionId]/route";
import { POST as upload } from "@/app/cast/profile/video/route";
import { approveSubmission, getPublicCastVideos, listReviewQueue, submitVideo, takeDownSubmission, type CastViewer } from "@/server/content/submissions";
import { closePool, query } from "@/server/db";
import { LocalMediaStorage, setMediaStorage } from "@/server/media/storage";
import type { SessionUser } from "@/server/authz";
import type { SeedResult } from "@/server/seed";
import { loadUserById } from "@/server/users";
import { resetTestDatabase, TEST_DATABASE_URL } from "./setup";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ageConfirmed ? { value: "1" } : undefined }) }));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: async () => currentUser }));

const exec = promisify(execFile);
let currentUser: SessionUser | null = null;
let ageConfirmed = true;

const publicRequest = (token: string, range?: string) => publicGet(
  new Request("http://localhost/media/p/video", { headers: range ? { range } : undefined }),
  { params: Promise.resolve({ token, file: "video" }) },
);
const privateRequest = (submissionId: string) => privateGet(
  new Request("http://localhost/media/private/video", { headers: { range: "bytes=0-7" } }),
  { params: Promise.resolve({ submissionId }) },
);
const uploadRequest = (body: Buffer) => upload(new Request("http://localhost/cast/profile/video", {
  method: "POST", headers: { "x-video-consent": "1" }, body: new Uint8Array(body),
}));

const integration = TEST_DATABASE_URL ? describe : describe.skip;
integration("视频投稿（0021）", () => {
  let root: string;
  let s: SeedResult;
  let owner: CastViewer;
  let manager: SessionUser;
  let outsider: SessionUser;
  let storage: LocalMediaStorage;
  let mp4: Buffer;
  let webm: Buffer;

  beforeAll(async () => {
    s = await resetTestDatabase();
    owner = (await loadUserById(s.userIds["cast.aoi"])) as CastViewer;
    manager = (await loadUserById(s.userIds["komaki.manager"]))!;
    outsider = (await loadUserById(s.userIds["komaki.staff"]))!; // 店员无审查权（店长单店全局）
    root = await mkdtemp(path.join(tmpdir(), "fengsu-video-test-"));
    storage = new LocalMediaStorage(path.join(root, "media"));
    setMediaStorage(storage);
    const makeFixture = async (name: string, args: string[]) => {
      const file = path.join(root, name);
      await exec("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=64x64:r=10:d=2", "-threads", "1", ...args, file]);
      return readFile(file);
    };
    mp4 = await makeFixture("fixture.mp4", ["-c:v", "libx264", "-movflags", "use_metadata_tags",
      "-metadata", "com.apple.quicktime.location.ISO6709=+00.0000+000.0000/", "-metadata", "com.apple.quicktime.model=Fictional-Video-Device"]);
    webm = await makeFixture("fixture.webm", ["-c:v", "libvpx-vp9"]);
  }, 60_000);

  afterEach(() => {
    currentUser = null;
    ageConfirmed = true;
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    await closePool();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("待审核时客人与无审查权者不可达，店长能预览并看到元数据风险", async () => {
    currentUser = owner;
    const response = await uploadRequest(mp4);
    expect(response.status).toBe(201);
    const { submissionId, hadMetadata } = await response.json();
    expect(hadMetadata).toBe(true);
    expect(await getPublicCastVideos(owner.castId)).toEqual([]);
    expect((await publicRequest("A".repeat(22))).status).toBe(404);
    currentUser = null;
    expect((await privateRequest(submissionId)).status).toBe(404);
    currentUser = outsider;
    expect((await privateRequest(submissionId)).status).toBe(404);
    await expect(approveSubmission(outsider, submissionId)).rejects.toMatchObject({ code: "not_found" });
    currentUser = manager;
    const preview = await privateRequest(submissionId);
    expect(preview.status).toBe(206);
    await preview.arrayBuffer();
    const queue = await listReviewQueue(manager, { id: s.shopIds.komaki, corporationId: s.corporationId });
    expect(queue?.find((item) => item.id === submissionId)?.video).toMatchObject({ hadMetadata: true, durationMs: 2000 });
  });

  it("通过后支持完整播放与字节区间，公开字节不含原始 GPS 或设备标签", async () => {
    const { submissionId } = await submitVideo(owner, { bytes: mp4, consent: true });
    await approveSubmission(manager, submissionId);
    const item = (await getPublicCastVideos(owner.castId)).find((video) => video.id === submissionId)!;
    const token = item.src.split("/")[3];
    ageConfirmed = false;
    expect((await publicRequest(token)).status).toBe(404);
    ageConfirmed = true;
    const full = await publicRequest(token);
    expect(full.status).toBe(200);
    expect(full.headers.get("cache-control")).toBe("private, no-store");
    expect(full.headers.get("content-type")).toBe("video/mp4");
    const bytes = Buffer.from(await full.arrayBuffer());
    expect(bytes).not.toEqual(mp4);
    expect(bytes.includes("Fictional-Video-Device")).toBe(false);
    expect(bytes.includes("+00.0000+000.0000/")).toBe(false);
    const partial = await publicRequest(token, "bytes=2-15");
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe(`bytes 2-15/${bytes.length}`);
    expect(Buffer.from(await partial.arrayBuffer())).toEqual(bytes.subarray(2, 16));
    const suffix = await publicRequest(token, "bytes=-4");
    expect(Buffer.from(await suffix.arrayBuffer())).toEqual(bytes.subarray(-4));
    expect((await publicRequest(token, `bytes=${bytes.length}-`)).status).toBe(416);
  });

  it("WebM 下架后公开直链、本人预览和物理文件一并失效", async () => {
    const { submissionId } = await submitVideo(owner, { bytes: webm, consent: true });
    await approveSubmission(manager, submissionId);
    const item = (await getPublicCastVideos(owner.castId)).find((video) => video.id === submissionId)!;
    const token = item.src.split("/")[3];
    const response = await publicRequest(token, "bytes=0-7");
    expect(response.headers.get("content-type")).toBe("video/webm");
    await response.arrayBuffer();
    const [row] = await query<{ storage_key: string }>("SELECT storage_key FROM media_objects WHERE submission_id = $1", [submissionId]);
    expect(await storage.get(row.storage_key)).not.toBeNull();
    await takeDownSubmission(manager, submissionId, "测试下架");
    expect((await publicRequest(token, "bytes=0-7")).status).toBe(404);
    expect((await getPublicCastVideos(owner.castId)).some((video) => video.id === submissionId)).toBe(false);
    currentUser = owner;
    expect((await privateRequest(submissionId)).status).toBe(404);
    expect(await storage.get(row.storage_key)).toBeNull();
  });

  it("拒收超过配置字节数的上传，包括无 Content-Length 的请求", async () => {
    vi.stubEnv("VIDEO_MAX_BYTES", String(mp4.length - 1));
    currentUser = owner;
    const response = await uploadRequest(mp4);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "video_too_large" });
  });

  it("拒收超过配置时长的视频与伪造的容器", async () => {
    vi.stubEnv("VIDEO_MAX_SECONDS", "1");
    await expect(submitVideo(owner, { bytes: webm, consent: true })).rejects.toMatchObject({ code: "video_too_long" });
    await expect(submitVideo(owner, { bytes: Buffer.from("fake"), consent: true })).rejects.toMatchObject({ code: "invalid_video" });
  });
});
