import { getCurrentUser } from "@/lib/auth/session";
import { canUseCastPortal } from "@/server/authz";
import { ContentError, submitVideo } from "@/server/content/submissions";
import { videoLimits } from "@/server/media/video";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user?.castId || !canUseCastPortal(user)) return new Response(null, { status: 404 });
  // 非简单请求头：跨站表单无法伪造，跨站 fetch 的预检不开放。
  if (req.headers.get("x-video-consent") !== "1") {
    return Response.json({ error: "consent_required" }, { status: 403 });
  }
  const { bytes: maxBytes } = videoLimits();
  const tooLarge = () => Response.json({ error: "video_too_large" }, { status: 413 });
  if (Number(req.headers.get("content-length")) > maxBytes) return tooLarge();
  if (!req.body) return Response.json({ error: "invalid_video" }, { status: 400 });

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        return tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  try {
    const result = await submitVideo({ ...user, castId: user.castId }, { bytes: Buffer.concat(chunks, size), consent: true });
    return Response.json(result, { status: 201 });
  } catch (err) {
    if (!(err instanceof ContentError)) throw err;
    return Response.json({ error: err.code }, { status: err.code === "video_unavailable" ? 503 : 422 });
  }
}
