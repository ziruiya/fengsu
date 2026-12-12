import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getAreaPage } from "@/server/guest/area";
import { publicMetadata } from "@/lib/site";
import { Breadcrumbs } from "@/components/guest/ui";
import { AreaShopList } from "@/components/guest/AreaShopList";

const pageOf = cache((area: string, genre: string) => getAreaPage(area, genre));

export async function generateMetadata({ params }: PageProps<"/area/[area]/[genre]">): Promise<Metadata> {
  await connection();
  const { area, genre } = await params;
  const page = await pageOf(area, genre);
  if (!page) return {};
  return publicMetadata({
    title: `${page.city}の${page.genre}（${page.prefecture}）`,
    description: `${page.prefecture}${page.city}の${page.genre}（${page.shops.map((s) => s.name).join("・")}）。本日の出勤・料金・ネット予約。`,
    path: `/area/${page.areaSlug}/${genre}`,
  });
}

export default function AreaGenrePage(props: PageProps<"/area/[area]/[genre]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <AreaGenre {...props} />
    </Suspense>
  );
}

async function AreaGenre({ params }: PageProps<"/area/[area]/[genre]">) {
  const { area, genre } = await params;
  await connection();
  const page = await pageOf(area, genre);
  if (!page) notFound();
  return (
    <article className="space-y-4">
      <Breadcrumbs
        items={[
          { name: "店舗一覧", path: "/" },
          { name: `${page.city}エリア`, path: `/area/${page.areaSlug}` },
          { name: `${page.city}の${page.genre}`, path: `/area/${page.areaSlug}/${genre}` },
        ]}
      />
      <h1 className="text-xl font-bold">
        {page.city}の{page.genre}
      </h1>
      <AreaShopList shops={page.shops} />
    </article>
  );
}
