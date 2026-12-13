/**
 * 角色与店铺范围的纯函数（不读 cookie、不碰框架），便于单测。
 * 规则来源：施工计划书第 4 节。
 */

export type Role = "cast" | "staff" | "manager" | "hq" | "finance";

export type RoleGrant = { role: Role; shopId: string | null };

export type SessionUser = {
  id: string;
  corporationId: string;
  displayName: string;
  castId: string | null;
  roles: RoleGrant[];
};

export const CUSTOMER_ROLES: readonly Role[] = ["staff", "manager", "hq"];
export const ADMIN_ROLES: readonly Role[] = ["staff", "manager", "hq", "finance"];
export const SHOP_SCOPED_ROLES: readonly Role[] = ["staff", "manager"];
export const CORP_SCOPED_ROLES: readonly Role[] = ["hq", "finance"];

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
 * 能否以 allowed 中任一角色访问某店。
 * staff/manager 只限被授权的那家店；hq/finance 限本法人全部店铺。
 */
export function canAccessShop(
  user: SessionUser,
  shop: { id: string; corporationId: string },
  allowed: readonly Role[] = ADMIN_ROLES,
): boolean {
  if (shop.corporationId !== user.corporationId) return false;
  return user.roles.some((g) => {
    if (!allowed.includes(g.role)) return false;
    if (SHOP_SCOPED_ROLES.includes(g.role)) return g.shopId === shop.id;
    if (CORP_SCOPED_ROLES.includes(g.role)) return true;
    return false;
  });
}

/** 店铺角色的授权店铺，用于按所属店和勤務店同时限制报酬明细。 */
export function backDetailShopIds(user: SessionUser): string[] {
  return user.roles.flatMap((g) => SHOP_SCOPED_ROLES.includes(g.role) && g.shopId !== null ? [g.shopId] : []);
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
