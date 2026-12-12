"use server";

import { cookies } from "next/headers";
import { AGE_COOKIE } from "@/lib/age";

/** 年龄确认 ENTER：只记一个会话 cookie（关闭浏览器后需重新确认）。 */
export async function confirmAge(): Promise<void> {
  (await cookies()).set(AGE_COOKIE, "1", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}
