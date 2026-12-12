import "server-only";
import { cookies } from "next/headers";

/**
 * 本机保存的免登录凭证（预约成功时发放的随机令牌，库里只存哈希）。
 * 会话 cookie（关闭浏览器即失效，防共用设备泄露），httpOnly，最多保留最近 5 件。
 */
const COOKIE = "fs_guest_bk";
const MAX = 5;

export async function readGuestTokens(): Promise<string[]> {
  const raw = (await cookies()).get(COOKIE)?.value ?? "";
  return raw.split(".").filter((t) => /^[A-Za-z0-9_-]{20,64}$/.test(t)).slice(0, MAX);
}

export async function rememberGuestToken(token: string): Promise<void> {
  const tokens = [token, ...(await readGuestTokens()).filter((t) => t !== token)].slice(0, MAX);
  (await cookies()).set(COOKIE, tokens.join("."), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}
