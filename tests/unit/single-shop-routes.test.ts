import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { legacyShopRedirect, proxy } from "@/proxy";
import { castJsonLd, shopJsonLd } from "@/server/guest/seo";
import { publicMetadata } from "@/lib/site";
import type { PublicCastProfile, PublicShopView } from "@/server/shops";

/**
 * 単店化 A 档（2026-12-17）の回帰ガード：
 * 旧 /shop/<slug> 系 7 パスの 301、JSON-LD のルート化、sitemap・客人端公開面に旧パスが残らないこと。
 */

describe("legacyShopRedirect：旧店舗パスの対応表", () => {
  it.each([
    ["/shop/komaki", "/"],
    ["/shop/komaki/girls", "/girls"],
    ["/shop/komaki/schedule", "/schedule"],
    ["/shop/komaki/price", "/price"],
    ["/shop/komaki/info", "/info"],
    ["/shop/komaki/available", "/available"],
    ["/shop/komaki/coupons", "/coupons"],
    ["/shop/any-slug", "/"],
    ["/shop", "/"],
  ])("%s → %s", (from, to) => {
    expect(legacyShopRedirect(from)).toBe(to);
  });
  it.each(["/girls", "/", "/shop/komaki/unknown", "/girl/abc", "/area/komaki"])("対象外 %s は null", (p) => {
    expect(legacyShopRedirect(p)).toBeNull();
  });
});

describe("proxy：旧店舗パスは DB を引かず 301", () => {
  it.each([
    ["https://1819nagoya.com/shop/komaki", "https://1819nagoya.com/"],
    ["https://1819nagoya.com/shop/komaki/girls", "https://1819nagoya.com/girls"],
    ["https://1819nagoya.com/shop/komaki/schedule?d=2026-12-20", "https://1819nagoya.com/schedule?d=2026-12-20"],
    ["https://1819nagoya.com/ja/shop/komaki/price", "https://1819nagoya.com/price"],
  ])("%s → 301 %s", async (from, to) => {
    const res = await proxy(new NextRequest(from));
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe(to);
  });
});

const shop = {
  slug: "komaki",
  name: "テスト小牧店",
  phone: "000-0000-0001",
  openMinute: 600,
  closeMinute: 1440,
  location: { mode: "dispatch", areas: ["小牧市", "春日井市"] },
  prefecture: "愛知県",
  city: "小牧市",
} as unknown as PublicShopView;

describe("shopJsonLd：@id と url はルート、住所・areaServed は従来通り", () => {
  it("ルート化されている", () => {
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const ld = shopJsonLd(shop, null, "ja") as unknown as Record<string, unknown>;
    expect(ld["@id"]).toBe("https://1819nagoya.com/#shop");
    expect(ld.url).toBe("https://1819nagoya.com/");
    expect(JSON.stringify(ld)).not.toContain("/shop/");
    const address = ld.address as Record<string, unknown>;
    expect(address.addressRegion).toBe("愛知県");
    expect(address.addressLocality).toBe("小牧市");
    expect(address.streetAddress).toBeUndefined();
    expect(ld.areaServed).toEqual([
      { "@type": "Place", name: "小牧市" },
      { "@type": "Place", name: "春日井市" },
    ]);
  });
});

describe("castJsonLd：所属店の参照はルート", () => {
  it("/shop/ を含まない", () => {
    process.env.APP_BASE_URL = "https://1819nagoya.com";
    const profile = {
      castId: "11111111-2222-3333-4444-555555555555",
      stageName: "あおい",
      age: 23,
      heightCm: 158,
      catchCopy: null,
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
            },
      ],
    } as unknown as PublicCastProfile;
    const raw = JSON.stringify(castJsonLd(profile, null, "ja"));
    expect(raw).not.toContain("/shop/");
    expect(raw).toContain("https://1819nagoya.com/#shop");
  });
});

