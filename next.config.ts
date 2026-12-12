import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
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
