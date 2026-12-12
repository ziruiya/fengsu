import Link from "next/link";
import type { StationPage } from "@/server/guest/station";
import { formatBusinessHours } from "@/lib/time/tokyo";
import { Breadcrumbs } from "./ui";

export function StationPageView({ page }: { page: StationPage }) {
  const base = `/station/${page.slug}`;
  const heading = page.genre ? `${page.name}の${page.genre}` : `${page.name}周辺の店舗`;
  return (
    <article className="space-y-4">
      <Breadcrumbs
        items={[
          { name: "店舗一覧", path: "/" },
          { name: `${page.name}周辺`, path: base },
          ...(page.genreSlug ? [{ name: heading, path: `${base}/${page.genreSlug}` }] : []),
        ]}
      />
      <h1 className="text-xl font-bold">{heading}</h1>
      <p className="text-sm text-gray-700">
        {page.prefecture}
        {page.city}・{page.name}からご利用いただける店舗です（{page.shops.length}店）。
      </p>
      <ul className="grid gap-3">
        {page.shops.map((s) => (
          <li key={s.id} className="rounded border p-4">
            <Link href={`/shop/${s.slug}`} className="text-lg font-bold text-accent underline">
              {s.name}
            </Link>
            <dl className="mt-2 grid grid-cols-[6em_1fr] gap-y-1 text-sm">
              <dt className="text-gray-600">アクセス</dt>
              <dd>{s.walkMinutes !== null ? `${page.name}から徒歩${s.walkMinutes}分` : `${page.name}周辺へ派遣可能`}</dd>
              <dt className="text-gray-600">業種</dt>
              <dd>{s.genre}</dd>
              <dt className="text-gray-600">営業時間</dt>
              <dd>{formatBusinessHours(s.openMinute, s.closeMinute)}</dd>
              <dt className="text-gray-600">本日出勤</dt>
              <dd>{s.todayCastCount}名</dd>
            </dl>
            <p className="mt-2 flex gap-4 text-sm">
              <Link href={`/shop/${s.slug}/girls`} className="text-accent underline">女の子一覧</Link>
              <Link href={`/shop/${s.slug}/schedule`} className="text-accent underline">出勤情報</Link>
              <Link href={`/shop/${s.slug}/price`} className="text-accent underline">料金</Link>
            </p>
          </li>
        ))}
      </ul>
    </article>
  );
}
