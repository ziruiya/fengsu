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

type Props = PageProps<"/[lang]/reserve/complete">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  return { title: guestMessages[locale].complete.title, robots: privateRobots };
}

/** 提交后的仮予約受理页：凭本机 cookie 里最新的凭证显示（计划书 §5.1 ⑤ 提交后显示项） */
export default async function CompletePage({ params }: Props) {
  const locale = await localeOf(params);
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">{guestMessages[locale].layout.loading}</p>}>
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
      <p className="text-sm">
        {t.none}
        <Link href={lookupHref} className="text-accent underline">
          {t.lookupByNo}
        </Link>
      </p>
    );
  }
  const v = latest;
  return (
    <div className="space-y-4" data-booking-done>
      <h1 className="text-xl font-bold">{t.title}</h1>
      <div className="rounded border-2 border-accent p-4 text-sm">
        <p className="text-gray-600">{t.bookingNo}</p>
        <p className="text-2xl font-bold tracking-wider" data-booking-ref>
          {v.bookingRef}
        </p>
        <p className="mt-1 text-xs text-gray-600">{t.keepNote}</p>
      </div>
      <dl className="grid grid-cols-[7em_1fr] gap-y-1 text-sm">
        <dt className="text-gray-600">{t.status}</dt>
        <dd>{v.statusLabel}</dd>
        <dt className="text-gray-600">{t.booking}</dt>
        <dd>
          {formatSlotLabel(v.startsAt, v.shop.dayCutoffHour, locale)}〜／{v.shop.name}／{v.castName ?? m.reserve.freeShort}
        </dd>
        <dt className="text-gray-600">{m.reserve.total}</dt>
        <dd>{commonMessages[locale].yen(v.totalYen)}</dd>
        {v.holdExpiresAt && (
          <>
            <dt className="text-gray-600">{t.deadline}</dt>
            <dd>{t.until(formatSlotLabel(v.holdExpiresAt, v.shop.dayCutoffHour, locale))}</dd>
          </>
        )}
        <dt className="text-gray-600">{t.shopPhone}</dt>
        <dd>{v.shop.phone}</dd>
      </dl>
      <div className="rounded bg-gray-50 p-3 text-xs leading-relaxed">{t.notice(v.shop.phone)}</div>
      <p className="text-sm">
        <Link href={lookupHref} className="text-accent underline">
          {t.toLookup}
        </Link>
      </p>
    </div>
  );
}
