import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/server/db";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { splitLocalePath } from "@/i18n/routing";
import { getSiteShop, siteCastCondition, siteShopCondition } from "@/server/shops";
import { PHONE_ONLY_MODE } from "@/lib/features";

/**
 * 客人端（公开页）的入口，三件事：
 *
 * 1. 语言 URL：全站日语单语言（2026-12-13 定版）。日文无前缀为正本，内部 rewrite 到 /ja/...（地址栏不变）；
 *    外部访问 /ja/... 一律 301 到无前缀（同一内容只留一个 URL）；旧 /zh/... 无对应路由，自然 404。
 *
 * 2. 旧店铺路径的 301（单店化 A 档，2026-12-17）：旧 shop 前缀系 7 条路径永久重定向到根层级新路径。
 *    slug 段不校验（本站只有一家店，任何旧链接都落到同一家店的新路径）；未知子路径不重定向，自然 404。
 *
 * 3. 公开实体页的真 404（计划书 §14.1.8）：Cache Components 下页面壳先以 200 流出，页面内的 notFound()
 *    只能给 soft 404。这里在流式开始前查一次「这个女孩/エリア/駅是否公开存在」，不存在就改写到不存在的路由，
 *    由 Next 渲染 not-found 并返回 404。只做存在性检查（带 60 秒内存缓存），页面内仍各自 notFound() 兜底。
 *
 * 管理端・女孩端・登录页、API、媒体路由（/media）、静态文件不经过这里（不走 URL 语言段）。
 */
export const config = {
  matcher: ["/((?!admin|cast|login|api|media|_next|_not-found-entity|robots\\.txt|sitemap\\.xml|favicon\\.ico|.*\\.[a-z0-9]+$).*)"],
};

const TTL_MS = 60_000;
const cache = new Map<string, { ok: boolean; at: number }>();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9-]{1,100}$/;

/** 旧 shop 前缀路径 → 新根路径；不匹配返回 null（不重定向） */
const LEGACY_SHOP_TABS: Record<string, string> = {
  girls: "/girls",
  schedule: "/schedule",
  price: "/price",
  info: "/info",
  available: "/available",
  coupons: "/coupons",
};

export function legacyShopRedirect(path: string): string | null {
  if (path === "/shop") return "/";
  const seg = path.split("/").slice(1);
  if (seg[0] !== "shop" || seg.length < 2 || seg.length > 3 || !seg[1]) return null;
  if (seg.length === 2) return "/";
  return LEGACY_SHOP_TABS[seg[2]] ?? null;
}

async function exists(kind: string, a: string, b?: string): Promise<boolean> {
  const siteId = (await getSiteShop())?.id ?? null;
  switch (kind) {
    case "area-alias": {
      // エリア着陆页の別名（server/guest/area.ts の AREA_PAGE_ALIASES と対）：別名 slug 宛は対象店舗が本站なら存在扱い
      const aliasShop: Record<string, string> = { miyoshi: "nukihime", meieki: "lovejewelry", ogaki: "yukihime" };
      const target = aliasShop[a];
      if (!target) return false;
      return (
        await query(`SELECT 1 FROM shops s WHERE ${siteShopCondition("s", "$2")} AND s.slug = $1`, [target, siteId])
      ).length > 0;
    }
    case "girl":
      if (!UUID_RE.test(a)) return false;
      return (
        await query(
          `SELECT 1 FROM casts c JOIN shops s ON s.id = c.home_shop_id
            WHERE c.id = $1 AND c.status = 'active' AND c.profile_public AND ${siteCastCondition("c", "s", "$2")}`,
          [a, siteId],
        )
      ).length > 0;
    case "area":
      if (!SLUG_RE.test(a) || (b !== undefined && !SLUG_RE.test(b))) return false;
      return (
        await query(`SELECT 1 FROM shops s WHERE ${siteShopCondition("s", "$3")} AND s.area_slug = $1 AND ($2::text IS NULL OR s.genre_slug = $2)`, [a, b ?? null, siteId])
      ).length > 0;
    case "station":
      if (!SLUG_RE.test(a) || (b !== undefined && !SLUG_RE.test(b))) return false;
      return (
        await query(
          `SELECT 1 FROM stations st JOIN shop_stations ss ON ss.station_id = st.id JOIN shops s ON s.id = ss.shop_id
            WHERE st.slug = $1 AND ${siteShopCondition("s", "$3")} AND ($2::text IS NULL OR s.genre_slug = $2)`,
          [a, b ?? null, siteId],
        )
      ).length > 0;
    default:
      return true;
  }
}

