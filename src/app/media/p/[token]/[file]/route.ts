import { cookies } from "next/headers";
import { AGE_COOKIE } from "@/lib/age";
import { connection } from "next/server";
import { videoResponse } from "@/server/media/video-response";
import { findPublicVideo, getPublicMedia } from "@/server/content/submissions";

/**
 * 公开派生图。每次请求都查库：只给「投稿 approved + 文件未作废」的。
 * 下架后立刻 404；缓存只给 5 分钟（接 CDN 时须在下架时清缓存，见 docs/media.md）。
 */
export async function GET(req: Request, ctx: RouteContext<"/media/p/[token]/[file]">) {
  await connection();
  const { token, file } = await ctx.params;
  if (file === "video") {
    const confirmed = (await cookies()).get(AGE_COOKIE)?.value === "1";
    return videoResponse(req, confirmed ? await findPublicVideo(token) : null);
  }
  const m = /^(w\d+)\.webp$/.exec(file);
  const media = m ? await getPublicMedia(token, m[1]) : null;
  if (!media) return new Response("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(media.bytes), {
    headers: {
      "Content-Type": media.mime,
      "Content-Length": String(media.bytes.length),
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
