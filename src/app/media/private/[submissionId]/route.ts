import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getMediaStorage } from "@/server/media/storage";
import { videoResponse } from "@/server/media/video-response";
import { findPrivateMedia } from "@/server/content/submissions";

/** 私有母版：只给本人与该投稿的审核人；其他人（含未登录）一律 404，不缓存。 */
export async function GET(req: Request, ctx: RouteContext<"/media/private/[submissionId]">) {
  await connection();
  const { submissionId } = await ctx.params;
  const user = await getCurrentUser();
  const media = user ? await findPrivateMedia(user, submissionId) : null;
  if (media?.mime.startsWith("video/")) return videoResponse(req, media);
  const bytes = media ? await getMediaStorage().get(media.storage_key) : null;
  if (!media || !bytes) return new Response("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": media.mime,
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}
