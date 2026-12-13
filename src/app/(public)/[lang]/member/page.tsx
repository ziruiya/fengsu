import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Loading } from "@/components/guest/ui";
import { HTML_LANG, type Locale } from "@/i18n/config";
import { memberMessages } from "@/i18n/messages/member";
import { localizedPath } from "@/i18n/routing";
import { getCurrentMember } from "@/lib/auth/member-session";
import { privateRobots } from "@/lib/site";
import { listMemberBookings } from "@/server/guest/booking";
import { localeOf } from "@/server/guest/locale";
import { listFavorites, memberPoints } from "@/server/members";
import { BookingDetail } from "../reservation/LookupForms";
import { ClaimForm } from "./MemberForms";
import { favoriteAction, logoutMemberAction } from "./actions";

type Props = PageProps<"/[lang]/member">;

export async function generateMetadata({ params }: Props) {
  return { title: memberMessages[await localeOf(params)].title, robots: privateRobots };
}

export default async function MemberPage({ params, searchParams }: Props) {
  const locale = await localeOf(params);
  return <Suspense fallback={<Loading />}><MemberContent locale={locale} searchParams={searchParams} /></Suspense>;
}

async function MemberContent({ locale, searchParams }: { locale: Locale; searchParams: Props["searchParams"] }) {
  const member = await getCurrentMember();
  if (!member) redirect(localizedPath("/member/login", locale));
  const t = memberMessages[locale];
  const [bookings, points, favorites, sp] = await Promise.all([
    listMemberBookings(member.id, locale), memberPoints(member.id), listFavorites(member.id), searchParams,
  ]);
  const date = new Intl.DateTimeFormat(HTML_LANG[locale], { timeZone: "Asia/Tokyo", dateStyle: "medium" });
  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <form action={logoutMemberAction.bind(null, locale)}>
          <button className="g-btn g-btn-ghost">{t.logout}</button>
        </form>
      </header>
      <section className="space-y-3">
        <h2 className="g-h2">{t.bookings}</h2>
        {sp.claimed === "1" && <p role="status" className="g-ok">{t.claimSuccess}</p>}
        {bookings.length === 0 && <p className="g-note">{t.noBookings}</p>}
        {bookings.map((b) => (
          <div key={b.bookingRef} className="g-card p-4"><BookingDetail v={b} locale={locale} /></div>
        ))}
      </section>
      <section>
        <h2 className="g-h2">{t.claim}</h2>
        <ClaimForm locale={locale} />
      </section>
      <section className="space-y-3">
        <h2 className="g-h2">{t.points}</h2>
        <p className="text-lg font-bold tabular-nums">{t.balance} {points.balance.toLocaleString(locale)} pt</p>
        {points.entries.length === 0 ? <p className="g-note">{t.noPoints}</p> : (
          <ul className="divide-y g-card px-4">
            {points.entries.map((p) => (
              <li key={p.id} className="flex justify-between gap-3 py-3 text-sm">
                <div>{t.entries[p.kind]} <span className="g-note">{date.format(p.created_at)}</span>
                  {p.expires_at && <div className="g-note">{t.expiry} {date.format(p.expires_at)}</div>}
                </div>
                <span className="font-bold tabular-nums">{p.delta > 0 ? "+" : ""}{p.delta} pt</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="g-h2">{t.favorites}</h2>
        {favorites.length === 0 ? <p className="g-note">{t.noFavorites}</p> : (
          <ul className="divide-y g-card px-4">
            {favorites.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 py-2">
                <Link href={localizedPath(`/girl/${f.id}`, locale)} className="font-bold underline">{f.stage_name}</Link>
                <form action={favoriteAction.bind(null, locale, f.id, false, true)}>
                  <button className="g-btn g-btn-ghost text-sm">{t.unsave}</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
