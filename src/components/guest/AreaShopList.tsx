import Link from "next/link";
import type { PublicShopListItem } from "@/server/shops";
import { formatBusinessHours } from "@/lib/time/tokyo";

export function AreaShopList({ shops }: { shops: PublicShopListItem[] }) {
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
          <p className="mt-2 flex gap-3 text-sm">
            <Link href={`/shop/${s.slug}/girls`} className="text-accent underline">女の子一覧</Link>
            <Link href={`/shop/${s.slug}/schedule`} className="text-accent underline">出勤情報</Link>
            <Link href={`/shop/${s.slug}/price`} className="text-accent underline">料金</Link>
          </p>
        </li>
      ))}
    </ul>
  );
}
