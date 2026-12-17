import type { NextConfig } from "next";

/** 全站安全响应头（安全审查 2026-12-12）。HSTS 只在生产环境发（本地 http 开发不受影响）。 */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
    : []),
];
/** 内部画面不进搜索引擎（与客人端的 SITE_INDEXABLE 开关无关，永远 noindex） */
const PRIVATE_AREA_HEADERS = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/admin/:path*", headers: PRIVATE_AREA_HEADERS },
      { source: "/admin", headers: PRIVATE_AREA_HEADERS },
      { source: "/cast/:path*", headers: PRIVATE_AREA_HEADERS },
      { source: "/cast", headers: PRIVATE_AREA_HEADERS },
      { source: "/login", headers: PRIVATE_AREA_HEADERS },
      // 女孩端 Service Worker：每次都向服务器确认新版本
      { source: "/cast-sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
  // 画像最適化（SEO A3/A4）：静的画像（public/）は next/image 経由で WebP・品質80・
  // レスポンシブサイズに変換する。/media 配下の女孩写真は対象外——承認時に生成済みの
  // 多サイズ WebP 派生図を直接配信し、下架時に最適化キャッシュが残らないようにするため
  // （docs/seo-images.md）。品質は 80 のみ許可し、単图 ≤100KB を目安にする。
  images: { formats: ["image/webp"], qualities: [80], minimumCacheTTL: 86400 },
  // 单店化 B-2（2026-12-17）：管理端旧 URL 301 到单店新路径（内部工具防书签失效）。
  // 店铺段不校验（本站只有一家店，任何旧链接都落到同一家店的新路径）；HQ 的 master
  // 已并入设置区，须排在 hq 通配之前。statusCode 301（不用 permanent 的 308）。
  async redirects() {
    return [
      // 小牧→一宮改名（2026-12-17）：旧エリア URL は新エリア URL へ 301（GSC 収録済み URL の承継）。
      { source: "/area/komaki", destination: "/area/ichinomiya", statusCode: 301 },
      { source: "/area/komaki/delihel", destination: "/area/ichinomiya/delihel", statusCode: 301 },
      { source: "/admin/hq/master", destination: "/admin/settings", statusCode: 301 },
      { source: "/admin/hq", destination: "/admin", statusCode: 301 },
      { source: "/admin/hq/:path*", destination: "/admin/:path*", statusCode: 301 },
      { source: "/admin/shops", destination: "/admin", statusCode: 301 },
      { source: "/admin/shops/:shopId", destination: "/admin", statusCode: 301 },
      { source: "/admin/shops/:shopId/:path*", destination: "/admin/:path*", statusCode: 301 },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  // 女孩端照片投稿走 Server Action（上限 12MB，见 src/server/media/image.ts），留出表单余量
  experimental: { serverActions: { bodySizeLimit: "13mb" } },
  // sharp 是原生模块，不打包
  serverExternalPackages: ["sharp"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
