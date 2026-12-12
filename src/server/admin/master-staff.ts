import type { PoolClient } from "pg";
import { query, withTransaction } from "../db";
import { hashPassword } from "../password";
import type { Role, SessionUser } from "../authz";
import { isUuid } from "./ledger";
import { MasterError, audit, diff, invalid, isHq } from "./master-common";
import { canEditCast } from "./master-casts";

/**
 * 员工账号与角色（以及女孩的登录账号）。
 *   - 本部：本法人所有账号、所有角色（staff/manager 带店，hq/finance 不带店）。
 *   - 店长：只能管「只在自己管的店当店员」的账号，并且只能授予本店的 staff。
 *   - 女孩账号（users.cast_id）：按 canEditCast（所属店店长或本部），角色固定为 cast。
 *   - 不能改自己的角色、停用自己（防止把自己锁在外面；最后一个本部至少剩操作者本人）。
 * 改密码、停用都会删掉该账号的现有会话。审计不记密码。
 */

export const LOGIN_ID_RE = /^[a-z0-9._-]{3,40}$/;
export const PASSWORD_MIN = 10;
const STAFF_GRANTABLE: readonly Role[] = ["staff", "manager", "hq", "finance"];

export type Grant = { role: Role; shopId: string | null };

type Target = { id: string; corporation_id: string; cast_id: string | null; home_shop_id: string | null; grants: Grant[] };

const managedShops = (u: SessionUser) => u.roles.filter((g) => g.role === "manager").map((g) => g.shopId as string);

/** 能否管理这个账号（改名、改密码、停用、增删角色） */
export function canManageUser(u: SessionUser, t: Target): boolean {
  if (t.corporation_id !== u.corporationId || t.id === u.id) return false;
  if (isHq(u)) return true;
  if (t.cast_id)
    return t.home_shop_id !== null && canEditCast(u, { homeShopId: t.home_shop_id, corporationId: t.corporation_id });
  const mine = managedShops(u);
  return t.grants.length > 0 && t.grants.every((g) => g.role === "staff" && g.shopId !== null && mine.includes(g.shopId));
}

/** 能否授予这个角色 */
export function canGrant(u: SessionUser, g: Grant): boolean {
  if (g.role === "cast") return false;
  if (isHq(u)) return true;
  return g.role === "staff" && g.shopId !== null && managedShops(u).includes(g.shopId);
}

function checkGrant(g: Grant) {
  if (!STAFF_GRANTABLE.includes(g.role)) throw invalid("role");
  const shopScoped = g.role === "staff" || g.role === "manager";
  if (shopScoped !== (g.shopId !== null)) throw invalid("role");
  if (g.shopId !== null && !isUuid(g.shopId)) throw new MasterError("not_found");
}

function checkPassword(pw: string) {
  if (pw.length < PASSWORD_MIN || pw.length > 200) throw invalid("password");
}

function checkLogin(loginId: string, displayName: string) {
  if (!LOGIN_ID_RE.test(loginId)) throw invalid("login_id");
  if (!displayName || displayName.length > 40) throw invalid("display_name");
}

async function assertShopsInCorp(c: PoolClient, u: SessionUser, grants: Grant[]) {
  const ids = [...new Set(grants.map((g) => g.shopId).filter((x): x is string => x !== null))];
  if (!ids.length) return;
  const { rows } = await c.query(`SELECT count(*)::int AS n FROM shops WHERE id = ANY($1::uuid[]) AND corporation_id = $2`, [
    ids,
    u.corporationId,
  ]);
  if (rows[0].n !== ids.length) throw new MasterError("not_found");
}

async function lockUser(
  c: PoolClient,
  u: SessionUser,
  userId: string,
): Promise<Target & { login_id: string; display_name: string; active: boolean }> {
  if (!isUuid(userId)) throw new MasterError("not_found");
  const { rows } = await c.query(
    `SELECT us.id, us.corporation_id, us.cast_id, us.login_id, us.display_name, us.active, c.home_shop_id
       FROM users us LEFT JOIN casts c ON c.id = us.cast_id
      WHERE us.id = $1 AND us.corporation_id = $2 FOR UPDATE OF us`,
    [userId, u.corporationId],
  );
  if (!rows[0]) throw new MasterError("not_found");
  const grants = await c.query<{ role: Role; shop_id: string | null }>(
    `SELECT role, shop_id FROM user_roles WHERE user_id = $1`,
    [userId],
  );
  const t = { ...rows[0], grants: grants.rows.map((g) => ({ role: g.role, shopId: g.shop_id })) };
  if (t.id === u.id) throw new MasterError("self_lock");
  if (!canManageUser(u, t)) throw new MasterError("forbidden");
  return t;
}

