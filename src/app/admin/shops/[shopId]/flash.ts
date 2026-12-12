import "server-only";

/** searchParams → Flash 用的 ok/err 码（只接受码的字符集；文案由画面按语言查词典） */
export async function readFlash(searchParams: Promise<Record<string, string | string[] | undefined>>) {
  const sp = await searchParams;
  const pick = (v: string | string[] | undefined) =>
    typeof v === "string" && /^[a-z_]{1,40}(\.[a-z_]{1,40})?$/.test(v) ? v : undefined;
  return { ok: pick(sp.ok), err: pick(sp.err), sp };
}

/** 带结果码的站内回跳地址 */
export function withFlash(path: string, kind: "ok" | "err", code: string): string {
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}${kind}=${encodeURIComponent(code)}`;
}
