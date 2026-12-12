import type { MetadataRoute } from "next";

// 试点期间整站不开放抓取；SEO 正式上线时按计划书 14.1.4 改为只挡管理/女孩/登录/预约流程
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
