import type { MetadataRoute } from "next";
import { absoluteUrl, PRIVATE_PATHS, siteIndexable } from "@/lib/site";

// 试点期（SITE_INDEXABLE≠true）整站不开放抓取；正式上线时只挡管理/女孩/登录/预约流程/查询（14.1.4）
export default function robots(): MetadataRoute.Robots {
  if (!siteIndexable()) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: PRIVATE_PATHS }],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
