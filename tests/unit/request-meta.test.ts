import { describe, expect, it } from "vitest";
import { clientIpFrom, safeInternalPath } from "@/lib/request-meta";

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
