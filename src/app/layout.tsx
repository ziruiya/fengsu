import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "テストグループ（開発環境）", template: "%s | テストグループ（開発環境）" },
  description: "店舗予約システム 開発環境（テストデータ）",
  // 一期试点期间全站 noindex；SEO 讨论串上线前按第 14 节放开公开页
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
