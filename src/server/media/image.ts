import { createHash } from "node:crypto";
import sharp, { type Metadata, type OutputInfo } from "sharp";

/**
 * 图片处理（docs/media.md）。原始上传字节只在内存里停留：
 *   - 母版：按 EXIF Orientation 转正后重新编码，sharp 默认丢弃全部元数据（EXIF/GPS/XMP/IPTC）
 *   - 派生图：审核通过时由母版生成 w320/w640/w1280 的 webp
 * 同时报告原图是否带过 EXIF / GPS，供审核画面做风险提示。
 */

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const MAX_INPUT_PIXELS = 50_000_000;
const MIN_EDGE = 320;
export const DERIVATIVE_WIDTHS = [320, 640, 1280] as const;
export type DerivativeVariant = `w${(typeof DERIVATIVE_WIDTHS)[number]}`;

export type ImageError = "too_large" | "unsupported_format" | "too_small" | "broken_image";

export class ImageRejected extends Error {
  constructor(readonly code: ImageError) {
    super(code);
    this.name = "ImageRejected";
  }
}

export type ProcessedImage = { bytes: Buffer; width: number; height: number; sha256: string };
export type Master = ProcessedImage & { hadExif: boolean; hadGps: boolean };

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** EXIF（TIFF 结构）里是否有非空的 GPS IFD（tag 0x8825） */
export function exifHasGps(exif: Buffer): boolean {
  let base = 0;
  if (exif.subarray(0, 6).toString("latin1") === "Exif\0\0") base = 6;
  if (exif.length < base + 8) return false;
  const order = exif.subarray(base, base + 2).toString("latin1");
  if (order !== "II" && order !== "MM") return false;
  const le = order === "II";
  const u16 = (o: number) => (le ? exif.readUInt16LE(base + o) : exif.readUInt16BE(base + o));
  const u32 = (o: number) => (le ? exif.readUInt32LE(base + o) : exif.readUInt32BE(base + o));
  const inRange = (o: number, n: number) => o >= 0 && base + o + n <= exif.length;
  const ifd0 = u32(4);
  if (!inRange(ifd0, 2)) return false;
  const count = u16(ifd0);
  for (let i = 0; i < count; i++) {
    const entry = ifd0 + 2 + i * 12;
    if (!inRange(entry, 12)) return false;
    if (u16(entry) === 0x8825) {
      const gps = u32(entry + 8);
      return inRange(gps, 2) && u16(gps) > 0;
    }
  }
  return false;
}

export async function makeMaster(input: Buffer): Promise<Master> {
  if (input.length > MAX_UPLOAD_BYTES) throw new ImageRejected("too_large");
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw new ImageRejected("broken_image");
  }
  if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) throw new ImageRejected("unsupported_format");
  if ((meta.pages ?? 1) > 1) throw new ImageRejected("unsupported_format"); // 动图不收
  const hadExif = Boolean(meta.exif?.length);
  const xmp = meta.xmp?.toString("utf8") ?? "";
  const hadGps = (meta.exif ? exifHasGps(meta.exif) : false) || /GPS(Latitude|Longitude)/.test(xmp);
  let out: { data: Buffer; info: OutputInfo };
  try {
    out = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new ImageRejected("broken_image");
  }
  if (Math.min(out.info.width, out.info.height) < MIN_EDGE) throw new ImageRejected("too_small");
  return { bytes: out.data, width: out.info.width, height: out.info.height, sha256: sha256(out.data), hadExif, hadGps };
}

export async function makeDerivatives(master: Buffer): Promise<{ variant: DerivativeVariant; image: ProcessedImage }[]> {
  const result: { variant: DerivativeVariant; image: ProcessedImage }[] = [];
  for (const w of DERIVATIVE_WIDTHS) {
    const { data, info } = await sharp(master)
      .resize({ width: w, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });
    result.push({ variant: `w${w}`, image: { bytes: data, width: info.width, height: info.height, sha256: sha256(data) } });
  }
  return result;
}
