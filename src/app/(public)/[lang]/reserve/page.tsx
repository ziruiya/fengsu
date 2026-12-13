import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { guestCouponHolder } from "@/server/guest/coupon-credential";
import { listHeldCoupons } from "@/server/pricing/coupons";
import { getPool } from "@/server/db";
import { getCurrentMember } from "@/lib/auth/member-session";
import { memberRedemption } from "@/server/members";
import { getDraftContext } from "@/server/guest/booking";
import { localeOf } from "@/server/guest/locale";
import { privateRobots } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { Loading } from "@/components/guest/ui";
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
    <Suspense fallback={<Loading />}>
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
  const [r, member] = await Promise.all([getDraftContext(ref, new Date(), locale), getCurrentMember()]);
  const m = guestMessages[locale];
  if (!r.ok) {
    return (
      <div className="space-y-4">
        <h1 className="pt-1 text-2xl font-bold">{m.reserve.title}</h1>
        <p className="g-alert">{m.errors.draft[r.error]}</p>
        <p>
          <Link
            href={localizedPath(ref.shopSlug ? `/shop/${encodeURIComponent(ref.shopSlug)}/schedule` : "/", locale)}
            className="g-btn g-btn-primary w-full"
          >
            {m.reserve.backToTimetable}
          </Link>
        </p>
      </div>
    );
  }
  const [redemption, heldCoupons] = await Promise.all([
    memberRedemption(member, r.ctx.shop.id),
    guestCouponHolder(r.ctx.shop.id, member).then((holder) => listHeldCoupons(getPool(), r.ctx.shop.id, holder, new Date())),
  ]);
  return <BookingWizard draftRef={ref} ctx={r.ctx} idempotencyKey={randomUUID()} locale={locale} heldCoupons={heldCoupons}
    initialContact={member ? { phone: member.phone, name: member.name } : undefined} redemption={redemption} />;
}
