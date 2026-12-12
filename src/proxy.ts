import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/server/db";

/**
 * 公开实体页的真 404（计划书 §14.1.8）：Cache Components 下页面壳先以 200 流出，页面内的 notFound()
 * 只能给 soft 404。这里在流式开始前查一次「这个店/女孩/エリア/駅是否公开存在」，不存在就改写到不存在的路由，
 * 由 Next 渲染 not-found 并返回 404。只做存在性检查（带 60 秒内存缓存），页面内仍各自 notFound() 兜底。
 */
export const config = {
  matcher: ["/shop/:slug", "/shop/:slug/:tab", "/girl/:id", "/area/:area", "/area/:area/:genre", "/station/:station", "/station/:station/:genre"],
};

const TTL_MS = 60_000;
const cache = new Map<string, { ok: boolean; at: number }>();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9-]{1,100}$/;
const SHOP_TABS = new Set(["girls", "schedule", "price", "info", "available"]);

async function exists(kind: string, a: string, b?: string): Promise<boolean> {
  switch (kind) {
    case "shop":
      if (!SLUG_RE.test(a) || (b !== undefined && !SHOP_TABS.has(b))) return false;
      return (await query(`SELECT 1 FROM shops WHERE slug = $1 AND is_public`, [a])).length > 0;
    case "girl":
      if (!UUID_RE.test(a)) return false;
      return (
        await query(
          `SELECT 1 FROM casts c JOIN shops s ON s.id = c.home_shop_id
            WHERE c.id = $1 AND c.status = 'active' AND c.profile_public AND s.is_public`,
          [a],
        )
      ).length > 0;
    case "area":
      if (!SLUG_RE.test(a) || (b !== undefined && !SLUG_RE.test(b))) return false;
      return (
        await query(`SELECT 1 FROM shops WHERE is_public AND area_slug = $1 AND ($2::text IS NULL OR genre_slug = $2)`, [a, b ?? null])
      ).length > 0;
    case "station":
      if (!SLUG_RE.test(a) || (b !== undefined && !SLUG_RE.test(b))) return false;
      return (
        await query(
          `SELECT 1 FROM stations st JOIN shop_stations ss ON ss.station_id = st.id JOIN shops s ON s.id = ss.shop_id
            WHERE st.slug = $1 AND s.is_public AND ($2::text IS NULL OR s.genre_slug = $2)`,
          [a, b ?? null],
        )
      ).length > 0;
    default:
      return true;
  }
}

export async function proxy(request: NextRequest) {
  const [, kind, a, b] = request.nextUrl.pathname.split("/");
  const key = `${kind}/${a}/${b ?? ""}`;
  const hit = cache.get(key);
  let ok: boolean;
  if (hit && Date.now() - hit.at < TTL_MS) ok = hit.ok;
  else {
    try {
      ok = await exists(kind, decodeURIComponent(a ?? ""), b === undefined ? undefined : decodeURIComponent(b));
    } catch {
      return NextResponse.next(); // 数据库不可用时不挡请求，交给页面处理
    }
    if (cache.size > 5000) cache.clear();
    cache.set(key, { ok, at: Date.now() });
  }
  if (ok) return NextResponse.next();
  return NextResponse.rewrite(new URL("/_not-found-entity", request.url), { status: 404 });
}
