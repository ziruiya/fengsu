"use server";

import { redirect } from "next/navigation";
import { requireShopAccess } from "@/lib/auth/session";
import { isUuid } from "@/server/admin/ledger";
import { approveSubmission, ContentError, rejectSubmission, takeDownSubmission } from "@/server/content/submissions";
import { withFlash } from "../flash";

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};

/**
 * 掲載審査の操作。审核权限（所属店店长或本部）与状态迁移都在 src/server/content/submissions.ts 和 0007 的守卫触发器里，
 * 这里只做入口鉴权，结果以码回跳（文案见 messages/admin.ts 的 ok.sub_* / err.content）。
 */
async function run(
  f: FormData,
  okCode: string,
  op: (user: Parameters<typeof approveSubmission>[0], id: string) => Promise<void>,
) {
  const { user, shop } = await requireShopAccess(s(f, "shopId"), ["manager", "hq"]);
  const id = s(f, "submissionId");
  const path = `/admin/shops/${shop.id}/review`;
  let target: string;
  try {
    if (!isUuid(id)) throw new ContentError("not_found");
    await op(user, id);
    target = withFlash(path, "ok", okCode);
  } catch (err) {
    if (!(err instanceof ContentError)) throw err;
    target = withFlash(path, "err", `content.${err.code}`);
  }
  redirect(target);
}

export async function approveSubmissionAction(f: FormData) {
  await run(f, "sub_approved", (u, id) => approveSubmission(u, id));
}

export async function rejectSubmissionAction(f: FormData) {
  await run(f, "sub_rejected", (u, id) => rejectSubmission(u, id, s(f, "reason")));
}

export async function takeDownSubmissionAction(f: FormData) {
  await run(f, "sub_taken_down", (u, id) => takeDownSubmission(u, id, s(f, "reason")));
}
