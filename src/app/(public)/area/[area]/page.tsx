import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getAreaPage } from "@/server/guest/area";
import { publicMetadata } from "@/lib/site";
import { Breadcrumbs } from "@/components/guest/ui";
import { AreaShopList } from "@/components/guest/AreaShopList";

const areaOf = cache((area: string) => getAreaPage(area, null));

export async function generateMetadata({ params }: PageProps<"/area/[area]">): Promise<Metadata> {
  await connection();
  const page = await areaOf((await params).area);
  if (!page) return {};
  return publicMetadata({
    title: `${page.prefecture}${page.city}の店舗一覧`,
    description: `${page.prefecture}${page.city}エリアの店舗（${page.shops.map((s) => s.name).join("・")}）。本日の出勤人数・営業時間・料金・ネット予約。`,
    path: `/area/${page.areaSlug}`,
  });
}

export default function AreaPage(props: PageProps<"/area/[area]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <Area {...props} />
    </Suspense>
  );
}

async function Area({ params }: PageProps<"/area/[area]">) {
  const { area } = await params;
  await connection();
  const page = await areaOf(area);
  if (!page) notFound();
  return (
    <article className="space-y-4">
      <Breadcrumbs items={[{ name: "店舗一覧", path: "/" }, { name: `${page.city}エリア`, path: `/area/${page.areaSlug}` }]} />
      <h1 className="text-xl font-bold">
        {page.prefecture}
        {page.city}の店舗一覧
      </h1>
      <AreaShopList shops={page.shops} />
    </article>
  );
}
