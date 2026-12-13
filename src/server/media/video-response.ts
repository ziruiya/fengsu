import { getMediaStorage } from "./storage";

type VideoObject = { storage_key: string; mime: string; bytes: number };

export async function videoResponse(req: Request, media: VideoObject | null): Promise<Response> {
  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" });
  if (!media) return new Response("Not Found", { status: 404, headers });

  headers.set("Accept-Ranges", "bytes");
  const size = media.bytes;
  const requested = req.headers.get("range");
  let range: { start: number; end: number } | undefined;
  // 没有可用于 If-Range 的验证器时，返回完整视频。
  if (requested && !req.headers.has("if-range") && req.method !== "HEAD") {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(requested);
    const start = m?.[1] ? Number(m[1]) : Math.max(0, size - Number(m?.[2]));
    const end = m?.[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
    if (!m || !(m[1] || m[2]) || !Number.isSafeInteger(start) || start > end) {
      headers.set("Content-Range", `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }
    range = { start, end };
  }

  const body = await getMediaStorage().open(media.storage_key, range);
  if (!body) return new Response("Not Found", { status: 404, headers });
  headers.set("Content-Type", media.mime);
  headers.set("Content-Length", String(range ? range.end - range.start + 1 : size));
  if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  if (req.method === "HEAD") await body.cancel();
  return new Response(req.method === "HEAD" ? null : body, { status: range ? 206 : 200, headers });
}
