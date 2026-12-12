import "server-only";

/** searchParams → Flash 用的 ok/err（只取字符串、截断长度） */
export async function readFlash(searchParams: Promise<Record<string, string | string[] | undefined>>) {
  const sp = await searchParams;
  const pick = (v: string | string[] | undefined) => (typeof v === "string" && v.length > 0 ? v.slice(0, 300) : undefined);
  return { ok: pick(sp.ok), err: pick(sp.err), sp };
}

/** 带提示文案的站内回跳地址 */
export function withFlash(path: string, kind: "ok" | "err", message: string): string {
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}${kind}=${encodeURIComponent(message)}`;
}
