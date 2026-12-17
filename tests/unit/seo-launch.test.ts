import { afterEach, describe, expect, it } from "vitest";
import { breadcrumbJsonLd, buildRobotsTxt, publicMetadata, resolvePublicTitle, showDevBadge } from "@/lib/site";
import { faqJsonLd, isIchinomiyaLanding } from "@/server/guest/seo";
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
  it("ホストヘッダ無し・空・空白のみは全 Disallow（fail-open にしない、SEO 小修 F1）", () => {
    process.env.SITE_INDEXABLE = "true";
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    expect(buildRobotsTxt(null)).toBe("User-agent: *\nDisallow: /\n");
    expect(buildRobotsTxt(undefined)).toBe("User-agent: *\nDisallow: /\n");
    expect(buildRobotsTxt("")).toBe("User-agent: *\nDisallow: /\n");
    expect(buildRobotsTxt("   ")).toBe("User-agent: *\nDisallow: /\n");
  });
});

describe("BreadcrumbList / FAQPage JSON-LD", () => {
  it("breadcrumbJsonLd は項目順・絶対 URL で生成", () => {
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const ld = breadcrumbJsonLd(
      [
        { name: "トップ", path: "/" },
        { name: "18歳19歳の美人専門店", path: "/" },
      ],
      "ja",
    ) as unknown as { "@type": string; itemListElement: Record<string, unknown>[] };
    expect(ld["@type"]).toBe("BreadcrumbList");
    expect(ld.itemListElement.map((e) => e.position)).toEqual([1, 2]);
    expect(ld.itemListElement[1].item).toBe("https://1819nagoya.com/");
    expect(ld.itemListElement[1].name).toBe("18歳19歳の美人専門店");
  });
  it("faqJsonLd は可視 FAQ と同文で Question/Answer を生成", () => {
    const faqs = guestMessages.ja.area.landing.ichinomiya.faqs("090-3589-1818");
    expect(faqs.length).toBeGreaterThanOrEqual(4);
    const ld = faqJsonLd(faqs) as unknown as { "@type": string; mainEntity: { name: string; acceptedAnswer: { text: string } }[] };
    expect(ld["@type"]).toBe("FAQPage");
    expect(ld.mainEntity.map((e) => e.name)).toEqual(faqs.map((f) => f.q));
    expect(ld.mainEntity.map((e) => e.acceptedAnswer.text)).toEqual(faqs.map((f) => f.a));
    expect(JSON.stringify(ld)).toContain("090-3589-1818");
  });
});

describe("一宮着地ブロックの表示条件", () => {
  it("ichinomiya×delihel のみ true、他地域・他業種・地域トップは false", () => {
    expect(isIchinomiyaLanding("ichinomiya", "delihel")).toBe(true);
    expect(isIchinomiyaLanding("nagoya", "delihel")).toBe(false);
    expect(isIchinomiyaLanding("ichinomiya", null)).toBe(false);
    expect(isIchinomiyaLanding("ichinomiya", "health")).toBe(false);
  });
});

