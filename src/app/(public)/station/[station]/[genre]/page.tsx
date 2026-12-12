import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getStationPage } from "@/server/guest/station";
import { publicMetadata } from "@/lib/site";
import { StationPageView } from "@/components/guest/StationPageView";

const pageOf = cache((station: string, genre: string) => getStationPage(station, genre));

export async function generateMetadata({ params }: PageProps<"/station/[station]/[genre]">): Promise<Metadata> {
  await connection();
  const { station, genre } = await params;
  const page = await pageOf(station, genre);
  if (!page) return {};
  return publicMetadata({
    title: `${page.name}の${page.genre}（${page.city}）`,
    description: `${page.name}周辺の${page.genre}（${page.shops.map((s) => s.name).join("・")}）。本日の出勤・料金・ネット予約。`,
    path: `/station/${page.slug}/${genre}`,
  });
}

export default function StationGenrePage(props: PageProps<"/station/[station]/[genre]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-600">読み込み中…</p>}>
      <StationGenre {...props} />
    </Suspense>
  );
}

async function StationGenre({ params }: PageProps<"/station/[station]/[genre]">) {
  const { station, genre } = await params;
  await connection();
  const page = await pageOf(station, genre);
  if (!page) notFound();
  return <StationPageView page={page} />;
}
