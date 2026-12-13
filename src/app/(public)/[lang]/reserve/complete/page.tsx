import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { listBookingsByTokens } from "@/server/guest/booking";
import { localeOf } from "@/server/guest/locale";
import { readGuestTokens } from "@/lib/guest-cookie";
import { privateRobots } from "@/lib/site";
import { formatSlotLabel } from "@/lib/guest-booking";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { commonMessages } from "@/i18n/messages/common";
import { guestMessages } from "@/i18n/messages/guest";
import { Loading } from "@/components/guest/ui";

type Props = PageProps<"/[lang]/reserve/complete">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  return { title: guestMessages[locale].complete.title, robots: privateRobots };
}

/** 提交后的仮予約受理页：凭本机 cookie 里最新的凭证显示（计划书 §5.1 ⑤ 提交后显示项） */
export default async function CompletePage({ params }: Props) {
  const locale = await localeOf(params);
  return (
    <Suspense fallback={<Loading />}>
      <Complete locale={locale} />
    </Suspense>
  );
}

async function Complete({ locale }: { locale: Locale }) {
  await connection();
  const [latest] = await listBookingsByTokens((await readGuestTokens()).slice(0, 1), locale);
  const m = guestMessages[locale];
  const t = m.complete;
  const lookupHref = localizedPath("/reservation", locale);
  if (!latest) {
    return (
      <p className="g-info">
        {t.none}
        <Link href={lookupHref} className="g-link">
          {t.lookupByNo}
        </Link>
      </p>
    );
  }
  const v = latest;
  return (
    <div className="space-y-6" data-booking-done>
      <h1 className="pt-1 text-2xl font-bold">{t.title}</h1>
      <div className="relative overflow-hidden rounded-xl bg-ink p-5 text-center text-white">
        <span className="pointer-events-none absolute inset-2 rounded-lg border border-gold/40" aria-hidden="true" />
        <p className="text-xs text-white/70">{t.bookingNo}</p>
        <p className="mt-1 text-4xl font-bold tracking-[0.12em] tabular-nums" data-booking-ref>
          {v.bookingRef}
        </p>
        <p className="mt-2 text-xs text-white/70">{t.keepNote}</p>
      </div>
      <dl className="g-dl tabular-nums">
        <dt>{t.status}</dt>
        <dd>{v.statusLabel}</dd>
        <dt>{t.booking}</dt>
        <dd>
          {formatSlotLabel(v.startsAt, v.shop.dayCutoffHour, locale)}〜／{v.shop.name}／{v.castName ?? m.reserve.freeShort}
        </dd>
        {v.areaName && (
          <>
            <dt>{m.reserve.areaShort}</dt>
            <dd>{v.areaName}</dd>
          </>
        )}
        <dt>{m.reserve.total}</dt>
        <dd>{commonMessages[locale].yen(v.totalYen)}</dd>
        {v.holdExpiresAt && (
          <>
            <dt>{t.deadline}</dt>
            <dd>{t.until(formatSlotLabel(v.holdExpiresAt, v.shop.dayCutoffHour, locale))}</dd>
          </>
        )}
        <dt>{t.shopPhone}</dt>
        <dd>{v.shop.phone}</dd>
      </dl>
      <div className="g-info text-xs leading-relaxed">{t.notice(v.shop.phone)}</div>
      <p className="text-sm">
        <Link href={lookupHref} className="g-link">
          {t.toLookup}
        </Link>
      </p>
    </div>
  );
}
