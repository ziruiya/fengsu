import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { randomBytes } from "node:crypto";

import { assertMediaKey, type MediaStorage } from "./keys";
import { s3StorageFromEnv } from "./s3-storage";

export type { MediaStorage } from "./keys";
export { assertMediaKey } from "./keys";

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

  async open(key: string, range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array> | null> {
    try {
      const file = await open(this.file(key), "r");
      return Readable.toWeb(file.createReadStream(range)) as ReadableStream<Uint8Array>;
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
    // STORAGE_BUCKET 设了就用 S3（生产/预发），否则本地目录（开发、单机）
    globalForStorage.__fengsuMedia =
      s3StorageFromEnv() ?? new LocalMediaStorage(path.resolve(/*turbopackIgnore: true*/ process.env.MEDIA_ROOT || "media"));
  }
  return globalForStorage.__fengsuMedia;
}

/** 测试用：换成临时目录 */
export function setMediaStorage(storage: MediaStorage): void {
  globalForStorage.__fengsuMedia = storage;
}
