import "server-only";

/**
 * searchParams → ok/err 码。只接受码用的字符集（料金画面的码带 | 分隔的参数），
 * 文案一律由画面按语言查词典，URL 里的文字不会原样显示。
 */
export async function readFlash(searchParams: Promise<Record<string, string | string[] | undefined>>) {
  const sp = await searchParams;
  const pick = (v: string | string[] | undefined) =>
    typeof v === "string" && /^[A-Za-z0-9_.|,:+\- ]{1,120}$/.test(v) ? v : undefined;
  return { ok: pick(sp.ok), err: pick(sp.err), sp };
}

/** 带结果码的站内回跳地址 */
export function withFlash(path: string, kind: "ok" | "err", code: string): string {
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}${kind}=${encodeURIComponent(code)}`;
}
