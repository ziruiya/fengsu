import { getLocale } from "@/i18n/server";
import { HTML_LANG } from "@/i18n/config";
import { castMessages } from "@/i18n/messages/cast";

/** 女孩端 PWA 的 Web App Manifest（scope /cast）。名称跟随当前语言 Cookie。 */
export async function GET() {
  const locale = await getLocale();
  const t = castMessages[locale].pwa;
  const manifest = {
    name: t.appName,
    short_name: t.appShortName,
    description: t.appDescription,
    lang: HTML_LANG[locale],
    id: "/cast",
    start_url: "/cast",
    scope: "/cast",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#c2185b",
    icons: [
      { src: "/cast/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/cast/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/cast/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "private, no-cache" },
  });
}
