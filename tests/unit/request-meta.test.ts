import { describe, expect, it } from "vitest";
import { clientIpFrom, isSearchCrawler, safeInternalPath } from "@/lib/request-meta";

const h = (m: Record<string, string>) => ({ get: (k: string) => m[k.toLowerCase()] ?? null });

describe("clientIpFrom：只信可信代理追加的那一段", () => {
  it("取 X-Forwarded-For 最后一段，客户端伪造的前几段不算", () => {
    expect(clientIpFrom(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }), 1)).toBe("203.0.113.9");
    expect(clientIpFrom(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9, 10.0.0.2" }), 2)).toBe("203.0.113.9");
  });
  it("没有 XFF 用 X-Real-IP；都没有返回 null", () => {
    expect(clientIpFrom(h({ "x-real-ip": "198.51.100.7" }), 1)).toBe("198.51.100.7");
    expect(clientIpFrom(h({}), 1)).toBeNull();
  });
});

describe("safeInternalPath：防开放重定向", () => {
  it.each(["/admin", "/cast/schedule?week=2026-12-14", "/zh/shop/komaki"])("放行站内路径 %s", (p) => {
    expect(safeInternalPath(p)).toBe(p);
  });
  it.each(["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "https://evil.example", "evil", "", null, 42])(
    "拒绝 %s",
    (p) => {
      expect(safeInternalPath(p)).toBeNull();
    },
  );
});

describe("isSearchCrawler：公开视频爬虫抓取豁免的 UA 识别", () => {
  it.each([
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/41.0.2272.96 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; Googlebot-Video/1.0)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "DuckDuckBot/1.1; (+http://duckduckgo.com/duckduckbot.html)",
    "Mozilla/5.0 (compatible; Yahoo! Slurp; http://help.yahoo.com/help/us/ysearch/slurp)",
  ])("认出爬虫 UA：%s", (ua) => {
    expect(isSearchCrawler(ua)).toBe(true);
  });
  it.each([
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (compatible; fengsu-seo-check/1.0)",
    "",
  ])("不认普通 UA：%s", (ua) => {
    expect(isSearchCrawler(ua)).toBe(false);
  });
  it("UA 缺失返回 false", () => {
    expect(isSearchCrawler(null)).toBe(false);
    expect(isSearchCrawler(undefined)).toBe(false);
  });
});
