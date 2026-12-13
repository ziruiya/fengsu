import { describe, expect, it } from "vitest";
import { buildCastVideoEntries } from "@/lib/video-sitemap";
import type { SitemapVideo } from "@/server/content/submissions";

const abs = (p: string) => `https://example.test${p}`;
const KEY = "A".repeat(22);
const row = (over: Partial<SitemapVideo> = {}): SitemapVideo => ({
  castId: "cast-1",
  stageName: "あおい",
  shopName: "小牧店",
  publicKey: KEY,
  durationMs: 2500,
  reviewedAt: new Date("2026-12-01T00:00:00Z"),
  ...over,
});
const photos = new Map([["cast-1", "/media/p/PHOTOKEY/w640.webp"]]);

describe("buildCastVideoEntries：sitemap 视频扩展组装", () => {
  it("有公开主写真时生成条目：content_loc/thumbnail/duration 取整/family_friendly=no", () => {
    const out = buildCastVideoEntries([row()], photos, "ja", abs);
    const entries = out.get("cast-1");
    expect(entries).toHaveLength(1);
    const v = entries![0];
    expect(v.content_loc).toBe(`https://example.test/media/p/${KEY}/video`);
    expect(v.thumbnail_loc).toBe("https://example.test/media/p/PHOTOKEY/w640.webp");
    expect(v.duration).toBe(3);
    expect(v.family_friendly).toBe("no");
    expect(v.title).toContain("あおい");
    expect(v.description).toContain("プロフィール動画");
    expect(v.publication_date).toEqual(new Date("2026-12-01T00:00:00Z"));
  });

  it("没有公开写真的女孩：视频不入图（thumbnail_loc 无合法来源）", () => {
    const out = buildCastVideoEntries([row()], new Map(), "ja", abs);
    expect(out.size).toBe(0);
  });

  it("中文条目用中文描述；无时长/审核时间时省略可选字段；多条视频按女孩聚合", () => {
    const rows = [row({ durationMs: null, reviewedAt: null }), row({ publicKey: "B".repeat(22) })];
    const out = buildCastVideoEntries(rows, photos, "zh", abs);
    const entries = out.get("cast-1")!;
    expect(entries).toHaveLength(2);
    expect(entries[0].description).toContain("个人资料视频");
    expect(entries[0].duration).toBeUndefined();
    expect(entries[0].publication_date).toBeUndefined();
    expect(entries[1].content_loc).toContain("B".repeat(22));
  });
});
