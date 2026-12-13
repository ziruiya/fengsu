import { getCurrentMember } from "@/lib/auth/member-session";
import { connection } from "next/server";
import { getPublicMedia } from "@/server/content/submissions";

/**
 * 公开派生图。每次请求都查库：只给「投稿 approved + 文件未作废」的。
 * 日记派生图与正文使用同一受众校验，无缓存。普通资料照片缓存 5 分钟（见 docs/media.md）。
 */
export async function GET(_req: Request, ctx: RouteContext<"/media/p/[token]/[file]">) {
  await connection();
  const { token, file } = await ctx.params;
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
