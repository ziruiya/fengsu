import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildIndexNowPayload, INDEXNOW_ENDPOINT, INDEXNOW_KEY } from "@/lib/indexnow";
import { notifyIndexNow } from "@/server/indexnow";

const saved = { idx: process.env.SITE_INDEXABLE, base: process.env.APP_BASE_URL };
afterEach(() => {
  if (saved.idx === undefined) delete process.env.SITE_INDEXABLE; else process.env.SITE_INDEXABLE = saved.idx;
  if (saved.base === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = saved.base;
});

describe("IndexNow 请求构造（SEO A20）", () => {
  it("payload：host/key/keyLocation/urlList、去重、异 host 剔除", () => {
    const payload = buildIndexNowPayload(new URL("https://1819nagoya.com"), [
      "/schedule",
      "/schedule",
      "/girl/aaa",
      "https://evil.example/x",
    ]);
    expect(payload).toEqual({
      host: "1819nagoya.com",
      key: INDEXNOW_KEY,
      keyLocation: `https://1819nagoya.com/${INDEXNOW_KEY}.txt`,
      urlList: ["https://1819nagoya.com/schedule", "https://1819nagoya.com/girl/aaa"],
    });
    expect(buildIndexNowPayload(new URL("https://1819nagoya.com"), [])).toBeNull();
  });
  it("key 文件在 public/ 且内容与 key 一致（可达性前提）", () => {
    const file = join(process.cwd(), "public", `${INDEXNOW_KEY}.txt`);
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf8").trim()).toBe(INDEXNOW_KEY);
  });
});

describe("notifyIndexNow（mock）", () => {
  it("公开运用时 POST JSON 到 IndexNow API", async () => {
    process.env.SITE_INDEXABLE = "true";
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const fetchMock = vi.fn(async () => new Response(null, { status: 202 }));
    const result = await notifyIndexNow(["/schedule", "/girls"], fetchMock as unknown as typeof fetch);
    expect(result).toEqual({ status: "sent", httpStatus: 202, urls: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(INDEXNOW_ENDPOINT);
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string);
    expect(body.host).toBe("1819nagoya.com");
    expect(body.key).toBe(INDEXNOW_KEY);
    expect(body.urlList).toEqual(["https://1819nagoya.com/schedule", "https://1819nagoya.com/girls"]);
  });
  it("非公开运用では送らない", async () => {
    delete process.env.SITE_INDEXABLE;
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const fetchMock = vi.fn(async () => new Response(null, { status: 202 }));
    const result = await notifyIndexNow(["/schedule"], fetchMock as unknown as typeof fetch);
    expect(result).toEqual({ status: "skipped", reason: "not_indexable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("调用失败不抛错（主流程不阻塞）", async () => {
    process.env.SITE_INDEXABLE = "true";
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const fetchMock = vi.fn(async () => { throw new Error("network down"); });
    const result = await notifyIndexNow(["/price"], fetchMock as unknown as typeof fetch);
    expect(result.status).toBe("failed");
  });
});
