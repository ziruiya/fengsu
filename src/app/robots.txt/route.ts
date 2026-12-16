import { headers } from "next/headers";
import { buildRobotsTxt } from "@/lib/site";

/**
 * robots.txt（SEO 着地批 2026-12-16）：リクエストホストで出し分ける route handler。
 * 正本ホスト（APP_BASE_URL）だけ公開ルール、それ以外のホスト（demo 等）は全 Disallow。
 * SITE_INDEXABLE≠true のときは全ホスト全 Disallow。ロジック本体は lib/site の buildRobotsTxt（単体テスト対象）。
 * ※ cacheComponents 有効のため `dynamic` セグメント設定は使わない（headers() 読取で動的になる）。
 */
export async function GET(): Promise<Response> {
  const host = (await headers()).get("host");
  return new Response(buildRobotsTxt(host), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
