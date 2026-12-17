import "server-only";
import { baseUrl, siteIndexable } from "@/lib/site";
import { buildIndexNowPayload, INDEXNOW_ENDPOINT } from "@/lib/indexnow";

export type IndexNowResult =
  | { status: "sent"; httpStatus: number; urls: number }
  | { status: "skipped"; reason: "not_indexable" | "no_urls" }
  | { status: "failed"; error: string };

/**
 * 公開ページの更新を IndexNow へ通知する（SEO A20）。
 * - 非公開運用では送らない（demo 等の URL を索引エンジンに渡さない）。
 * - 失敗・タイムアウトは握り潰して結果だけ返す。呼び出し側の主流程は絶対に止めない。
 * fetchImpl は単体テストの mock 用。
 */
export async function notifyIndexNow(
  paths: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<IndexNowResult> {
  try {
    if (!siteIndexable()) return { status: "skipped", reason: "not_indexable" };
    const payload = buildIndexNowPayload(baseUrl(), paths);
    if (!payload) return { status: "skipped", reason: "no_urls" };
    const res = await fetchImpl(INDEXNOW_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(3000),
    });
    return { status: "sent", httpStatus: res.status, urls: payload.urlList.length };
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : String(err) };
  }
}

/** fire-and-forget 版：結果を待たず、例外も出さない（公開・更新フック用） */
export function notifyIndexNowSoon(paths: string[]): void {
  void notifyIndexNow(paths).catch(() => {});
}
