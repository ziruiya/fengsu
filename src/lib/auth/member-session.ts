import "server-only";
import { cookies } from "next/headers";
import { createMemberSession, deleteMemberSession, loadMemberByToken } from "@/server/members";

const MEMBER_COOKIE = "fs_member_session";

export async function startMemberSession(memberId: string) {
  const { token, expiresAt } = await createMemberSession(memberId);
  const jar = await cookies();
  const oldToken = jar.get(MEMBER_COOKIE)?.value;
  if (oldToken) await deleteMemberSession(oldToken);
  jar.set(MEMBER_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function endMemberSession() {
  const jar = await cookies();
  const token = jar.get(MEMBER_COOKIE)?.value;
  if (token) await deleteMemberSession(token);
  jar.delete(MEMBER_COOKIE);
}

export async function getCurrentMember() {
  const token = (await cookies()).get(MEMBER_COOKIE)?.value;
  return token ? loadMemberByToken(token) : null;
}
