"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { withTransaction } from "@/server/db";
import { recomputePendingBacks, validRange } from "@/server/settlement/backs";
import { canReviewBacks, correctBackAccrual, transitionBackReview } from "@/server/settlement/back-reviews";
import { withFlash } from "@/app/admin/shops/[shopId]/flash";

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};

/** 合同补登后重算「未计算」的计提（本部）。结果码 recomputed|n 由画面翻译。 */
export async function recomputeBacksAction(f: FormData): Promise<void> {
  const user = await requireAdmin("/admin/hq/backs");
  if (!canReviewBacks(user)) redirect("/admin");
  const from = s(f, "from");
  const to = s(f, "to");
  const path = `/admin/hq/backs?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  let target: string;
  if (!validRange(from, to)) {
    target = withFlash(path, "err", "range");
  } else {
    try {
      const n = await withTransaction((c) => recomputePendingBacks(c, user, from, to));
      target = withFlash(path, "ok", `recomputed|${n}`);
    } catch (err) {
      console.error("[backs] recompute failed", (err as Error)?.message);
      target = withFlash(path, "err", "UNKNOWN");
    }
  }
  redirect(target);
}

export async function updateBackReviewAction(castId: string, from: string, to: string, f: FormData): Promise<void> {
  const user = await requireAdmin("/admin/hq/backs");
  if (!canReviewBacks(user)) redirect("/admin");
  const path = `/admin/hq/backs?${new URLSearchParams({ cast: castId, from, to })}`;
  let target: string;
  try {
    const id = s(f, "id");
    const step = s(f, "step");
    if (!/^[1-9]\d{0,18}$/.test(id)) throw new Error("invalid id");
    if (step === "correct") {
      const amount = s(f, "amount");
      if (!/^\d{1,10}$/.test(amount)) throw new Error("invalid amount");
      await withTransaction((c) => correctBackAccrual(c, user, id, Number(amount), s(f, "reason")));
    } else if (step === "review" || step === "lock") {
      const revision = s(f, "revision");
      if (!/^[1-9]\d{0,9}$/.test(revision)) throw new Error("invalid revision");
      await withTransaction((c) => transitionBackReview(c, user, id, Number(revision), step));
    } else {
      throw new Error("invalid review step");
    }
    target = withFlash(path, "ok", "review");
  } catch {
    target = withFlash(path, "err", "review");
  }
  redirect(target);
}
