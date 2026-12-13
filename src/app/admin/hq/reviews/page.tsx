import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Loading } from "@/components/admin/AdminShell";
import { HqShell } from "@/components/admin/HqShell";
import { BookingReviewQueue } from "@/components/admin/BookingReviewQueue";
import { requireAdmin } from "@/lib/auth/session";
import { getLocale } from "@/i18n/server";
import { reviewMessages } from "@/i18n/messages/reviews";
import { hasRole } from "@/server/authz";

export async function generateMetadata() {
  return { title: reviewMessages[await getLocale()].hqReview };
}

export default function Page({ searchParams }: PageProps<"/admin/hq/reviews">) {
  return <Suspense fallback={<Loading />}><Content searchParams={searchParams} /></Suspense>;
}

async function Content({ searchParams }: Pick<PageProps<"/admin/hq/reviews">, "searchParams">) {
  const user = await requireAdmin("/admin/hq/reviews");
  if (!hasRole(user, ["hq"])) notFound();
  const locale = await getLocale();
  return (
    <HqShell active="reviews" user={user} locale={locale}>
      <BookingReviewQueue user={user} locale={locale} stage="hq" saved={(await searchParams).reviewSaved} />
    </HqShell>
  );
}