describe("ソース走査：客人端公開面に旧パスが残らない", () => {
  const root = process.cwd();
  const targets: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(name)) targets.push(p);
    }
  };
  walk(path.join(root, "src/app/(public)"));
  walk(path.join(root, "src/components/guest"));
  targets.push(
    path.join(root, "src/app/sitemap.ts"),
    path.join(root, "src/server/guest/seo.ts"),
    path.join(root, "src/proxy.ts"),
  );
  // URL リテラルとしての旧パス（"..." / '...' / `...` で始まる形）だけを見る。
  // @/components/guest/shop/ はモジュールパスのディレクトリ名で URL ではないため対象外。
  const urlLiteral = /["'`]\/shop\//;
  it.each(targets.map((p) => [path.relative(root, p), p] as const))("%s に旧パス URL がない", (_rel, p) => {
    expect(readFileSync(p, "utf8")).not.toMatch(urlLiteral);
  });

  it("sitemap は根パス 5 件を持ち旧パスを持たない", () => {
    const src = readFileSync(path.join(root, "src/app/sitemap.ts"), "utf8");
    for (const p of ['entry("/",', 'entry("/girls"', 'entry("/schedule"', 'entry("/price"', 'entry("/info"']) {
      expect(src).toContain(p);
    }
    expect(src).not.toMatch(urlLiteral);
  });

  it("ホームの LocalBusiness JSON-LD 出力は shopJsonLd 呼び出しちょうど 1 箇所", () => {
    const home = readFileSync(path.join(root, "src/app/(public)/[lang]/page.tsx"), "utf8");
    expect(home.match(/shopJsonLd\(/g)).toHaveLength(1);
  });
});

describe("検索結果の表示三要素（2026-12-17 追加項）：favicon / WebSite 名 / 紹介文", () => {
  const root = process.cwd();
  it("favicon.ico に 48 の倍数サイズの PNG エントリがあり、Next 既定ロゴではない", () => {
    const ico = readFileSync(path.join(root, "src/app/favicon.ico"));
    const count = ico.readUInt16LE(4);
    const sizes: number[] = [];
    for (let i = 0; i < count; i++) {
      const w = ico[6 + i * 16] || 256;
      const off = ico.readUInt32LE(6 + i * 16 + 12);
      expect(ico.subarray(off, off + 4).toString("latin1")).toBe("\x89PNG");
      sizes.push(w);
    }
    expect(sizes.some((s) => s >= 48 && s % 48 === 0)).toBe(true);
    const icon = readFileSync(path.join(root, "src/app/icon.png"));
    expect(icon.subarray(0, 4).toString("latin1")).toBe("\x89PNG");
    expect(icon.readUInt32BE(16)).toBe(192); // 48×4
    expect(icon.readUInt32BE(20)).toBe(192);
  });
  it("ホームは WebSite JSON-LD（name＝SITE_NAME）を 1 件だけ出す", () => {
    const home = readFileSync(path.join(root, "src/app/(public)/[lang]/page.tsx"), "utf8");
    expect(home.match(/"@type": "WebSite"/g)).toHaveLength(1);
    expect(home).toContain("name: SITE_NAME");
  });
  it("publicMetadata は og:site_name と og:description を description と一致させる", () => {
    const meta = publicMetadata({ title: "t", description: "紹介文テスト", path: "/", locale: "ja" });
    expect(meta.description).toBe("紹介文テスト");
    expect(meta.openGraph?.siteName).toBeTruthy();
    expect((meta.openGraph as { description?: string }).description).toBe("紹介文テスト");
  });
});

describe("管理端单店化 B-2：旧管理端 URL 301（next.config redirects）", () => {
  it("旧 shops/hq 路径全部 301 到新路径，master 并入设置区", async () => {
    const config = (await import("../../next.config")).default;
    const redirects = await config.redirects!();
    expect(redirects).toEqual([
      { source: "/area/komaki", destination: "/area/ichinomiya", statusCode: 301 },
      { source: "/area/komaki/delihel", destination: "/area/ichinomiya/delihel", statusCode: 301 },
      { source: "/admin/hq/master", destination: "/admin/settings", statusCode: 301 },
      { source: "/admin/hq", destination: "/admin", statusCode: 301 },
      { source: "/admin/hq/:path*", destination: "/admin/:path*", statusCode: 301 },
      { source: "/admin/shops", destination: "/admin", statusCode: 301 },
      { source: "/admin/shops/:shopId", destination: "/admin", statusCode: 301 },
      { source: "/admin/shops/:shopId/:path*", destination: "/admin/:path*", statusCode: 301 },
    ]);
  });

  it("src 内不再有 /admin/shops/ 与 /admin/hq/ 的 URL 字面量（301 配置在 next.config）", () => {
    const root = process.cwd();
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(name)) files.push(p);
      }
    };
    walk(path.join(root, "src"));
    const offenders = files.filter((p) => /["'`]\/admin\/(shops|hq)\//.test(readFileSync(p, "utf8")));
    expect(offenders.map((p) => path.relative(root, p))).toEqual([]);
  });
});
