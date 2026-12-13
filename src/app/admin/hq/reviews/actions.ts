"use server";

import { notFound, redirect } from "next/navigation";
import { requireAdmin, requireShopAccess } from "@/lib/auth/session";
import { hasRole } from "@/server/authz";
import { isUuid, shopScope } from "@/server/admin/ledger";
import { decideReview, type ReviewStage } from "@/server/guest/reviews";

export async function decideReviewAction(stage: ReviewStage, shopId: string | null, data: FormData) {
  const id = String(data.get("reviewId") ?? "");
  const decision = data.get("decision");
  if (!isUuid(id) || (decision !== "approve" && decision !== "reject")) notFound();
  const reason = String(data.get("reason") ?? "");
  if (stage === "shop" && shopId) {
    const { shop, user } = await requireShopAccess(shopId, ["manager"]);
    const ok = await decideReview(user, stage, id, decision === "approve", reason, shopScope(shop));
    redirect(`/admin/shops/${shop.id}/review?reviewSaved=${Number(ok)}#booking-reviews`);
  }
  if (stage !== "hq") notFound();
  const user = await requireAdmin("/admin/hq/reviews");
  if (!hasRole(user, ["hq"])) notFound();
  const ok = await decideReview(user, stage, id, decision === "approve", reason);
  redirect(`/admin/hq/reviews?reviewSaved=${Number(ok)}`);
}
