/**
 * 媒体存储抽象（docs/media.md）。键只有两种形态：
 *   private/<uuid>.jpg            私有母版（绝不直出；只经鉴权路由给审核人/本人看）
 *   public/<token>/<variant>.webp 公开派生图（token 随机不可猜；删了即 404）
 * 实现：LocalMediaStorage（本地目录 MEDIA_ROOT，开发/单机）、S3MediaStorage（s3-storage.ts，生产）。键与语义完全相同。
 */
export interface MediaStorage {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  /** 列出全部键与写入时刻（sweep 用） */
  list(): Promise<{ key: string; modifiedAt: Date }[]>;
}

const KEY_RE = /^(private\/[0-9a-f-]{36}\.jpg|public\/[A-Za-z0-9_-]{22}\/w(320|640|1280)\.webp)$/;

export function assertMediaKey(key: string): void {
  if (!KEY_RE.test(key)) throw new Error("invalid media key");
}
