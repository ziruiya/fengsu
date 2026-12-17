"use server";

import { notFound, redirect } from "next/navigation";
import { requireSiteShop } from "@/lib/auth/session";
import { isUuid, shopScope } from "@/server/admin/ledger";
import { decideReview, type ReviewStage } from "@/server/guest/reviews";

/** 口コミ審査（店长阶段 / 本部阶段都只处理本站评价）。 */
export async function decideReviewAction(stage: ReviewStage, data: FormData) {
  const id = String(data.get("reviewId") ?? "");
  const decision = data.get("decision");
  if (!isUuid(id) || (decision !== "approve" && decision !== "reject")) notFound();
  const reason = String(data.get("reason") ?? "");
  if (stage === "shop") {
    const { shop, user } = await requireSiteShop(["manager"]);
    const ok = await decideReview(user, stage, id, decision === "approve", reason, shopScope(shop));
    redirect(`/admin/review?reviewSaved=${Number(ok)}#booking-reviews`);
  }
  if (stage !== "hq") notFound();
  const { shop, user } = await requireSiteShop(["hq"], "/admin/reviews");
  const ok = await decideReview(user, stage, id, decision === "approve", reason, shopScope(shop));
  redirect(`/admin/reviews?reviewSaved=${Number(ok)}`);
}
