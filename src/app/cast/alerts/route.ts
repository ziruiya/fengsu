import { getCurrentUser } from "@/lib/auth/session";
import { canUseCastPortal } from "@/server/authz";
import { getMyAlertState } from "@/server/cast/portal";

/**
 * 女孩端应用内提醒的轮询接口（CastPwa 每分钟调一次）。只回本人的任务 id/时刻与待回答的応援班次，
 * 不含客人信息；未登录或非女孩一律 404。Service Worker 不缓存本接口。
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !canUseCastPortal(user) || !user.castId) return new Response(null, { status: 404 });
  const state = await getMyAlertState(user.castId);
  return Response.json(state, { headers: { "Cache-Control": "private, no-store" } });
}
