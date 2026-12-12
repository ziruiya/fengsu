import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getPrivateMedia } from "@/server/content/submissions";

/** 私有母版：只给本人与该投稿的审核人；其他人（含未登录）一律 404，不缓存。 */
export async function GET(_req: Request, ctx: RouteContext<"/media/private/[submissionId]">) {
  await connection();
  const { submissionId } = await ctx.params;
  const user = await getCurrentUser();
  const media = user ? await getPrivateMedia(user, submissionId) : null;
  if (!media) return new Response("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(media.bytes), {
    headers: {
      "Content-Type": media.mime,
      "Content-Length": String(media.bytes.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}
