"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { RetentionError, updateRetentionPolicy } from "@/server/ops/retention";

/** 保存期限的修改（仅 hq；数值校验与审计都在 updateRetentionPolicy 里）。结果只经 URL 传码。 */
export async function saveRetentionPolicy(formData: FormData): Promise<void> {
  const user = await requireAdmin("/admin/hq/data");
  const num = (k: string) => {
    const v = String(formData.get(k) ?? "").trim();
    return /^\d{1,5}$/.test(v) ? Number(v) : NaN;
  };
  let code = "ok";
  try {
    await updateRetentionPolicy(user, {
      guestPiiDays: num("guestPiiDays"),
      auditLogDays: num("auditLogDays"),
      lookupFailureDays: num("lookupFailureDays"),
    });
  } catch (err) {
    if (!(err instanceof RetentionError)) throw err;
    code = err.code;
  }
  redirect(code === "ok" ? "/admin/hq/data?ok=saved" : `/admin/hq/data?err=${code}`);
}
