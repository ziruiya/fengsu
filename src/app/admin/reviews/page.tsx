import { Suspense } from "react";
import { AdminShell, Loading } from "@/components/admin/AdminShell";
import { BookingReviewQueue } from "@/components/admin/BookingReviewQueue";
import { requireSiteShop } from "@/lib/auth/session";
import { shopScope } from "@/server/admin/ledger";
import { getLocale } from "@/i18n/server";
import { reviewMessages } from "@/i18n/messages/reviews";

export async function generateMetadata() {
  return { title: reviewMessages[await getLocale()].hqReview };
}

export default function Page({ searchParams }: PageProps<"/admin/reviews">) {
  return <Suspense fallback={<Loading />}><Content searchParams={searchParams} /></Suspense>;
}

/** 口コミ本部審査（单店化 B-2：原 HQ 区并入管理端，只处理本站评价）。 */
async function Content({ searchParams }: Pick<PageProps<"/admin/reviews">, "searchParams">) {
  const { user, shop } = await requireSiteShop(["hq"], "/admin/reviews");
  const locale = await getLocale();
  return (
    <AdminShell active="reviews" user={user} shop={shop} locale={locale}>
      <BookingReviewQueue user={user} locale={locale} stage="hq" shop={shopScope(shop)} saved={(await searchParams).reviewSaved} />
    </AdminShell>
  );
}
