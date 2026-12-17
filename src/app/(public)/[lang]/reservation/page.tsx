import { query } from "@/server/db";
import { isUuid } from "@/server/admin/ledger";
import { WaitlistForm } from "./WaitlistForm";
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
import { getSiteShop, siteShopCondition } from "@/server/shops";

type Props = PageProps<"/[lang]/reservation">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  return { title: guestMessages[locale].lookup.title, robots: privateRobots };
}

/** 免登录查询/取消（计划书 §4、§10）：本机刚预约的直接列出；其他设备凭「予約番号＋電話番号下4桁」。 */
export default async function ReservationPage({ params, searchParams }: Props) {
  const locale = await localeOf(params);
  const t = guestMessages[locale].lookup;
  return (
    <div className="space-y-8">
      <h1 className="pt-1 text-2xl font-bold">{t.title}</h1>
      <Suspense fallback={null}>
        <RegisterWaitlist locale={locale} searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <OwnBookings locale={locale} />
      </Suspense>
      <section>
        <h2 className="g-h2">{t.formHeading}</h2>
        <LookupForm locale={locale} />
      </section>
      <WaitlistForm locale={locale} />
    </div>
  );
}

async function OwnBookings({ locale }: { locale: Locale }) {
  await connection();
  const views = await listBookingsByTokens(await readGuestTokens(), locale);
  if (views.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="g-h2 mb-0">{guestMessages[locale].lookup.ownHeading}</h2>
      {views.map((v) => (
        <OwnBooking key={v.bookingRef} initial={v} locale={locale} />
      ))}
    </section>
  );
}

async function RegisterWaitlist({ locale, searchParams }: { locale: Locale; searchParams: Props["searchParams"] }) {
  const { waitShop, waitCast, waitStart } = await searchParams;
  if (typeof waitShop !== "string" || !isUuid(waitShop) || typeof waitCast !== "string" || !isUuid(waitCast)
    || typeof waitStart !== "string" || !Number.isFinite(Date.parse(waitStart))) return null;
  const siteId = (await getSiteShop())?.id ?? null;
  const [slot] = await query<{ label: string }>(
    `SELECT fs_l10n(s.name, s.name_zh, $4) || ' · ' || c.stage_name AS label
       FROM shifts sh JOIN shops s ON s.id = sh.shop_id JOIN casts c ON c.id = sh.cast_id
      WHERE s.id = $1 AND c.id = $2 AND sh.period @> $3::timestamptz AND sh.status = 'confirmed'
        AND ${siteShopCondition("s", "$5")} AND c.status = 'active' AND c.profile_public LIMIT 1`,
    [waitShop, waitCast, new Date(waitStart), locale, siteId],
  );
  if (!slot) return null;
  return <WaitlistForm locale={locale} slot={{ shop: waitShop, cast: waitCast, start: waitStart, label: slot.label }} />;
}
