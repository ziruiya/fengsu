import { listWaitlistTasks, waitlistTaskVersion } from "@/server/guest/waitlist";
import { getCurrentUser } from "@/lib/auth/session";
import { getShopById } from "@/server/shops";
import { canAccessShop } from "@/server/authz";
import { getLedgerFeed, isUuid, shopScope, sweepExpiredHolds } from "@/server/admin/ledger";

/** 台账新单提醒的轮询接口。与页面同样的店铺授权；无权一律 404。响应不含电话等个人信息。 */
export async function GET(request: Request, ctx: RouteContext<"/admin/shops/[shopId]/ledger/feed">) {
  const { shopId } = await ctx.params;
  const user = await getCurrentUser();
  if (!user || !isUuid(shopId)) return new Response(null, { status: 404 });
  const shop = await getShopById(shopId);
  if (!shop || !canAccessShop(user, { id: shop.id, corporationId: shop.corporation_id })) {
    return new Response(null, { status: 404 });
  }
  await sweepExpiredHolds();
  const raw = new URL(request.url).searchParams.get("since");
  const since = raw && /^\d{1,18}$/.test(raw) ? Number(raw) : null;
  const scope = shopScope(shop);
  const [feed, tasks] = await Promise.all([getLedgerFeed(user, scope, since), listWaitlistTasks(user, scope)]);
  return Response.json({ ...feed, waitlistVersion: waitlistTaskVersion(tasks) }, { headers: { "Cache-Control": "no-store" } });
}
