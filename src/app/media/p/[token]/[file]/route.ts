import { cookies } from "next/headers";
import { connection } from "next/server";
import { AGE_COOKIE } from "@/lib/age";
import { getCurrentMember } from "@/lib/auth/member-session";
import { videoResponse } from "@/server/media/video-response";
import { findPublicVideo, getPublicMedia } from "@/server/content/submissions";
import { isSearchCrawler } from "@/lib/request-meta";

/**
 * 公开派生图与视频。每次请求都查库：只给「投稿 approved + 文件未作废」的。
 * 视频要求年龄确认，并支持 Range 请求。
 * 日记派生图与正文使用同一受众校验，无缓存。普通资料照片缓存 5 分钟（见 docs/media.md）。
 */
export async function GET(req: Request, ctx: RouteContext<"/media/p/[token]/[file]">) {
  await connection();
  const { token, file } = await ctx.params;
  if (file === "video") {
    const confirmed = (await cookies()).get(AGE_COOKIE)?.value === "1";
    // 搜索引擎爬虫没有 cookie：公开视频必须对爬虫开放抓取，否则视频无法被索引（SEO 审计 2026-12-13）。
    // 豁免只认官方 bot UA，且响应不带 noindex；真人仍须先过页面年龄确认拿到 cookie。
    const crawler = isSearchCrawler(req.headers.get("user-agent"));
    return videoResponse(req, confirmed || crawler ? await findPublicVideo(token) : null, { crawler });
  }
  const m = /^(w\d+)\.webp$/.exec(file);
  const media = m ? await getPublicMedia(token, m[1], (await getCurrentMember())?.id) : null;
  if (!media) return new Response("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(media.bytes), {
    headers: {
      "Content-Type": media.mime,
      "Content-Length": String(media.bytes.length),
      "Cache-Control": media.isDiary ? "private, no-store" : "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
