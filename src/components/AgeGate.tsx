import { cookies } from "next/headers";
import { confirmAge } from "@/app/age-actions";
import { AGE_COOKIE } from "@/lib/age";

/**
 * 年龄确认拦截（计划书 5.1 / 14.1.7）：
 * - 正文始终由服务端渲染在 HTML 里（爬虫与真人拿到同一份 HTML，不做 cloaking）；
 * - 未确认的真人看到全屏遮罩，必须点 ENTER 才能操作；
 * - 18 岁未满禁止的标示同时出现在页脚，落地页也含该标示。
 */
export async function AgeGate() {
  const confirmed = (await cookies()).get(AGE_COOKIE)?.value === "1";
  if (confirmed) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-gate-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-6 text-white"
    >
      <div className="w-full max-w-sm space-y-5 text-center">
        <h2 id="age-gate-title" className="text-xl font-bold">
          年齢確認
        </h2>
        <p className="text-sm leading-relaxed">
          当サイトは18歳以上の方を対象としています。
          <br />
          18歳未満（高校生を含む）の方のご利用は固くお断りいたします。
        </p>
        <div className="flex gap-3">
          <form action={confirmAge} className="flex-1">
            <button type="submit" className="w-full rounded bg-accent py-3 font-bold">
              ENTER（18歳以上）
            </button>
          </form>
          <a href="https://www.google.co.jp/" className="flex-1 rounded border border-white/60 py-3">
            EXIT
          </a>
        </div>
      </div>
    </div>
  );
}
