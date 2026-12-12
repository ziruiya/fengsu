import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { listPublicShops } from "@/server/shops";
import { businessDateOf, formatBusinessHours } from "@/lib/time/tokyo";

export default function HomePage() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">店舗一覧</h1>
      <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
        <ShopList />
      </Suspense>
    </div>
  );
}

async function ShopList() {
  await connection();
  // 首页「今日出勤人数」按默认切换时刻 6:00 判定营业日
  const shops = await listPublicShops(businessDateOf(new Date()));
  if (shops.length === 0) return <p>公開中の店舗はありません。</p>;
  return (
    <ul className="grid gap-3">
      {shops.map((s) => (
        <li key={s.id} className="rounded border p-4">
          <Link href={`/shop/${s.slug}`} className="text-lg font-bold text-accent underline">
            {s.name}
          </Link>
          <dl className="mt-2 grid grid-cols-[6em_1fr] gap-y-1 text-sm">
            <dt className="text-gray-500">業種</dt>
            <dd>{s.genre}</dd>
            <dt className="text-gray-500">エリア</dt>
            <dd>
              {s.prefecture}
              {s.city}（{s.areaLabel}）
            </dd>
            <dt className="text-gray-500">営業時間</dt>
            <dd>{formatBusinessHours(s.openMinute, s.closeMinute)}</dd>
            <dt className="text-gray-500">本日出勤</dt>
            <dd>{s.todayCastCount}名</dd>
            <dt className="text-gray-500">電話</dt>
            <dd>{s.phone}</dd>
          </dl>
        </li>
      ))}
    </ul>
  );
}
