import { cookies } from "next/headers";
import { confirmAge } from "@/app/age-actions";
import { AGE_COOKIE } from "@/lib/age";
import { AgeGateDialog } from "./AgeGateDialog";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";

/**
 * 年龄确认拦截（计划书 5.1 / 14.1.7）：
 * - 正文始终由服务端渲染在 HTML 里（爬虫与真人拿到同一份 HTML，不做 cloaking）；
 * - 未确认的真人看到全屏遮罩，必须点 ENTER 才能操作；
 * - 18 岁未满禁止的标示同时出现在页脚，落地页也含该标示。
 */
export async function AgeGate({ locale }: { locale: Locale }) {
  const t = guestMessages[locale].ageGate;
  const confirmed = (await cookies()).get(AGE_COOKIE)?.value === "1";
  if (confirmed) return null;
  return (
    <AgeGateDialog labelledBy="age-gate-title">
      <div className="w-full max-w-sm space-y-5 text-center">
        <h2 id="age-gate-title" className="text-xl font-bold">
          {t.title}
        </h2>
        <p className="text-sm leading-relaxed">
          {t.body1}
          <br />
          {t.body2}
        </p>
        <div className="flex gap-3">
          <form action={confirmAge} className="flex-1">
            <button type="submit" autoFocus className="w-full rounded bg-accent py-3 font-bold">
              {t.enter}
            </button>
          </form>
          <a href="https://www.google.co.jp/" className="flex-1 rounded border border-white/60 py-3">
            {t.exit}
          </a>
        </div>
      </div>
    </AgeGateDialog>
  );
}
