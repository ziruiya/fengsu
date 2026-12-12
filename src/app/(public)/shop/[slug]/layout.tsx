import { Suspense } from "react";
import Link from "next/link";
import { shopBySlug } from "@/server/guest/pages";

/** 店铺共通头部：店名・エリア・業種与标签导航（标签内容各自独立 URL，§14.1.1） */
export default function ShopLayout({ children, params }: LayoutProps<"/shop/[slug]">) {
  return (
    <div className="space-y-4">
      <Suspense fallback={<div className="h-16" />}>
        <ShopHeader params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function ShopHeader({ params }: { params: LayoutProps<"/shop/[slug]">["params"] }) {
  const { slug } = await params;
  const shop = await shopBySlug(slug);
  if (!shop) return null;
  return (
    <header className="space-y-1">
      <p className="text-xs text-gray-500">
        {shop.prefecture}
        {shop.city}・{shop.genre}
      </p>
      <p className="text-xl font-bold">
        <Link href={`/shop/${shop.slug}`}>{shop.name}</Link>
      </p>
      <p className="text-sm">
        TEL{" "}
        <a href={`tel:${shop.phone.replace(/[^0-9+]/g, "")}`} className="font-bold text-accent underline">
          {shop.phone}
        </a>
      </p>
      {!shop.acceptingReservations && (
        <p className="rounded bg-gray-100 p-2 text-sm">現在ネット予約の受付を停止しています。お電話でお問い合わせください。</p>
      )}
    </header>
  );
}
