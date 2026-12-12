import { Suspense } from "react";
import Link from "next/link";
import { shopBySlug } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";

/** 店铺共通头部：店名・エリア・業種与标签导航（标签内容各自独立 URL，§14.1.1） */
export default function ShopLayout({ children, params }: LayoutProps<"/[lang]/shop/[slug]">) {
  return (
    <div className="space-y-4">
      <Suspense fallback={<div className="h-16" />}>
        <ShopHeader params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function ShopHeader({ params }: { params: LayoutProps<"/[lang]/shop/[slug]">["params"] }) {
  const locale = await localeOf(params);
  const { slug } = await params;
  const shop = await shopBySlug(slug, locale);
  if (!shop) return null;
  return (
    <header className="space-y-1">
      <p className="text-xs text-gray-600">
        {shop.prefecture}
        {shop.city}・{shop.genre}
      </p>
      <p className="text-xl font-bold">
        <Link href={localizedPath(`/shop/${shop.slug}`, locale)}>{shop.name}</Link>
      </p>
      <p className="text-sm">
        TEL{" "}
        <a href={`tel:${shop.phone.replace(/[^0-9+]/g, "")}`} className="font-bold text-accent underline">
          {shop.phone}
        </a>
      </p>
      {!shop.acceptingReservations && <p className="rounded bg-gray-100 p-2 text-sm">{guestMessages[locale].shop.webStopped}</p>}
    </header>
  );
}
