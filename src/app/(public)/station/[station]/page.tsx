import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getStationPage } from "@/server/guest/station";
import { publicMetadata } from "@/lib/site";
import { StationPageView } from "@/components/guest/StationPageView";

const pageOf = cache((station: string) => getStationPage(station, null));

export async function generateMetadata({ params }: PageProps<"/station/[station]">): Promise<Metadata> {
  await connection();
  const page = await pageOf((await params).station);
  if (!page) return {};
  return publicMetadata({
    title: `${page.name}周辺の店舗（${page.prefecture}${page.city}）`,
    description: `${page.name}周辺の店舗（${page.shops.map((s) => s.name).join("・")}）。アクセス・本日の出勤・料金・ネット予約。`,
    path: `/station/${page.slug}`,
  });
}

export default function StationPage(props: PageProps<"/station/[station]">) {
  return (
    <Suspense fallback={<p className="text-sm text-gray-600">読み込み中…</p>}>
      <Station {...props} />
    </Suspense>
  );
}

async function Station({ params }: PageProps<"/station/[station]">) {
  const { station } = await params;
  await connection();
  const page = await pageOf(station);
  if (!page) notFound();
  return <StationPageView page={page} />;
}
