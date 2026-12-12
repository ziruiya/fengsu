import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

/**
 * 媒体存储抽象（docs/media.md）。键只有两种形态：
 *   private/<uuid>.jpg            私有母版（绝不直出；只经鉴权路由给审核人/本人看）
 *   public/<token>/<variant>.webp 公开派生图（token 随机不可猜；删了即 404）
 * 一期实现为本地目录（MEDIA_ROOT）；部署时换 S3 兼容实现，接口不变。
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

export class LocalMediaStorage implements MediaStorage {
  constructor(readonly root: string) {}

  private file(key: string): string {
    assertMediaKey(key);
    return path.join(this.root, ...key.split("/"));
  }

  async put(key: string, bytes: Buffer): Promise<void> {
    const file = this.file(key);
    await mkdir(path.dirname(file), { recursive: true });
    // 先写临时文件再改名：读方永远看不到半截文件
    const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
    await writeFile(tmp, bytes, { mode: 0o600 });
    await rename(tmp, file);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.file(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const file = this.file(key);
    await rm(file, { force: true });
    if (key.startsWith("public/")) {
      // token 目录空了就一并删掉
      await rm(path.dirname(file), { recursive: false, force: true }).catch(() => {});
    }
  }

  async list(): Promise<{ key: string; modifiedAt: Date }[]> {
    const out: { key: string; modifiedAt: Date }[] = [];
    const walk = async (rel: string[]): Promise<void> => {
      let entries;
      try {
        entries = await readdir(path.join(this.root, ...rel), { withFileTypes: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
        throw err;
      }
      for (const e of entries) {
        const next = [...rel, e.name];
        if (e.isDirectory()) await walk(next);
        else if (e.isFile()) {
          const key = next.join("/");
          const st = await stat(path.join(this.root, ...next));
          out.push({ key, modifiedAt: st.mtime });
        }
      }
    };
    await walk(["private"]);
    await walk(["public"]);
    return out;
  }
}

const globalForStorage = globalThis as unknown as { __fengsuMedia?: MediaStorage };

export function getMediaStorage(): MediaStorage {
  if (!globalForStorage.__fengsuMedia) {
    globalForStorage.__fengsuMedia = new LocalMediaStorage(path.resolve(/*turbopackIgnore: true*/ process.env.MEDIA_ROOT || "media"));
  }
  return globalForStorage.__fengsuMedia;
}

/** 测试用：换成临时目录 */
export function setMediaStorage(storage: MediaStorage): void {
  globalForStorage.__fengsuMedia = storage;
}
