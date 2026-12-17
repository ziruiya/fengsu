import { describe, expect, it } from "vitest";
import { itemListJsonLd } from "@/lib/site";
import { guestMessages } from "@/i18n/messages/guest";

describe("ItemList JSON-LD（SEO A10）", () => {
  it("位置・名前・絶対 URL を生成し、Review/AggregateRating を含まない", () => {
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const ld = itemListJsonLd(
      "女の子一覧",
      [
        { name: "あおい", path: "/girl/aaa" },
        { name: "ゆい", path: "/girl/bbb" },
      ],
      "ja",
    ) as unknown as { "@type": string; numberOfItems: number; itemListElement: Record<string, unknown>[] };
    expect(ld["@type"]).toBe("ItemList");
    expect(ld.numberOfItems).toBe(2);
    expect(ld.itemListElement.map((e) => e.position)).toEqual([1, 2]);
    expect(ld.itemListElement[0].url).toBe("https://1819nagoya.com/girl/aaa");
    expect(JSON.stringify(ld)).not.toContain("AggregateRating");
    expect(JSON.stringify(ld)).not.toContain("Review");
  });
});

describe("内部リンクのアンカーテキスト（SEO A11）", () => {
  it("関連リンク文案は記述型で、空アンカー単独にならない", () => {
    const r = guestMessages.ja.shop.related;
    const labels = [
      r.girls("店"), r.schedule("店"), r.price("店"), r.coupons("店"), r.info("店"),
      r.girlSchedule("あおい"), r.girlPrice("あおい", "店"),
      guestMessages.ja.shop.couponSeeConditions,
    ];
    for (const label of labels) {
      expect(label).not.toBe("こちら");
      expect(label).not.toBe("詳細");
      expect(label.length).toBeGreaterThan(3);
    }
  });
});
