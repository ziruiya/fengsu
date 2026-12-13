import { reviewMessages } from "@/i18n/messages/reviews";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth/session";
import { listAccessibleShops } from "@/server/users";
import { SignedInBar } from "@/components/SignedInBar";
import { canViewInterShopReport } from "@/server/dispatch/inter-shop-report";
import { canViewBacks } from "@/server/settlement/backs";
import { isHq } from "@/server/admin/master-common";
import { settlementMessages } from "@/i18n/messages/settlement";
import { canViewAuditLog } from "@/server/ops/audit";
import { hqMessages } from "@/i18n/messages/hq";
import { Loading } from "@/components/admin/AdminShell";
import { HTML_LANG } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { adminMessages } from "@/i18n/messages/admin";
import { l10n } from "@/i18n/content";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].titles.index };
}

export default function AdminHome() {
  return (
    <Suspense fallback={<Loading />}>
      <AdminHomeContent />
    </Suspense>
  );
}

async function AdminHomeContent() {
  const user = await requireAdmin("/admin");
  const locale = await getLocale();
  const t = adminMessages[locale];
  const shops = await listAccessibleShops(user);
  return (
    <>
      <SignedInBar user={user} area={t.area} locale={locale} />
      <main lang={HTML_LANG[locale]} className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
        <h1 className="mb-4 text-xl font-bold">{t.myShops}</h1>
        <ul className="grid gap-2">
          {shops.map((s) => (
            <li key={s.id}>
              <Link href={`/admin/shops/${s.id}`} className="block rounded border p-3 hover:bg-gray-50">
                {l10n(s.name, s.name_zh, locale)}
              </Link>
            </li>
          ))}
        </ul>
        {canViewInterShopReport(user) && (
          <p className="mt-6 flex flex-wrap gap-4 text-sm">
            <Link href="/admin/hq/reports" className="underline">
              {t.interShopReport}
            </Link>
            {canViewAuditLog(user) && (
              <>
                <Link href="/admin/hq/reviews" className="underline">
                  {reviewMessages[locale].hqReview}
                </Link>
                <Link href="/admin/hq/audit" className="underline">
                  {hqMessages[locale].nav.audit}
                </Link>
              </>
            )}
            <Link href="/admin/hq/data" className="underline">
              {hqMessages[locale].nav.data}
            </Link>
          </p>
        )}
        {canViewBacks(user) && (
          <p className="mt-2 text-sm">
            <Link href="/admin/hq/backs" className="underline">
              {settlementMessages[locale].backs.title}
            </Link>
          </p>
        )}
        {isHq(user) && (
          <p className="mt-2 text-sm">
            <Link href="/admin/hq/master" className="underline">
              {t.hqMaster}
            </Link>
          </p>
        )}
      </main>
    </>
  );
}
