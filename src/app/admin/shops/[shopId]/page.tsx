import Link from "next/link";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { BUSINESS_TYPE_LABELS, getShopWeekBoard } from "@/server/shops";
import { businessDateOf, formatBusinessHours } from "@/lib/time/tokyo";
import { WeekBoard } from "@/components/WeekBoard";
import { SignedInBar } from "@/components/SignedInBar";

export const metadata = { title: "店舗管理" };

type Params = PageProps<"/admin/shops/[shopId]">["params"];

export default function AdminShopPage({ params }: PageProps<"/admin/shops/[shopId]">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm">読み込み中…</p>}>
      <AdminShopContent params={params} />
    </Suspense>
  );
}

async function AdminShopContent({ params }: { params: Params }) {
  const { shopId } = await params;
  // 店铺隔离：无权访问的店直接 404
  const { user, shop } = await requireShopAccess(shopId);
  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const board = await getShopWeekBoard(shop, today, 7, { publicOnly: false });

  return (
    <>
      <SignedInBar user={user} area="管理画面" />
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-8 px-4 py-6">
        <p className="text-sm">
          <Link href="/admin" className="underline">
            ← 担当店舗
          </Link>
        </p>
        <header>
          <h1 className="text-xl font-bold">{shop.name}</h1>
          <p className="text-sm text-gray-600">
            {BUSINESS_TYPE_LABELS[shop.business_type]}・営業 {formatBusinessHours(shop.open_minute, shop.close_minute)}
            ・ネット予約 {shop.accepting_reservations ? "受付中" : "停止中"}
          </p>
        </header>

        <section>
          <h2 className="mb-2 font-bold">予約台帳</h2>
          <p className="rounded border border-dashed p-4 text-sm text-gray-500">
            予約コア（仮予約・電話確認・占有区間）は別スレッドで実装予定。
          </p>
        </section>

        <section>
          <h2 className="mb-2 font-bold">出勤表（7日・申請中を含む）</h2>
          <WeekBoard dates={board.dates} casts={board.casts} showRequested />
        </section>
      </main>
    </>
  );
}