/** 审计挂在哪家店：账号在的第一家店（本部账号为 null） */
const auditShop = (t: { grants: Grant[]; home_shop_id?: string | null }) =>
  t.home_shop_id ?? t.grants.find((g) => g.shopId)?.shopId ?? null;

// ───────────────────────── 读取 ─────────────────────────

export type UserRow = {
  id: string;
  login_id: string;
  display_name: string;
  active: boolean;
  created_at: Date;
  grants: { id: string; role: Role; shop_id: string | null }[];
  /** 画面上能否操作这一行 */
  manageable: boolean;
};

async function listUsers(u: SessionUser, where: string, params: unknown[]): Promise<UserRow[]> {
  const rows = await query<Omit<UserRow, "manageable">>(
    `SELECT us.id, us.login_id, us.display_name, us.active, us.created_at,
            coalesce((SELECT json_agg(json_build_object('id', r.id, 'role', r.role, 'shop_id', r.shop_id) ORDER BY r.role)
                        FROM user_roles r WHERE r.user_id = us.id), '[]') AS grants
       FROM users us
      WHERE us.corporation_id = $1 AND us.cast_id IS NULL AND ${where}
      ORDER BY us.active DESC, us.login_id`,
    [u.corporationId, ...params],
  );
  return rows.map((r) => ({
    ...r,
    manageable: canManageUser(u, {
      id: r.id,
      corporation_id: u.corporationId,
      cast_id: null,
      home_shop_id: null,
      grants: r.grants.map((g) => ({ role: g.role, shopId: g.shop_id })),
    }),
  }));
}

/** 在某店有 staff/manager 角色的账号 */
export function listShopUsers(u: SessionUser, shopId: string): Promise<UserRow[]> {
  return listUsers(u, `EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = us.id AND r.shop_id = $2)`, [shopId]);
}

/** 本部・経理账号，以及一个角色都没有的账号（本部画面用） */
export function listCorporateUsers(u: SessionUser): Promise<UserRow[]> {
  if (!isHq(u)) return Promise.resolve([]);
  return listUsers(
    u,
    `(EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = us.id AND r.shop_id IS NULL)
      OR NOT EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = us.id))`,
    [],
  );
}

// ───────────────────────── 写入 ─────────────────────────

export type NewUserInput = { loginId: string; displayName: string; password: string; grants: Grant[] };

