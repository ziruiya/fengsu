import { createHash, randomBytes } from "node:crypto";
import { query } from "./db";
import { verifyPassword } from "./password";
import { CORP_SCOPED_ROLES, type Role, type SessionUser } from "./authz";
import type { ShopRow } from "./shops";

export const SESSION_TTL_HOURS = 12;

export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

/** 校验登录名+密码，成功返回 user id。失败统一返回 null（不区分「无此用户」与「密码错」）。 */
export async function authenticate(loginId: string, password: string): Promise<string | null> {
  const [u] = await query<{ id: string; password_hash: string }>(
    `SELECT id, password_hash FROM users WHERE login_id = $1 AND active`,
    [loginId],
  );
  // 用户不存在时也跑一次哈希，避免时间侧信道
  const ok = await verifyPassword(password, u?.password_hash ?? "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
  return u && ok ? u.id : null;
}

/** 建会话，返回原始令牌（只放进 cookie；库里只存哈希） */
export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000);
  await query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`, [
    hashToken(token),
    userId,
    expiresAt,
  ]);
  return { token, expiresAt };
}

export async function deleteSession(token: string): Promise<void> {
  await query(`DELETE FROM sessions WHERE token_hash = $1`, [hashToken(token)]);
}

export async function loadUserById(userId: string): Promise<SessionUser | null> {
  const [u] = await query<{
    id: string;
    corporation_id: string;
    display_name: string;
    cast_person_id: string | null;
  }>(`SELECT id, corporation_id, display_name, cast_person_id FROM users WHERE id = $1 AND active`, [userId]);
  if (!u) return null;
  const roles = await query<{ role: Role; shop_id: string | null }>(
    `SELECT role, shop_id FROM user_roles WHERE user_id = $1`,
    [userId],
  );
  return {
    id: u.id,
    corporationId: u.corporation_id,
    displayName: u.display_name,
    castPersonId: u.cast_person_id,
    roles: roles.map((r) => ({ role: r.role, shopId: r.shop_id })),
  };
}

/** 令牌 → 用户（过期会话视为无效）。数据库时间判定过期。 */
export async function loadUserBySessionToken(token: string): Promise<SessionUser | null> {
  const [s] = await query<{ user_id: string }>(
    `SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()`,
    [hashToken(token)],
  );
  return s ? loadUserById(s.user_id) : null;
}

/** 该用户在管理端可见的店铺（staff/manager=被授权的店；hq/finance=本法人全部店） */
export async function listAccessibleShops(user: SessionUser): Promise<Pick<ShopRow, "id" | "slug" | "name" | "corporation_id">[]> {
  const corpWide = user.roles.some((g) => CORP_SCOPED_ROLES.includes(g.role));
  const shopIds = user.roles.filter((g) => g.shopId).map((g) => g.shopId as string);
  return query(
    `SELECT id, slug, name, corporation_id FROM shops
      WHERE corporation_id = $1 AND ($2::boolean OR id = ANY($3::uuid[]))
      ORDER BY slug`,
    [user.corporationId, corpWide, shopIds],
  );
}

export async function writeAudit(entry: {
  actorUserId: string | null;
  shopId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  detail?: Record<string, unknown>;
}): Promise<void> {
  await query(
    `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      entry.actorUserId,
      entry.shopId ?? null,
      entry.action,
      entry.targetType ?? null,
      entry.targetId ?? null,
      JSON.stringify(entry.detail ?? {}),
    ],
  );
}
