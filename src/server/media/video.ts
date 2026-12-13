import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
export type VideoError = "video_too_large" | "video_too_long" | "invalid_video" | "video_unavailable";

export class VideoRejected extends Error {
  constructor(readonly code: VideoError) {
    super(code);
  }
}

function limit(value: string | undefined, fallback: number, max: number): number {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= max ? n : fallback;
}

export function videoLimits() {
  // 暂定默认。上限不超过 PostgreSQL int 列的表示范围。
  return {
    bytes: limit(process.env.VIDEO_MAX_BYTES, 100 * 1024 * 1024, 2_147_483_647),
    seconds: limit(process.env.VIDEO_MAX_SECONDS, 180, 2_147_483),
  };
}

type Tags = Record<string, string>;
type Probe = {
  format: { duration?: string; tags?: Tags };
  streams: { codec_type: string; width?: number; height?: number; tags?: Tags }[];
};

const TECHNICAL_TAGS = new Set(["major_brand", "minor_version", "compatible_brands", "language", "duration"]);

function hasRiskTags(tags: Tags = {}): boolean {
  return Object.entries(tags).some(([tag, value]) => {
    const key = tag.toLowerCase();
    if (TECHNICAL_TAGS.has(key)) return false;
    if (key === "vendor_id" && /^\[0\]\[0\]\[0\]\[0\]$/.test(value)) return false;
    if (key === "handler_name" && /^(VideoHandler|SoundHandler)$/.test(value)) return false;
    if (key === "encoder" && /^Lav[fc]\d/.test(value)) return false;
    return true;
  });
}

async function run(binary: string, args: string[]): Promise<string> {
  try {
    return (await exec(binary, args, { timeout: 60_000, killSignal: "SIGKILL", maxBuffer: 1024 * 1024 })).stdout;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new VideoRejected(code === "ENOENT" || code === "EACCES" ? "video_unavailable" : "invalid_video");
  }
}

export async function makeVideoMaster(input: Buffer) {
  const limits = videoLimits();
  if (input.length > limits.bytes) throw new VideoRejected("video_too_large");
  const mp4 = input.toString("ascii", 4, 8) === "ftyp" && input.toString("ascii", 8, 12) !== "qt  ";
  const webm = input.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
    && input.subarray(0, 4096).includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]));
  if (!mp4 && !webm) throw new VideoRejected("invalid_video");
  const extension = mp4 ? "mp4" : "webm";
  const mime = mp4 ? "video/mp4" : "video/webm";
  const demuxer = mp4 ? "mov" : "matroska";
  const dir = await mkdtemp(path.join(tmpdir(), "fengsu-video-"));
  try {
    const source = path.join(dir, "upload");
    const output = path.join(dir, `master.${extension}`);
    await writeFile(source, input, { mode: 0o600 });
    const probe = async (file: string): Promise<Probe> => JSON.parse(await run("ffprobe", [
      "-v", "error", "-protocol_whitelist", "file", "-f", demuxer,
      "-show_format", "-show_streams", "-of", "json", file,
    ]));
    const before = await probe(source);
    if (Number(before.format.duration) > limits.seconds) throw new VideoRejected("video_too_long");
    const hadMetadata = hasRiskTags(before.format.tags) || before.streams.some((stream) => hasRiskTags(stream.tags));

    // 仅复制音视频轨道。丢弃标签、章节、附件及数据轨道，重新封装容器。
    const progress = await run("ffmpeg", [
      "-v", "error", "-nostdin", "-xerror", "-progress", "pipe:1",
      "-protocol_whitelist", "file", "-f", demuxer, "-i", source,
      "-map", "0:V:0", "-map", "0:a:0?", "-map_metadata", "-1", "-map_metadata:s", "-1",
      "-map_chapters", "-1", "-c", "copy",
      "-t", String(limits.seconds + 1), "-fs", String(limits.bytes + 1),
      ...(mp4 ? ["-movflags", "+faststart"] : []), "-f", extension, output,
    ]);
    if ((await stat(output)).size > limits.bytes) throw new VideoRejected("video_too_large");
    const after = await probe(output);
    const duration = Number(after.format.duration);
    if (duration > limits.seconds || [...progress.matchAll(/^out_time_us=(\d+)$/gm)].some((m) => Number(m[1]) > limits.seconds * 1_000_000)) {
      throw new VideoRejected("video_too_long");
    }
    const track = after.streams.find((stream) => stream.codec_type === "video");
    if (!track?.width || !track.height || !Number.isFinite(duration) || duration <= 0) {
      throw new VideoRejected("invalid_video");
    }
    const bytes = await readFile(output);
    return {
      bytes, mime, extension, width: track.width, height: track.height,
      durationMs: Math.ceil(duration * 1000), hadMetadata,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
