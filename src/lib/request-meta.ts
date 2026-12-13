import "server-only";
import { headers } from "next/headers";

/**
 * 客户端 IP（仅用于限流）。部署在一层反向代理后：代理把真实来源追加到 X-Forwarded-For 末尾，
 * 所以取「倒数第 TRUSTED_PROXY_HOPS 个」，客户端自己伪造的前几段不予理会。没有代理头时返回 null（不限流来源维度）。
 */
export function clientIpFrom(h: Pick<Headers, "get">, hops = trustedHops()): string | null {
  const xff = h.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
    const ip = parts[parts.length - hops];
    if (ip) return ip;
  }
  return h.get("x-real-ip")?.trim() || null;
}

function trustedHops(): number {
  const n = Number(process.env.TRUSTED_PROXY_HOPS ?? 1);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 1;
}

export async function clientIp(): Promise<string | null> {
  return clientIpFrom(await headers());
}

/**
 * 站内跳转目标的白名单检查（防开放重定向）。浏览器会删掉 URL 里的 Tab/换行，
 * 所以 "/\t/evil.example" 会变成 "//evil.example"——控制字符一律拒绝。
 */
export function safeInternalPath(p: unknown): string | null {
  if (typeof p !== "string" || p.length > 2000) return null;
  if (!p.startsWith("/") || p.startsWith("//") || p.includes("\\")) return null;
  if (/[\u0000-\u001f\u007f]/.test(p)) return null;
  return p;
}

/**
 * 搜索引擎爬虫 UA 识别（公开视频的爬虫抓取豁免用，SEO 审计 2026-12-13）：
 * 年龄确认 cookie 挡的是真人直达文件；公开视频文件必须允许爬虫抓取，否则视频无法被索引。
 * 只认主流搜索引擎的官方 bot UA。年龄确认本身是自我申报，页面级遮罩不受此豁免影响。
 */
const CRAWLER_UA = /(googlebot|bingbot|duckduckbot|slurp|yandexbot|baiduspider)/i;

export function isSearchCrawler(userAgent: string | null | undefined): boolean {
  return typeof userAgent === "string" && CRAWLER_UA.test(userAgent);
}