/** 新建员工账号（至少一个角色）。返回 user id。 */
export async function createStaffUser(u: SessionUser, input: NewUserInput): Promise<string> {
  checkLogin(input.loginId, input.displayName);
  checkPassword(input.password);
  if (input.grants.length === 0) throw invalid("role");
  for (const g of input.grants) {
    checkGrant(g);
    if (!canGrant(u, g)) throw new MasterError("forbidden");
  }
  const hash = await hashPassword(input.password);
  return withTransaction(async (c) => {
    await assertShopsInCorp(c, u, input.grants);
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO users (corporation_id, login_id, password_hash, display_name) VALUES ($1,$2,$3,$4) RETURNING id`,
      [u.corporationId, input.loginId, hash, input.displayName],
    );
    const id = rows[0].id;
    for (const g of input.grants)
      await c.query(`INSERT INTO user_roles (user_id, role, shop_id) VALUES ($1,$2,$3)`, [id, g.role, g.shopId]);
    await audit(c, u, {
      shopId: auditShop(input),
      action: "master.user_create",
      targetType: "user",
      targetId: id,
      detail: { login_id: input.loginId, grants: input.grants },
    });
    return id;
  });
}

/** 给女孩开登录账号（角色 cast，不带店）。返回 user id。 */
export async function createCastLogin(u: SessionUser, castId: string, loginId: string, password: string): Promise<string> {
  if (!LOGIN_ID_RE.test(loginId)) throw invalid("login_id");
  checkPassword(password);
  if (!isUuid(castId)) throw new MasterError("not_found");
  const hash = await hashPassword(password);
  return withTransaction(async (c) => {
    const { rows: cs } = await c.query(
      `SELECT id, home_shop_id, stage_name FROM casts WHERE id = $1 AND corporation_id = $2 FOR UPDATE`,
      [castId, u.corporationId],
    );
    if (!cs[0]) throw new MasterError("not_found");
    if (!canEditCast(u, { homeShopId: cs[0].home_shop_id, corporationId: u.corporationId })) throw new MasterError("forbidden");
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO users (corporation_id, login_id, password_hash, display_name, cast_id) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [u.corporationId, loginId, hash, cs[0].stage_name, castId],
    );
    await c.query(`INSERT INTO user_roles (user_id, role, shop_id) VALUES ($1, 'cast', NULL)`, [rows[0].id]);
    await audit(c, u, {
      shopId: cs[0].home_shop_id,
      action: "master.cast_login_create",
      targetType: "user",
      targetId: rows[0].id,
      detail: { login_id: loginId, cast_id: castId },
    });
    return rows[0].id;
  });
}

export async function updateUserProfile(u: SessionUser, userId: string, displayName: string): Promise<void> {
  if (!displayName || displayName.length > 40) throw invalid("display_name");
  await withTransaction(async (c) => {
    const t = await lockUser(c, u, userId);
    await c.query(`UPDATE users SET display_name = $1 WHERE id = $2`, [displayName, userId]);
    await audit(c, u, {
      shopId: auditShop(t),
      action: "master.user_update",
      targetType: "user",
      targetId: userId,
      detail: diff(t, { display_name: displayName }),
    });
  });
}

/** 重设密码（管理员设临时密码），并让该账号的所有会话失效 */
export async function resetPassword(u: SessionUser, userId: string, password: string): Promise<void> {
  checkPassword(password);
  const hash = await hashPassword(password);
  await withTransaction(async (c) => {
    const t = await lockUser(c, u, userId);
    await c.query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [hash, userId]);
    await c.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
    await audit(c, u, { shopId: auditShop(t), action: "master.password_reset", targetType: "user", targetId: userId });
  });
}

export async function setUserActive(u: SessionUser, userId: string, active: boolean): Promise<void> {
  await withTransaction(async (c) => {
    const t = await lockUser(c, u, userId);
    await c.query(`UPDATE users SET active = $1 WHERE id = $2`, [active, userId]);
    if (!active) await c.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
    await audit(c, u, {
      shopId: auditShop(t),
      action: active ? "master.user_activate" : "master.user_deactivate",
      targetType: "user",
      targetId: userId,
    });
  });
}

export async function grantRole(u: SessionUser, userId: string, g: Grant): Promise<void> {
  checkGrant(g);
  if (!canGrant(u, g)) throw new MasterError("forbidden");
  await withTransaction(async (c) => {
    const t = await lockUser(c, u, userId);
    if (t.cast_id) throw invalid("role");
    await assertShopsInCorp(c, u, [g]);
    await c.query(`INSERT INTO user_roles (user_id, role, shop_id) VALUES ($1,$2,$3)`, [userId, g.role, g.shopId]);
    await c.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
    await audit(c, u, { shopId: g.shopId, action: "master.role_grant", targetType: "user", targetId: userId, detail: g });
  });
}

/** 撤销角色（按 user_roles.id）。撤销后该账号要重新登录。 */
export async function revokeRole(u: SessionUser, userId: string, grantId: string): Promise<void> {
  if (!isUuid(grantId)) throw new MasterError("not_found");
  await withTransaction(async (c) => {
    const t = await lockUser(c, u, userId);
    const { rows } = await c.query<{ role: Role; shop_id: string | null }>(
      `SELECT role, shop_id FROM user_roles WHERE id = $1 AND user_id = $2`,
      [grantId, userId],
    );
    if (!rows[0]) throw new MasterError("not_found");
    const g = { role: rows[0].role, shopId: rows[0].shop_id };
    if (g.role === "cast" || !canGrant(u, g)) throw new MasterError("forbidden");
    await c.query(`DELETE FROM user_roles WHERE id = $1`, [grantId]);
    await c.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
    await audit(c, u, {
      shopId: g.shopId ?? auditShop(t),
      action: "master.role_revoke",
      targetType: "user",
      targetId: userId,
      detail: g,
    });
  });
}
