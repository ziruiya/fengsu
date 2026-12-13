import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { assertMediaKey, type MediaStorage } from "./keys";

/**
 * S3 兼容存储（docs/media.md §5）。生产用 AWS S3（东京），本地/CI 用 SeaweedFS 等 S3 兼容服务跑同一套测试。
 *
 *   private/... → privateBucket（私有母版；桶策略禁止一切公开访问）
 *   public/...  → publicBucket（派生图；一期也不开放匿名读，由 /media/p 路由每次查库后转发，
 *                 这样「下架即 404」不依赖缓存失效。将来接 CloudFront 时用 OAC 只让 CDN 读，并在下架时发失效请求）
 *
 * 对象键与本地实现完全相同（存储层只接受两种键形态，防路径穿越）。
 * 加密：桶默认加密（SSE-S3/KMS，见 infra/）。
 * 凭证：ECS 上用任务角色（默认凭证链），不放访问密钥；本地 S3 兼容服务才用 accessKeyId/secretAccessKey。
 */
export type S3MediaStorageOptions = {
  privateBucket: string;
  publicBucket?: string;
  region?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  /** MinIO / SeaweedFS 等需要路径风格；AWS 不需要 */
  forcePathStyle?: boolean;
};

const CONTENT_TYPE: Record<string, string> = { jpg: "image/jpeg", webp: "image/webp", mp4: "video/mp4", webm: "video/webm" };

export class S3MediaStorage implements MediaStorage {
  readonly client: S3Client;
  private readonly privateBucket: string;
  private readonly publicBucket: string;

  constructor(o: S3MediaStorageOptions) {
    const config: S3ClientConfig = {
      region: o.region ?? "ap-northeast-1",
      endpoint: o.endpoint || undefined,
      forcePathStyle: o.forcePathStyle ?? Boolean(o.endpoint),
    };
    if (o.accessKeyId && o.secretAccessKey) {
      config.credentials = { accessKeyId: o.accessKeyId, secretAccessKey: o.secretAccessKey };
    }
    this.client = new S3Client(config);
    this.privateBucket = o.privateBucket;
    this.publicBucket = o.publicBucket || o.privateBucket;
  }

  private bucketOf(key: string): string {
    assertMediaKey(key);
    return key.startsWith("private/") ? this.privateBucket : this.publicBucket;
  }

  async put(key: string, bytes: Buffer): Promise<void> {
    const ext = key.slice(key.lastIndexOf(".") + 1);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucketOf(key),
        Key: key,
        Body: bytes,
        ContentType: CONTENT_TYPE[ext],
        // 母版绝不让 CDN/浏览器缓存
        CacheControl: key.startsWith("private/") ? "private, no-store" : "public, max-age=300",
      }),
    );
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucketOf(key), Key: key }));
      if (!r.Body) return null;
      return Buffer.from(await r.Body.transformToByteArray());
    } catch (err) {
      if (err instanceof NoSuchKey || (err as { name?: string }).name === "NoSuchKey") return null;
      if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async open(key: string, range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array> | null> {
    try {
      const r = await this.client.send(new GetObjectCommand({
        Bucket: this.bucketOf(key), Key: key,
        Range: range ? `bytes=${range.start}-${range.end}` : undefined,
      }));
      return r.Body?.transformToWebStream() ?? null;
    } catch (err) {
      if ((err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    // S3 的删除幂等：不存在也返回成功
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucketOf(key), Key: key }));
  }

  async list(): Promise<{ key: string; modifiedAt: Date }[]> {
    const out: { key: string; modifiedAt: Date }[] = [];
    const targets: [string, string][] = [
      [this.privateBucket, "private/"],
      [this.publicBucket, "public/"],
    ];
    for (const [bucket, prefix] of targets) {
      let token: string | undefined;
      do {
        const r = await this.client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
        for (const o of r.Contents ?? []) {
          if (o.Key && o.LastModified) out.push({ key: o.Key, modifiedAt: o.LastModified });
        }
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
    }
    return out;
  }
}

/** 环境变量 → S3 存储；没配 STORAGE_BUCKET 返回 null（用本地目录） */
export function s3StorageFromEnv(env: Record<string, string | undefined> = process.env): S3MediaStorage | null {
  if (!env.STORAGE_BUCKET) return null;
  return new S3MediaStorage({
    privateBucket: env.STORAGE_BUCKET,
    publicBucket: env.STORAGE_PUBLIC_BUCKET,
    region: env.STORAGE_REGION || env.AWS_REGION,
    endpoint: env.STORAGE_ENDPOINT,
    accessKeyId: env.STORAGE_ACCESS_KEY,
    secretAccessKey: env.STORAGE_SECRET_KEY,
    forcePathStyle: env.STORAGE_FORCE_PATH_STYLE ? env.STORAGE_FORCE_PATH_STYLE === "true" : undefined,
  });
}
