import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalMediaStorage, setMediaStorage } from "@/server/media/storage";
import { videoResponse } from "@/server/media/video-response";

describe("视频 HTTP 字节区间", () => {
  const media = { storage_key: "private/00000000-0000-0000-0000-000000000001.mp4", mime: "video/mp4", bytes: 10 };
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "fengsu-video-range-"));
    const storage = new LocalMediaStorage(root);
    setMediaStorage(storage);
    await storage.put(media.storage_key, Buffer.from("0123456789"));
  });
  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  const request = (range?: string, method = "GET") => new Request("http://localhost/media/p/test/video", {
    method, headers: range ? { range } : undefined,
  });

  it.each([
    ["bytes=3-5", "345", "bytes 3-5/10"],
    ["bytes=8-", "89", "bytes 8-9/10"],
    ["bytes=-3", "789", "bytes 7-9/10"],
  ])("处理 %s", async (header, body, contentRange) => {
    const response = await videoResponse(request(header), media);
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe(contentRange);
    expect(response.headers.get("content-length")).toBe(String(body.length));
    expect(await response.text()).toBe(body);
  });

  it("无效区间返回 416，不可达记录返回 404 且禁用缓存", async () => {
    const invalid = await videoResponse(request("bytes=10-"), media);
    expect(invalid.status).toBe(416);
    expect(invalid.headers.get("content-range")).toBe("bytes */10");
    const hidden = await videoResponse(request("bytes=0-1"), null);
    expect(hidden.status).toBe(404);
    expect(hidden.headers.get("cache-control")).toBe("private, no-store");
  });

  it("HEAD 返回长度而无需读取响应体", async () => {
    const response = await videoResponse(request(undefined, "HEAD"), media);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("10");
    expect(response.body).toBeNull();
  });
});

describe("视频响应的 X-Robots-Tag（SEO 审计 2026-12-13）", () => {
  const media = { storage_key: "private/00000000-0000-0000-0000-000000000001.mp4", mime: "video/mp4", bytes: 10 };
  const req = () => new Request("http://localhost/media/p/test/video");
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "fengsu-video-robots-"));
    const storage = new LocalMediaStorage(root);
    setMediaStorage(storage);
    await storage.put(media.storage_key, Buffer.from("0123456789"));
  });
  afterAll(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("默认（真人直达）带 noindex；爬虫抓取不带", async () => {
    const normal = await videoResponse(req(), media);
    expect(normal.status).toBe(200);
    expect(normal.headers.get("x-robots-tag")).toBe("noindex");
    await normal.arrayBuffer();

    const crawler = await videoResponse(req(), media, { crawler: true });
    expect(crawler.status).toBe(200);
    expect(crawler.headers.get("x-robots-tag")).toBeNull();
    expect(await crawler.text()).toBe("0123456789");
  });

  it("爬虫抓取不可达记录仍是 404", async () => {
    const hidden = await videoResponse(req(), null, { crawler: true });
    expect(hidden.status).toBe(404);
  });
});
