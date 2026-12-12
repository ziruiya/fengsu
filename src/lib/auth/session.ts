import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import {
  canAccessShop,
  canUseAdmin,
  canUseCastPortal,
  type Role,
  type SessionUser,
  ADMIN_ROLES,
} from "@/server/authz";
import { createSession, deleteSession, loadUserBySessionToken } from "@/server/users";
import { getShopById, type ShopRow } from "@/server/shops";

/**
 * 数据访问层（DAL）：所有需要身份的页面/动作都从这里取用户并鉴权。
 * 不依赖 layout 拦截——每个页面、每个 Server Action 自己调用 require*。
 */

export const SESSION_COOKIE = "fs_session";

export async function startSession(userId: string): Promise<void> {
  const { token, expiresAt } = await createSession(userId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(token);
  jar.delete(SESSION_COOKIE);
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return loadUserBySessionToken(token);
}

export async function requireUser(next: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

export async function requireAdmin(next = "/admin"): Promise<SessionUser> {
  const user = await requireUser(next);
  if (!canUseAdmin(user)) notFound();
  return user;
}

export async function requireCast(next = "/cast"): Promise<SessionUser & { castPersonId: string }> {
  const user = await requireUser(next);
  if (!canUseCastPortal(user) || !user.castPersonId) notFound();
  return user as SessionUser & { castPersonId: string };
}

/** 无权访问的店一律 404，不暴露该店是否存在 */
export async function requireShopAccess(
  shopId: string,
  allowed: readonly Role[] = ADMIN_ROLES,
): Promise<{ user: SessionUser; shop: ShopRow }> {
  const user = await requireAdmin(`/admin/shops/${shopId}`);
  if (!/^[0-9a-f-]{36}$/i.test(shopId)) notFound();
  const shop = await getShopById(shopId);
  if (!shop || !canAccessShop(user, { id: shop.id, corporationId: shop.corporation_id }, allowed)) notFound();
  return { user, shop };
}
