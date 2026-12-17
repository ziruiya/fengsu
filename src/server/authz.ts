/**
 * 角色判定的纯函数（不读 cookie、不碰框架），便于单测。
 * 规则来源：施工计划书第 4 节；单店化 B-2（2026-12-17）起角色为单店全局：
 * user_roles.shop_id 不再参与授权判定（DB 列保留，C 档删除），
 * staff/manager/hq/finance 只按角色本身判定，法人隔离仍在。
 */

export type Role = "cast" | "staff" | "manager" | "hq" | "finance";

export type RoleGrant = { role: Role };

export type SessionUser = {
  id: string;
  corporationId: string;
  displayName: string;
  castId: string | null;
  roles: RoleGrant[];
};

export const CUSTOMER_ROLES: readonly Role[] = ["staff", "manager", "hq"];
export const ADMIN_ROLES: readonly Role[] = ["staff", "manager", "hq", "finance"];

export function hasRole(user: SessionUser, roles: readonly Role[]): boolean {
  return user.roles.some((g) => roles.includes(g.role));
}

export function canUseAdmin(user: SessionUser): boolean {
  return hasRole(user, ADMIN_ROLES);
}

export function canUseCastPortal(user: SessionUser): boolean {
  return user.castId !== null && hasRole(user, ["cast"]);
}

/**
 * 能否以 allowed 中任一角色操作本站店铺。
 * 单店化后不再按店铺授权：只看角色 + 法人一致（别法人的账号一律不可）。
 */
export function canAccessSiteShop(
  user: SessionUser,
  shop: { corporationId: string },
  allowed: readonly Role[] = ADMIN_ROLES,
): boolean {
  return shop.corporationId === user.corporationId && hasRole(user, allowed);
}

/** 登录后落地页 */
export function homePathFor(user: SessionUser): string {
  if (canUseAdmin(user)) return "/admin";
  if (canUseCastPortal(user)) return "/cast";
  return "/";
}

/** 电话号码默认遮盖：090-1234-5678 → 090-****-5678 */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `${digits.slice(0, 3)}-****-${digits.slice(-4)}`;
}
