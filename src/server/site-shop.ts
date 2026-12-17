/**
 * 一店一站（计划书 §0.2，2026-12-13 客户要求）：一个网站只展示一家店，客人看不到其他分店。
 *
 * 环境变量 SITE_SHOP_SLUG 指定本站的店铺 slug：
 * - 未设定：保持原来的多店行为（开发环境与既有测试用）。
 * - 已设定：客人端所有「店铺公开」判定都追加「且是本站店铺」。其他店的店铺页、エリア/駅着陆页、出勤、
 *   日记、sitemap 一律不出；女孩只出「所属本店」或「近 30 天内在本店有确认出勤」的人，
 *   且她的个人页只显示本店的出勤、不显示其他店。
 *
 * 管理端自单店化 B-2 起同样只认本站店铺（解析见 shops.ts getSiteShop）。这里只拼 SQL 片段：slug 先过严格白名单再内联，别名也过白名单，
 * 所以不会引入注入；调用方原有的参数编号不用改。
 */

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;
const ALIAS_RE = /^[a-z_][a-z0-9_]{0,30}$/;

/** 本站店铺 slug；未设定返回 null。值不合法直接报错（配置错误应在启动时暴露，不许静默变成多店站）。 */
export function siteShopSlug(): string | null {
  const raw = process.env.SITE_SHOP_SLUG?.trim();
  if (!raw) return null;
  if (!SLUG_RE.test(raw)) throw new Error(`SITE_SHOP_SLUG 不合法：只允许小写英数字和连字符（当前值长度 ${raw.length}）`);
  return raw;
}

export function isSingleShopSite(): boolean {
  return siteShopSlug() !== null;
}

function alias(a: string): string {
  if (!ALIAS_RE.test(a)) throw new Error(`invalid SQL alias: ${a}`);
  return a;
}

/** 某个 shops 别名在客人端可见的条件（替代原来的 `s.is_public`）。 */
export function publicShopSql(shopAlias = "s"): string {
  const s = alias(shopAlias);
  const slug = siteShopSlug();
  return slug ? `(${s}.is_public AND ${s}.slug = '${slug}')` : `${s}.is_public`;
}

/**
 * 女孩在客人端可见的「店铺侧」条件（调用方仍自己写 c.status = 'active' AND c.profile_public）。
 * homeShopAlias 是 JOIN 到 c.home_shop_id 的 shops 别名。
 * 单店站点：所属店是本店；或所属店公开且近 30 天内在本店有确认出勤的女孩。
 */
export function publicCastSql(castAlias = "c", homeShopAlias = "s"): string {
  const c = alias(castAlias);
  const s = alias(homeShopAlias);
  const slug = siteShopSlug();
  if (!slug) return `${s}.is_public`;
  return `(${s}.is_public AND (${s}.slug = '${slug}' OR EXISTS (
      SELECT 1 FROM shifts _ss_sh JOIN shops _ss_s ON _ss_s.id = _ss_sh.shop_id
       WHERE _ss_sh.cast_id = ${c}.id AND _ss_sh.status = 'confirmed' AND _ss_s.is_public AND _ss_s.slug = '${slug}'
         AND upper(_ss_sh.period) > now() - interval '30 days')))`;
}

/** 面包屑/页脚指向「/」的文字：多店站是「店舗一覧」，一店一站是「トップ」（不提示还有别的店）。 */
export function homeNavLabel(nav: { shops: string; top: string }): string {
  return isSingleShopSite() ? nav.top : nav.shops;
}
