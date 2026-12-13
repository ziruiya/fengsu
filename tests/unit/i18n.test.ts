import { describe, expect, it } from "vitest";
import { localizedPath, publicAlternates, splitLocalePath } from "@/i18n/routing";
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

describe("客人端语言 URL（日文无前缀、中文 /zh）", () => {
  it.each([
    ["/", "ja", "/"],
    ["/shop/komaki", "ja", "/shop/komaki"],
    ["/zh", "zh", "/"],
    ["/zh/shop/komaki", "zh", "/shop/komaki"],
    ["/zhx/shop", "ja", "/zhx/shop"],
  ])("%s → %s %s", (p, locale, path) => {
    expect(splitLocalePath(p)).toEqual({ locale, path });
  });

  it("localizedPath 保留 query/hash，已带前缀的路径不会重复加", () => {
    expect(localizedPath("/", "zh")).toBe("/zh");
    expect(localizedPath("/shop/komaki?d=2026-12-12#top", "zh")).toBe("/zh/shop/komaki?d=2026-12-12#top");
    expect(localizedPath("/zh/shop/komaki", "ja")).toBe("/shop/komaki");
    expect(localizedPath("/zh/shop/komaki", "zh")).toBe("/zh/shop/komaki");
  });

  it("hreflang：canonical 指本语言，x-default 指日文", () => {
    expect(publicAlternates("/girl/abc", "zh")).toEqual({
      canonical: "/zh/girl/abc",
      languages: { ja: "/girl/abc", "zh-Hans": "/zh/girl/abc", "x-default": "/girl/abc" },
    });
  });
});

describe("本地化格式", () => {
  it("营业日短格式：日文不变，中文周几", () => {
    expect(formatBusinessDateShort("2026-12-12")).toBe("12/12(土)");
    expect(formatBusinessDateShort("2026-12-12", "zh")).toBe("12/12(周六)");
    expect(formatBusinessDateShort("2026-12-13", "zh")).toBe("12/13(周日)");
  });
  it("金额", () => {
    expect(commonMessages.ja.yen(13000)).toBe("13,000円");
    expect(commonMessages.zh.yen(13000)).toBe("13,000日元");
  });
});

/** 类型已保证两种语言同构；这里再防「中文漏翻成空串」或照抄日文假名 */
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
  ] as const)("%s：中文无空串、无日文假名", (_, m) => {
    const ja = leaves(m.ja).map(([k]) => k);
    const zh = leaves(m.zh);
    expect(zh.map(([k]) => k).sort()).toEqual([...ja].sort());
    for (const [k, v] of zh) {
      const text = typeof v === "function" ? String((v as (...a: unknown[]) => string)(1, true, "x", true)) : String(v);
      expect(text, k).not.toBe("");
      expect(text.replaceAll("・", ""), k).not.toMatch(/[぀-ゟ゠-ヿ]/);
    }
  });
});
