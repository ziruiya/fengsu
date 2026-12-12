import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { listBookingsByTokens } from "@/server/guest/booking";
import { localeOf } from "@/server/guest/locale";
import { readGuestTokens } from "@/lib/guest-cookie";
import { privateRobots } from "@/lib/site";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";
import { LookupForm, OwnBooking } from "./LookupForms";

type Props = PageProps<"/[lang]/reservation">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  return { title: guestMessages[locale].lookup.title, robots: privateRobots };
}

/** 免登录查询/取消（计划书 §4、§10）：本机刚预约的直接列出；其他设备凭「予約番号＋電話番号下4桁」。 */
export default async function ReservationPage({ params }: Props) {
  const locale = await localeOf(params);
  const t = guestMessages[locale].lookup;
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">{t.title}</h1>
      <Suspense fallback={null}>
        <OwnBookings locale={locale} />
      </Suspense>
      <section className="space-y-2">
        <h2 className="font-bold">{t.formHeading}</h2>
        <LookupForm locale={locale} />
      </section>
    </div>
  );
}

async function OwnBookings({ locale }: { locale: Locale }) {
  await connection();
  const views = await listBookingsByTokens(await readGuestTokens(), locale);
  if (views.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="font-bold">{guestMessages[locale].lookup.ownHeading}</h2>
      {views.map((v) => (
        <OwnBooking key={v.bookingRef} initial={v} locale={locale} />
      ))}
    </section>
  );
}
