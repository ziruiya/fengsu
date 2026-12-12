import type { Metadata, Viewport } from "next";
import "./globals.css";
import { baseUrl, privateRobots, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: baseUrl(),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: "店舗予約システム 開発環境（テストデータ）",
  // 默认 noindex（管理端/女孩端/登录/预约流程永远不收录）；客人端公开页用 publicRobots()，
  // 由 SITE_INDEXABLE 开关决定——试点期保持关闭（计划书 §14.1.4）
  robots: privateRobots,
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
