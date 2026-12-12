import { query } from "../db";
import { hasRole, type SessionUser } from "../authz";

/**
 * 本部用审计日志查询（docs/operations.md §3）。只给 hq；只看本法人：
 * 操作者属于本法人、或店铺属于本法人、或系统任务（无操作者、无店铺）。
 * 审计里本来就不放电话等个人信息（号码查看只记「谁、何时、哪一单」），画面原样显示 detail。
 * 查看审计本身不再写审计（避免自我膨胀）；审计导出不在一期范围。
 */

export const canViewAuditLog = (u: SessionUser) => hasRole(u, ["hq"]);

export type AuditFilter = {
  /** YYYY-MM-DD（东京日期，含） */
  from: string;
  /** YYYY-MM-DD（含） */
  to: string;
  /** 前缀匹配，如 "booking." / "content." */
  action?: string;
  shopId?: string;
  actorUserId?: string;
  targetId?: string;
  /** 翻页：上一页最后一条的 id（按 id 倒序） */
  beforeId?: number;
};

export type AuditRow = {
  id: number;
  at: Date;
  action: string;
  actorUserId: string | null;
  actorName: string | null;
  shopId: string | null;
  shopName: string | null;
  shopNameZh: string | null;
  targetType: string | null;
  targetId: string | null;
  detail: Record<string, unknown>;
};

export const AUDIT_PAGE_SIZE = 100;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;

const likePrefix = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m) + "%";

export async function searchAuditLogs(
  viewer: SessionUser,
  f: AuditFilter,
): Promise<{ rows: AuditRow[]; nextBeforeId: number | null } | null> {
  if (!canViewAuditLog(viewer) || !DATE_RE.test(f.from) || !DATE_RE.test(f.to) || f.from > f.to) return null;
  const params: unknown[] = [viewer.corporationId, f.from, f.to];
  const where: string[] = [
    `a.at >= ($2::date)::timestamp AT TIME ZONE 'Asia/Tokyo'`,
    `a.at < ($3::date + 1)::timestamp AT TIME ZONE 'Asia/Tokyo'`,
    `(u.corporation_id = $1 OR s.corporation_id = $1 OR (a.actor_user_id IS NULL AND a.shop_id IS NULL))`,
  ];
  const add = (sql: (n: number) => string, v: unknown) => {
    params.push(v);
    where.push(sql(params.length));
  };
  if (f.action) add((n) => `a.action LIKE $${n}`, likePrefix(f.action.trim().slice(0, 60)));
  if (f.shopId && UUID_RE.test(f.shopId)) add((n) => `a.shop_id = $${n}`, f.shopId);
  if (f.actorUserId && UUID_RE.test(f.actorUserId)) add((n) => `a.actor_user_id = $${n}`, f.actorUserId);
  if (f.targetId?.trim()) add((n) => `a.target_id = $${n}`, f.targetId.trim().slice(0, 64));
  if (f.beforeId && Number.isSafeInteger(f.beforeId)) add((n) => `a.id < $${n}`, f.beforeId);
  params.push(AUDIT_PAGE_SIZE + 1);
  const rows = await query<{
    id: string;
    at: Date;
    action: string;
    actor_user_id: string | null;
    actor_name: string | null;
    shop_id: string | null;
    shop_name: string | null;
    shop_name_zh: string | null;
    target_type: string | null;
    target_id: string | null;
    detail: Record<string, unknown>;
  }>(
    `SELECT a.id, a.at, a.action, a.actor_user_id, u.display_name AS actor_name, a.shop_id, s.name AS shop_name, s.name_zh AS shop_name_zh,
            a.target_type, a.target_id, a.detail
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id
       LEFT JOIN shops s ON s.id = a.shop_id
      WHERE ${where.join(" AND ")}
      ORDER BY a.id DESC
      LIMIT $${params.length}`,
    params,
  );
  const more = rows.length > AUDIT_PAGE_SIZE;
  const page = rows.slice(0, AUDIT_PAGE_SIZE).map((r) => ({
    id: Number(r.id),
    at: r.at,
    action: r.action,
    actorUserId: r.actor_user_id,
    actorName: r.actor_name,
    shopId: r.shop_id,
    shopName: r.shop_name,
    shopNameZh: r.shop_name_zh,
    targetType: r.target_type,
    targetId: r.target_id,
    detail: r.detail,
  }));
  return { rows: page, nextBeforeId: more ? page[page.length - 1].id : null };
}

/** 筛选下拉用：本法人的店铺、店员类账号、出现过的操作种类 */
export async function getAuditFilterOptions(viewer: SessionUser) {
  if (!canViewAuditLog(viewer)) return null;
  const [shops, users, actions] = await Promise.all([
    query<{ id: string; name: string; name_zh: string | null }>(`SELECT id, name, name_zh FROM shops WHERE corporation_id = $1 ORDER BY slug`, [viewer.corporationId]),
    query<{ id: string; display_name: string; login_id: string }>(
      `SELECT id, display_name, login_id FROM users WHERE corporation_id = $1 ORDER BY login_id`,
      [viewer.corporationId],
    ),
    query<{ action: string }>(`SELECT DISTINCT action FROM audit_logs ORDER BY action`),
  ]);
  return {
    shops,
    users: users.map((u) => ({ id: u.id, name: `${u.display_name}（${u.login_id}）` })),
    actions: actions.map((a) => a.action),
  };
}
