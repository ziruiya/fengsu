import { describe, expect, it } from "vitest";
import { localizedPath, publicAlternates, splitLocalePath } from "@/i18n/routing";
import { LOCALES } from "@/i18n/config";
import { formatBusinessDateShort } from "@/lib/time/tokyo";
import { castMessages } from "@/i18n/messages/cast";
import { authMessages } from "@/i18n/messages/auth";
import { commonMessages } from "@/i18n/messages/common";
import { priceMessages } from "@/i18n/messages/prices";
import { settlementMessages } from "@/i18n/messages/settlement";
import { adminMessages } from "@/i18n/messages/admin";
import { guestMessages } from "@/i18n/messages/guest";
import { hqMessages } from "@/i18n/messages/hq";
import { masterMessages } from "@/i18n/messages/master";

describe("客人端 URL（日语单语言、无语言前缀）", () => {
  it.each([
    ["/", "/"],
    ["/shop/komaki", "/shop/komaki"],
    // 旧中文前缀已删除：不再被当作语言段解析（路由层自然 404）
    ["/zh", "/zh"],
    ["/zh/shop/komaki", "/zh/shop/komaki"],
    ["/zhx/shop", "/zhx/shop"],
  ])("%s → ja %s", (p, path) => {
    expect(splitLocalePath(p)).toEqual({ locale: "ja", path });
  });

  it("localizedPath 保留 query/hash，不加任何前缀", () => {
    expect(localizedPath("/", "ja")).toBe("/");
    expect(localizedPath("/shop/komaki?d=2026-12-12#top", "ja")).toBe("/shop/komaki?d=2026-12-12#top");
    expect(localizedPath("/shop/komaki", "ja")).toBe("/shop/komaki");
  });

  it("hreflang：canonical 与 x-default 都指日语无前缀 URL，languages 只列日语", () => {
    expect(publicAlternates("/girl/abc", "ja")).toEqual({
      canonical: "/girl/abc",
      languages: { ja: "/girl/abc", "x-default": "/girl/abc" },
    });
  });

  it("LOCALES 只剩日语", () => {
    expect(LOCALES).toEqual(["ja"]);
  });
});

describe("本地化格式", () => {
  it("营业日短格式", () => {
    expect(formatBusinessDateShort("2026-12-12")).toBe("12/12(土)");
    expect(formatBusinessDateShort("2026-12-13")).toBe("12/13(日)");
  });
  it("金额", () => {
    expect(commonMessages.ja.yen(13000)).toBe("13,000円");
  });
});

/** 词典完整性：日语文案无空串（防漏填） */
describe("词典完整性", () => {
  const leaves = (o: unknown, path = ""): [string, unknown][] =>
    o && typeof o === "object"
      ? Object.entries(o).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k))
      : [[path, o]];
  it.each([
    ["cast", castMessages],
    ["auth", authMessages],
    ["common", commonMessages],
    ["prices", priceMessages],
    ["settlement", settlementMessages],
    ["admin", adminMessages],
    ["guest", guestMessages],
    ["hq", hqMessages],
    ["master", masterMessages],
  ] as const)("%s：日语文案无空串", (_, m) => {
    for (const [k, v] of leaves(m.ja)) {
      const text = typeof v === "function" ? String((v as (...a: unknown[]) => string)(1, true, "x", true)) : String(v);
      expect(text, k).not.toBe("");
    }
  });
});