describe("SEO 文案テンプレ（Gemini Q2/Q3＋対账裁决）", () => {
  const ja = guestMessages.ja;
  it("ホーム title/H1 に目標キーワードが入る", () => {
    expect(ja.home.seoTitle("18歳19歳の美人専門店")).toBe("一宮デリヘル・一宮風俗｜18歳19歳の美人専門店【公式】");
    expect(ja.home.coverH1("18歳19歳の美人専門店")).toBe("一宮・名古屋対応のデリヘル｜18歳19歳の美人専門店");
    expect(ja.home.seoDescription("18歳19歳の美人専門店")).toContain("70分10,000円");
  });
  it("店舗页 title/H1 は Gemini 完成稿の形", () => {
    expect(ja.shop.seoTitle("18歳19歳の美人専門店", "一宮市", "デリヘル", "一宮")).toBe(
      "一宮市デリヘル店舗情報｜18歳19歳の美人専門店（一宮・名古屋）",
    );
    expect(ja.shop.seoHeading("一宮市", "デリヘル", "18歳19歳の美人専門店")).toBe("一宮市デリヘル店舗情報｜18歳19歳の美人専門店");
  });
  it("料金页 description のみキャンペーン可、他セクションには入れない／「追加料金なし」は使わない", () => {
    expect(ja.shop.priceSeoDescription("18歳19歳の美人専門店", "一宮市")).toContain("70分10,000円");
    const others = [
      ja.shop.girlsSeoDescription("18歳19歳の美人専門店", "一宮市"),
      ja.shop.scheduleSeoDescription("18歳19歳の美人専門店", "一宮市"),
      ja.shop.seoDescription("一宮市", "デリヘル", "18歳19歳の美人専門店", "10:00〜翌4:00"),
      ja.shop.infoSeoDescription("18歳19歳の美人専門店", "090-3589-1818"),
      ja.area.landing.ichinomiya.aboutBody("一宮市", "デリヘル", "18歳19歳の美人専門店"),
    ];
    for (const t of others) {
      expect(t).not.toContain("70分10,000円");
      expect(t).not.toContain("追加料金なし");
      expect(t).not.toContain("スピーディー");
    }
  });
  it("地域着地 title は現行模板維持、H1 は「なら」型", () => {
    expect(ja.area.landing.title("一宮市", "デリヘル", "18歳19歳の美人専門店")).toBe("一宮市の風俗・デリヘル｜18歳19歳の美人専門店");
    expect(ja.area.landing.seoHeading("一宮市", "デリヘル", "18歳19歳の美人専門店")).toBe(
      "一宮市でデリヘル・風俗をお探しなら「18歳19歳の美人専門店」",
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

describe("禁止フレーズ全テンプレ走査（SEO 小修 F2）", () => {
  // guest.ts の ja テンプレ全体を再帰的に走査する：文字列はそのまま、関数はダミー引数で呼び出して戻り値（文字列/配列/オブジェクト）を再帰収集する。
  const collect = (value: unknown, out: string[]): void => {
    if (typeof value === "string") {
      out.push(value);
      return;
    }
    if (typeof value === "function") {
      const fn = value as (...args: unknown[]) => unknown;
      const dummies: unknown[][] = [
        Array.from({ length: fn.length }, () => "テスト"),
        Array.from({ length: fn.length }, () => 1),
        Array.from({ length: fn.length }, (_, i) => (i === 0 ? "テスト" : 1)),
      ];
      for (const args of dummies) {
        try {
          const before = out.length;
          collect(fn(...args), out);
          if (out.length > before) return;
        } catch {
          // 次のダミー組合せを試す
        }
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const v of value) collect(v, out);
      return;
    }
    if (value && typeof value === "object") {
      for (const v of Object.values(value as Record<string, unknown>)) collect(v, out);
    }
  };
  it("ja テンプレ全体に禁止フレーズが混入していない（「出張派遣」等の正当な語は対象外）", () => {
    const all: string[] = [];
    collect(guestMessages.ja, all);
    // 走査が空振りしていないことの担保：十分な件数が集まり、正当な語「出張派遣」は含まれている
    expect(all.length).toBeGreaterThan(100);
    expect(all.join("\n")).toContain("出張派遣");
    for (const banned of ["追加料金なし", "スピーディー", "出張マッサージ"]) {
      for (const text of all) {
        expect(text).not.toContain(banned);
      }
      expect(all.join("\n")).not.toContain(banned);
    }
  });
});

describe("店舗页 description の営業時間表記（SEO 小修 F3）", () => {
  const ja = guestMessages.ja;
  it("30時間制の閉店時刻は description 内だけ「翌H:MM」になる", () => {
    const desc = ja.shop.seoDescription("一宮市", "デリヘル", "18歳19歳の美人専門店", "10:00〜28:00");
    expect(desc).toContain("営業時間（10:00〜翌4:00）");
    expect(desc).not.toContain("28:00");
  });
  it("既に翌表記・24時未満の閉店はそのまま", () => {
    expect(ja.shop.seoDescription("一宮市", "デリヘル", "18歳19歳の美人専門店", "10:00〜翌4:00")).toContain("営業時間（10:00〜翌4:00）");
    expect(ja.shop.seoDescription("一宮市", "デリヘル", "18歳19歳の美人専門店", "10:00〜23:00")).toContain("営業時間（10:00〜23:00）");
  });
});

describe("title 二重付加の解消（SEO 小修 F4）", () => {
  it("単店：既に店名（SITE_NAME）を含む title は absolute で接尾辞を付けない", () => {
    const shopTitle = "一宮市デリヘル店舗情報｜18歳19歳の美人専門店（一宮・名古屋）";
    expect(resolvePublicTitle(shopTitle, "18歳19歳の美人専門店")).toEqual({ absolute: shopTitle });
    const meta = publicMetadata({ title: shopTitle, description: "d", path: "/", locale: "ja" });
    // 既定 SITE_NAME（開発グループ名）を含まないので通常は文字列のまま＝下の多店ケースと対になる確認
    expect(typeof meta.title).toBe("string");
  });
  it("多店：グループ名を含まない title は文字列のまま（根テンプレのグループ名接尾辞が効く）", () => {
    const shopTitle = "一宮市デリヘル店舗情報｜18歳19歳の美人専門店（一宮・名古屋）";
    expect(resolvePublicTitle(shopTitle, "テストグループ")).toBe(shopTitle);
    expect(resolvePublicTitle("店舗一覧", "テストグループ")).toBe("店舗一覧");
  });
  it("店名を含まない title は単店でも文字列のまま（接尾辞が付く）", () => {
    expect(resolvePublicTitle("料金システム", "18歳19歳の美人専門店")).toBe("料金システム");
  });
});

describe("dev badge visibility (F1)", () => {
  it("hidden when SITE_INDEXABLE=true (public operation)", () => {
    process.env.SITE_INDEXABLE = "true";
    expect(showDevBadge()).toBe(false);
  });
  it("shown when not indexable (dev/demo)", () => {
    delete process.env.SITE_INDEXABLE;
    expect(showDevBadge()).toBe(true);
    process.env.SITE_INDEXABLE = "false";
    expect(showDevBadge()).toBe(true);
  });
});
