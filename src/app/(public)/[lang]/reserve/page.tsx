import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { getDraftContext } from "@/server/guest/booking";
import { localeOf } from "@/server/guest/locale";
import { privateRobots } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { BookingWizard } from "./BookingWizard";

type Props = PageProps<"/[lang]/reserve">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  return { title: guestMessages[locale].reserve.title, robots: privateRobots };
}

/**
 * 免登录 5 步预约（计划书 §5.1）。①日時 由时间表的 ○ 带入（女孩/フリー・店铺・开始时刻），本页完成 ②〜⑤。
 * URL 只含「店铺＋女孩＋开始时刻」，不含任何个人信息（§10）。
 */
export default async function ReservePage({ params, searchParams }: Props) {
  const locale = await localeOf(params);
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">{guestMessages[locale].layout.loading}</p>}>
      <Reserve searchParams={searchParams} locale={locale} />
    </Suspense>
  );
}

async function Reserve({ searchParams, locale }: { searchParams: Props["searchParams"]; locale: Locale }) {
  const sp = await searchParams;
  await connection();
  const ref = {
    shopSlug: typeof sp.shop === "string" ? sp.shop : "",
    cast: typeof sp.cast === "string" ? sp.cast : "",
    start: typeof sp.start === "string" ? sp.start : "",
  };
  const r = await getDraftContext(ref, new Date(), locale);
  const m = guestMessages[locale];
  if (!r.ok) {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-bold">{m.reserve.title}</h1>
        <p className="text-sm">{m.errors.draft[r.error]}</p>
        <p className="text-sm">
          <Link
            href={localizedPath(ref.shopSlug ? `/shop/${encodeURIComponent(ref.shopSlug)}/schedule` : "/", locale)}
            className="text-accent underline"
          >
            {m.reserve.backToTimetable}
          </Link>
        </p>
      </div>
    );
  }
  return <BookingWizard draftRef={ref} ctx={r.ctx} idempotencyKey={randomUUID()} locale={locale} />;
}
