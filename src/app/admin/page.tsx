import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth/session";
import { listAccessibleShops } from "@/server/users";
import { SignedInBar } from "@/components/SignedInBar";
import { canViewInterShopReport } from "@/server/dispatch/inter-shop-report";

export const metadata = { title: "管理画面" };

export default function AdminHome() {
  return (
    <Suspense fallback={<p className="p-4 text-sm">読み込み中…</p>}>
      <AdminHomeContent />
    </Suspense>
  );
}

async function AdminHomeContent() {
  const user = await requireAdmin("/admin");
  const shops = await listAccessibleShops(user);
  return (
    <>
      <SignedInBar user={user} area="管理画面" />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
        <h1 className="mb-4 text-xl font-bold">担当店舗</h1>
        <ul className="grid gap-2">
          {shops.map((s) => (
            <li key={s.id}>
              <Link href={`/admin/shops/${s.id}`} className="block rounded border p-3 hover:bg-gray-50">
                {s.name}
              </Link>
            </li>
          ))}
        </ul>
        {canViewInterShopReport(user) && (
          <p className="mt-6 text-sm">
            <Link href="/admin/hq/reports" className="underline">
              店舗間精算レポート（所属店 × 勤務店）
            </Link>
          </p>
        )}
      </main>
    </>
  );
}
