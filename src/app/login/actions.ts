"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { endSession, startSession } from "@/lib/auth/session";
import { homePathFor } from "@/server/authz";
import { authenticate, loadUserById, writeAudit } from "@/server/users";

/** error 为文案键（见 src/i18n/messages/auth.ts），由表单按当前语言显示 */
export type LoginState = { error?: "missing" | "invalid" } | undefined;

const LoginSchema = z.object({
  loginId: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
  next: z.string().optional(),
});

/** 只允许站内相对路径，防开放重定向 */
function safeNext(next: string | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null;
  return next;
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = LoginSchema.safeParse({
    loginId: formData.get("loginId"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) return { error: "missing" };

  const userId = await authenticate(parsed.data.loginId, parsed.data.password);
  if (!userId) return { error: "invalid" };

  const user = await loadUserById(userId);
  if (!user) return { error: "invalid" };
  await startSession(userId);
  await writeAudit({ actorUserId: userId, action: "auth.login" });
  redirect(safeNext(parsed.data.next) ?? homePathFor(user));
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}
