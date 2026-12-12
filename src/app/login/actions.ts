"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { endSession, startSession } from "@/lib/auth/session";
import { homePathFor } from "@/server/authz";
import { authenticate, loadUserById, writeAudit } from "@/server/users";
import { clientIp, safeInternalPath } from "@/lib/request-meta";
import { clearHits, isLimited, RATE_LIMITS, recordHit } from "@/server/security/rate-limit";

/** error 为文案键（见 src/i18n/messages/auth.ts），由表单按当前语言显示 */
export type LoginState = { error?: "missing" | "invalid" | "locked" } | undefined;

const LoginSchema = z.object({
  loginId: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
  next: z.string().optional(),
});

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = LoginSchema.safeParse({
    loginId: formData.get("loginId"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) return { error: "missing" };

  // 暴力破解防护：同一登录名 / 同一来源失败过多时，连密码都不校验直接拒绝
  const account = parsed.data.loginId.toLowerCase();
  const ip = await clientIp();
  if ((await isLimited(RATE_LIMITS.loginPerAccount, account)) || (await isLimited(RATE_LIMITS.loginPerClient, ip))) {
    return { error: "locked" };
  }
  const userId = await authenticate(parsed.data.loginId, parsed.data.password);
  if (!userId) {
    await recordHit(RATE_LIMITS.loginPerAccount, account);
    await recordHit(RATE_LIMITS.loginPerClient, ip);
    return { error: "invalid" };
  }
  await clearHits(RATE_LIMITS.loginPerAccount, account);

  const user = await loadUserById(userId);
  if (!user) return { error: "invalid" };
  await startSession(userId);
  await writeAudit({ actorUserId: userId, action: "auth.login" });
  redirect(safeInternalPath(parsed.data.next) ?? homePathFor(user));
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}
