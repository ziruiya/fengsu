import { describe, expect, it } from "vitest";
import { castJsonLd } from "@/server/guest/seo";
import type { PublicCastProfile } from "@/server/shops";

const profile: PublicCastProfile = {
  castId: "11111111-2222-3333-4444-555555555555",
  stageName: "あおい",
  age: 23,
  heightCm: 158,
  catchCopy: "テスト",
  homeShop: { id: "aaaaaaaa-0000-0000-0000-000000000001", slug: "komaki", name: "テスト小牧店" },
  shifts: [
    {
      shopId: "aaaaaaaa-0000-0000-0000-000000000001",
      shopSlug: "komaki",
      shopName: "テスト小牧店",
      dayCutoffHour: 6,
      businessDate: "2026-12-13",
      from: new Date("2026-12-13T03:00:00Z"),
      to: new Date("2026-12-13T09:00:00Z"),
      isOuen: false,
    },
    {
      shopId: "aaaaaaaa-0000-0000-0000-000000000002",
      shopSlug: "nagoya",
      shopName: "テスト名古屋店",
      dayCutoffHour: 6,
      businessDate: "2026-12-14",
      from: new Date("2026-12-14T09:00:00Z"),
      to: new Date("2026-12-14T15:00:00Z"),
      isOuen: true,
    },
  ],
};

describe("castJsonLd（女孩页 ProfilePage + Person + 出勤 Event）", () => {
  it("无照片时不输出 image；graph = ProfilePage + 每班次一个 Event", () => {
    const ld = castJsonLd(profile, null, "ja") as unknown as {
      "@graph": Record<string, unknown>[];
    };
    expect(ld["@graph"]).toHaveLength(3);
    const page = ld["@graph"][0];
    expect(page["@type"]).toBe("ProfilePage");
    const person = page.mainEntity as Record<string, unknown>;
    expect(person["@type"]).toBe("Person");
    expect(person.name).toBe("あおい");
    expect(person.image).toBeUndefined();
    const worksFor = person.worksFor as Record<string, unknown>;
    expect(worksFor["@type"]).toBe("LocalBusiness");
    expect(String(worksFor["@id"])).toContain("/#shop");
    expect(String(worksFor["@id"])).not.toContain("/shop/");
    expect(String(worksFor.url)).not.toContain("/shop/");
  });

  it("Event 的时间是 ISO、地点只有店名与店铺页 URL，全文不含地址字段（派遣口径）", () => {
    const ld = castJsonLd(profile, "https://example.com/p.webp", "ja");
    const raw = JSON.stringify(ld);
    expect(raw).not.toContain("streetAddress");
    expect(raw).not.toContain("PostalAddress");
    expect(raw).toContain("https://example.com/p.webp");
    const graph = (ld as unknown as { "@graph": Record<string, unknown>[] })["@graph"];
    const events = graph.filter((g) => g["@type"] === "Event");
    expect(events).toHaveLength(2);
    expect(events[0].startDate).toBe("2026-12-13T03:00:00.000Z");
    expect(events[0].endDate).toBe("2026-12-13T09:00:00.000Z");
    const loc = events[1].location as Record<string, unknown>;
    expect(loc.name).toBe("テスト名古屋店");
    expect(String(loc.url)).not.toContain("/shop/");
    expect(String(loc.url).endsWith("/")).toBe(true);
    const performer = events[0].performer as Record<string, unknown>;
    expect(String(performer["@id"])).toContain("#cast");
  });
});
