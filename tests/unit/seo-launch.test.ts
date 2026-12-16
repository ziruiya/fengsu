import { afterEach, describe, expect, it } from "vitest";
import { breadcrumbJsonLd, buildRobotsTxt } from "@/lib/site";
import { faqJsonLd, isKomakiLanding } from "@/server/guest/seo";
import { guestMessages } from "@/i18n/messages/guest";

const saved = { idx: process.env.SITE_INDEXABLE, base: process.env.APP_BASE_URL };
afterEach(() => {
  if (saved.idx === undefined) delete process.env.SITE_INDEXABLE; else process.env.SITE_INDEXABLE = saved.idx;
  if (saved.base === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = saved.base;
});

describe("robots ホスト別出し分け（SEO 着地批 2026-12-16）", () => {
  it("SITE_INDEXABLE≠true は全ホスト全 Disallow", () => {
    delete process.env.SITE_INDEXABLE;
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    expect(buildRobotsTxt("1819nagoya.com")).toBe("User-agent: *\nDisallow: /\n");
    expect(buildRobotsTxt("demo.balouliangzhimao.xyz")).toBe("User-agent: *\nDisallow: /\n");
  });
  it("indexable＋正本ホストは公開ルール（PRIVATE_PATHS＋sitemap）", () => {
    process.env.SITE_INDEXABLE = "true";
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const txt = buildRobotsTxt("1819nagoya.com");
    expect(txt).toContain("Allow: /");
    expect(txt).toContain("Disallow: /admin");
    expect(txt).toContain("Disallow: /reserve");
    expect(txt).toContain("Sitemap: https://1819nagoya.com/sitemap.xml");
    expect(txt).not.toMatch(/^Disallow: \/$/m);
  });
  it("indexable でも別ホスト（demo）は全 Disallow", () => {
    process.env.SITE_INDEXABLE = "true";
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    expect(buildRobotsTxt("demo.balouliangzhimao.xyz")).toBe("User-agent: *\nDisallow: /\n");
    expect(buildRobotsTxt("www.1819nagoya.com")).toBe("User-agent: *\nDisallow: /\n");
  });
  it("ホストヘッダ無しは正本として公開ルール", () => {
    process.env.SITE_INDEXABLE = "true";
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    expect(buildRobotsTxt(null)).toContain("Sitemap:");
  });
});

describe("BreadcrumbList / FAQPage JSON-LD", () => {
  it("breadcrumbJsonLd は項目順・絶対 URL で生成", () => {
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const ld = breadcrumbJsonLd(
      [
        { name: "トップ", path: "/" },
        { name: "18歳19歳の美人専門店", path: "/shop/komaki" },
      ],
      "ja",
    ) as unknown as { "@type": string; itemListElement: Record<string, unknown>[] };
    expect(ld["@type"]).toBe("BreadcrumbList");
    expect(ld.itemListElement.map((e) => e.position)).toEqual([1, 2]);
    expect(ld.itemListElement[1].item).toBe("https://1819nagoya.com/shop/komaki");
    expect(ld.itemListElement[1].name).toBe("18歳19歳の美人専門店");
  });
  it("faqJsonLd は可視 FAQ と同文で Question/Answer を生成", () => {
    const faqs = guestMessages.ja.area.landing.komaki.faqs("090-3589-1818");
    expect(faqs.length).toBeGreaterThanOrEqual(4);
    const ld = faqJsonLd(faqs) as unknown as { "@type": string; mainEntity: { name: string; acceptedAnswer: { text: string } }[] };
    expect(ld["@type"]).toBe("FAQPage");
    expect(ld.mainEntity.map((e) => e.name)).toEqual(faqs.map((f) => f.q));
    expect(ld.mainEntity.map((e) => e.acceptedAnswer.text)).toEqual(faqs.map((f) => f.a));
    expect(JSON.stringify(ld)).toContain("090-3589-1818");
  });
});

describe("小牧着地ブロックの表示条件", () => {
  it("komaki×delihel のみ true、他地域・他業種・地域トップは false", () => {
    expect(isKomakiLanding("komaki", "delihel")).toBe(true);
    expect(isKomakiLanding("nagoya", "delihel")).toBe(false);
    expect(isKomakiLanding("komaki", null)).toBe(false);
    expect(isKomakiLanding("komaki", "health")).toBe(false);
  });
});

describe("SEO 文案テンプレ（Gemini Q2/Q3＋対账裁决）", () => {
  const ja = guestMessages.ja;
  it("ホーム title/H1 に目標キーワードが入る", () => {
    expect(ja.home.seoTitle("18歳19歳の美人専門店")).toBe("小牧デリヘル・小牧風俗｜18歳19歳の美人専門店【公式】");
    expect(ja.home.coverH1("18歳19歳の美人専門店")).toBe("小牧・名古屋対応のデリヘル｜18歳19歳の美人専門店");
    expect(ja.home.seoDescription("18歳19歳の美人専門店")).toContain("70分10,000円");
  });
  it("店舗页 title/H1 は Gemini 完成稿の形", () => {
    expect(ja.shop.seoTitle("18歳19歳の美人専門店", "小牧市", "デリヘル", "小牧")).toBe(
      "小牧市デリヘル店舗情報｜18歳19歳の美人専門店（小牧・名古屋）",
    );
    expect(ja.shop.seoHeading("小牧市", "デリヘル", "18歳19歳の美人専門店")).toBe("小牧市デリヘル店舗情報｜18歳19歳の美人専門店");
  });
  it("料金页 description のみキャンペーン可、他セクションには入れない／「追加料金なし」は使わない", () => {
    expect(ja.shop.priceSeoDescription("18歳19歳の美人専門店", "小牧市")).toContain("70分10,000円");
    const others = [
      ja.shop.girlsSeoDescription("18歳19歳の美人専門店", "小牧市"),
      ja.shop.scheduleSeoDescription("18歳19歳の美人専門店", "小牧市"),
      ja.shop.seoDescription("小牧市", "デリヘル", "18歳19歳の美人専門店", "10:00〜翌4:00"),
      ja.shop.infoSeoDescription("18歳19歳の美人専門店", "090-3589-1818"),
      ja.area.landing.komaki.aboutBody("小牧市", "デリヘル", "18歳19歳の美人専門店"),
    ];
    for (const t of others) {
      expect(t).not.toContain("70分10,000円");
      expect(t).not.toContain("追加料金なし");
      expect(t).not.toContain("スピーディー");
    }
  });
  it("地域着地 title は現行模板維持、H1 は「なら」型", () => {
    expect(ja.area.landing.title("小牧市", "デリヘル", "18歳19歳の美人専門店")).toBe("小牧市の風俗・デリヘル｜18歳19歳の美人専門店");
    expect(ja.area.landing.seoHeading("小牧市", "デリヘル", "18歳19歳の美人専門店")).toBe(
      "小牧市でデリヘル・風俗をお探しなら「18歳19歳の美人専門店」",
    );
  });
  it("女孩页 description：catchCopy 優先、無い場合は定型（店名＋芸名＋年齢＋出勤情報）", () => {
    const withCopy = ja.cast.description("18歳19歳の美人専門店", "あおい", 19, "テストコピー");
    expect(withCopy).toContain("テストコピー");
    const fallback = ja.cast.description("18歳19歳の美人専門店", "あおい", 19, "");
    expect(fallback).toContain("18歳19歳の美人専門店");
    expect(fallback).toContain("あおい（19歳）");
    expect(fallback).toContain("出勤情報");
  });
});