/** 需要做存在性检查的公开实体路径：[kind, a, b?]，段数不对的交给路由本身处理 */
function entityOf(path: string): [string, string, string | undefined] | null {
  const seg = path.split("/").slice(1);
  const [kind, a, b] = seg;
  const max = kind === "girl" ? 2 : 3;
  if (!["girl", "area", "station"].includes(kind) || seg.length < 2 || seg.length > max || !a) return null;
  return [kind, a, b];
}

async function entityExists(kind: string, a: string, b: string | undefined): Promise<boolean | null> {
  const key = `${kind}/${a}/${b ?? ""}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.ok;
  let ok: boolean;
  try {
    ok = await exists(kind, decodeURIComponent(a), b === undefined ? undefined : decodeURIComponent(b));
  } catch (e) {
    console.error("[proxy] entity check failed", kind, e);
    return null; // 数据库不可用时不挡请求，交给页面处理
  }
  if (cache.size > 5000) cache.clear();
  cache.set(key, { ok, at: Date.now() });
  return ok;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // /ja 前缀を外したパスで旧店舗パス判定（ja 前缀付き旧パスも一跳で新パスへ）
  const stripped =
    pathname === `/${DEFAULT_LOCALE}` ? "/" : pathname.startsWith(`/${DEFAULT_LOCALE}/`) ? pathname.slice(DEFAULT_LOCALE.length + 1) || "/" : pathname;

  // 旧 shop 前缀系 → 根层级新路径へ 301（クエリは引き継ぐ）
  const legacy = legacyShopRedirect(stripped);
  if (legacy) {
    const url = request.nextUrl.clone();
    url.pathname = legacy;
    return NextResponse.redirect(url, 301);
  }

  // /ja、/ja/... → 301 到无前缀
  if (stripped !== pathname) {
    const url = request.nextUrl.clone();
    url.pathname = stripped;
    return NextResponse.redirect(url, 301);
  }

  const { locale, path } = splitLocalePath(pathname);
  // 電話専営モード：予約・会員系の客人URLは電話ガイドへ rewrite（200 でガイド表示、フォームは一切出さない）
  if (PHONE_ONLY_MODE && ["reserve", "reservation", "member"].includes(path.split("/")[1] ?? "")) {
    const url = request.nextUrl.clone();
    url.pathname = `/${DEFAULT_LOCALE}/phone-guide`;
    url.search = "";
    return NextResponse.rewrite(url);
  }
  const entity = entityOf(path);
  // area 別名（miyoshi 等）は shops.area_slug では引けないため、通常の area 検査が false のときだけ別名検査で救う
  if (entity && entity[0] === "area" && (await entityExists(...entity)) === false && (await entityExists("area-alias", entity[1], undefined)) === false) {
    return NextResponse.rewrite(new URL("/_not-found-entity", request.url), { status: 404 });
  }
  if (entity && entity[0] !== "area" && (await entityExists(...entity)) === false) {
    return NextResponse.rewrite(new URL("/_not-found-entity", request.url), { status: 404 });
  }

  const headers = new Headers(request.headers);
  if (locale !== DEFAULT_LOCALE) return NextResponse.next({ request: { headers } });
  const url = request.nextUrl.clone();
  url.pathname = path === "/" ? `/${DEFAULT_LOCALE}` : `/${DEFAULT_LOCALE}${path}`;
  return NextResponse.rewrite(url, { request: { headers } });
}
