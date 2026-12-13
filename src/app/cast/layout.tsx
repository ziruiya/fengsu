import type { Metadata, Viewport } from "next";

/** 女孩端：可安装到手机主屏的 PWA（manifest 与图标；Service Worker 由 CastPwa 注册） */
export const metadata: Metadata = {
  manifest: "/cast/manifest.webmanifest",
  icons: { icon: "/cast/icon-192.png", apple: "/cast/apple-touch-icon.png" },
  appleWebApp: { capable: true, statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#c2185b" };

export default function CastLayout({ children }: LayoutProps<"/cast">) {
  return children;
}
