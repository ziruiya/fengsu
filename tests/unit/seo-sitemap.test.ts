import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildImageSitemapXml, escapeXml, latestOf, PUBLIC_STATIC_PATHS } from "@/lib/seo-sitemap";
import { buildRobotsTxt } from "@/lib/site";

/**
 * 孤立页防卫（SEO A12）：客人端ルートを全列挙し、全ページが
 * 「sitemap 入り（静的/動的）」か「意図的に非公開（noindex/予約/会員）」の
 * どちらかに分類されていることを断言する。新ページを追加して分類を忘れると落ちる。
 */
function guestRoutes(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...guestRoutes(join(dir, entry.name), `${prefix}/${entry.name}`));
    else if (entry.name === "page.tsx") out.push(prefix || "/");
  }
  return out.sort();
}

const DYNAMIC_SITEMAP_ROUTES = [
  "/area/[area]",
  "/area/[area]/[genre]",
  "/station/[station]",
  "/station/[station]/[genre]",
  "/girl/[castId]",
  "/girl/[castId]/diary/[diaryId]",
  "/column/[slug]", // 一宮本地专栏記事（sitemap は lib/column の記事一覧から出力）
];
const PRIVATE_ROUTES = [
  "/available", // 空き時間の絞り込み結果（noindex、canonical は /schedule）
  "/member",
  "/member/login",
  "/member/privacy",
  "/member/register",
  "/member/terms",
  "/reservation",
  "/reserve",
  "/reserve/complete",
  "/phone-guide", // 電話ガイド（noindex、電話専営モードの案内先）
];

describe("孤立页防卫：sitemap と公開ルートの一致（SEO A12）", () => {
  it("客人端の全ページが sitemap 入りか非公開かに分類済み", () => {
    const routes = guestRoutes(join(process.cwd(), "src/app/(public)/[lang]"));
    const classified = new Set<string>([...PUBLIC_STATIC_PATHS, ...DYNAMIC_SITEMAP_ROUTES, ...PRIVATE_ROUTES]);
    expect(routes.filter((r) => !classified.has(r))).toEqual([]);
    expect([...classified].filter((r) => !routes.includes(r))).toEqual([]);
  });
  it("sitemap.ts が静的6ページ＋動的ルート（エリア/駅/女の子/日記）を全て出力する", () => {
    const src = readFileSync(join(process.cwd(), "src/app/sitemap.ts"), "utf8");
    for (const path of PUBLIC_STATIC_PATHS) {
      expect(src, path).toContain(`entry("${path}"`);
    }
    expect(src).toContain("listAreaPaths()");
    expect(src).toContain("listStationPaths()");
    expect(src).toContain("diaryPath(d.castId, d.id)");
    expect(src).toContain("`/girl/${c.id}`");
  });
  it("lastmod は実時刻のみ：sitemap.ts に構築時刻の偽造が無い（A13/A14）", () => {
    const src = readFileSync(join(process.cwd(), "src/app/sitemap.ts"), "utf8");
    expect(src).not.toContain("new Date()");
    expect(src).toContain("scheduleLastModified()");
  });
});

describe("画像 sitemap（SEO A8）", () => {
  it("image:loc / image:title を出し、XML エスケープする", () => {
    const xml = buildImageSitemapXml([
      {
        loc: "https://1819nagoya.com/girl/aaa",
        images: [{ loc: "https://1819nagoya.com/media/p/tok/w1280.webp", title: "あおい & ゆい <写真>" }],
      },
      { loc: "https://1819nagoya.com/empty", images: [] },
    ]);
    expect(xml).toContain("xmlns:image=");
    expect(xml).toContain("<image:loc>https://1819nagoya.com/media/p/tok/w1280.webp</image:loc>");
    expect(xml).toContain("<image:title>あおい &amp; ゆい &lt;写真&gt;</image:title>");
    expect(xml).not.toContain("/empty");
    expect(escapeXml(`a"b'c`)).toBe("a&quot;b&apos;c");
  });
  it("robots.txt が主 sitemap と画像 sitemap の両方を宣言する", () => {
    process.env.SITE_INDEXABLE = "true";
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const txt = buildRobotsTxt("1819nagoya.com");
    expect(txt).toContain("Sitemap: https://1819nagoya.com/sitemap.xml");
    expect(txt).toContain("Sitemap: https://1819nagoya.com/sitemap-images.xml");
    delete process.env.SITE_INDEXABLE;
  });
  it("latestOf は実時刻が無ければ undefined（lastmod 省略）", () => {
    expect(latestOf(null, undefined)).toBeUndefined();
    const a = new Date("2026-12-01T00:00:00Z");
    const b = new Date("2026-12-10T00:00:00Z");
    expect(latestOf(a, null, b)).toEqual(b);
  });
});
