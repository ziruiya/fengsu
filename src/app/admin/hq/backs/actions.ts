"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { withTransaction } from "@/server/db";
import { canViewBacks, recomputePendingBacks, validRange } from "@/server/settlement/backs";
import { withFlash } from "@/app/admin/shops/[shopId]/flash";

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};

/** 合同补登后重算「未计算」的计提（本部/经理）。结果码 recomputed|n 由画面翻译。 */
export async function recomputeBacksAction(f: FormData): Promise<void> {
  const user = await requireAdmin("/admin/hq/backs");
  if (!canViewBacks(user)) redirect("/admin");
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
