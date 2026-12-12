import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { DRAFT_ERROR_MESSAGES, getDraftContext } from "@/server/guest/booking";
import { privateRobots } from "@/lib/site";
import { BookingWizard } from "./BookingWizard";

export const metadata: Metadata = { title: "ネット予約", robots: privateRobots };

/**
 * 免登录 5 步预约（计划书 §5.1）。①日時 由时间表的 ○ 带入（女孩/フリー・店铺・开始时刻），本页完成 ②〜⑤。
 * URL 只含「店铺＋女孩＋开始时刻」，不含任何个人信息（§10）。
 */
export default function ReservePage({ searchParams }: PageProps<"/reserve">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <Reserve searchParams={searchParams} />
    </Suspense>
  );
}

async function Reserve({ searchParams }: { searchParams: PageProps<"/reserve">["searchParams"] }) {
  const sp = await searchParams;
  await connection();
  const ref = {
    shopSlug: typeof sp.shop === "string" ? sp.shop : "",
    cast: typeof sp.cast === "string" ? sp.cast : "",
    start: typeof sp.start === "string" ? sp.start : "",
  };
  const r = await getDraftContext(ref);
  if (!r.ok) {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-bold">ネット予約</h1>
        <p className="text-sm">{DRAFT_ERROR_MESSAGES[r.error]}</p>
        <p className="text-sm">
          <Link href={ref.shopSlug ? `/shop/${encodeURIComponent(ref.shopSlug)}/schedule` : "/"} className="text-accent underline">
            空き状況に戻る
          </Link>
        </p>
      </div>
    );
  }
  return <BookingWizard draftRef={ref} ctx={r.ctx} idempotencyKey={randomUUID()} />;
}
