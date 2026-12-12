import { Suspense } from "react";
import Link from "next/link";
import { shopBySlug } from "@/server/guest/pages";
import { localeOf } from "@/server/guest/locale";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { PhoneIcon, ShopActionBar, telHref } from "@/components/guest/ui";

/** 店铺共通头部：店名・エリア・業種与标签导航（标签内容各自独立 URL，§14.1.1） */
export default function ShopLayout({ children, params }: LayoutProps<"/[lang]/shop/[slug]">) {
  return (
    <div className="space-y-4">
      <Suspense fallback={<div className="-mx-4 -mt-4 h-32 bg-ink" />}>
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
    <>
      <header className="-mx-4 -mt-4 bg-gradient-to-b from-ink to-[#2c1f2b] px-4 pt-4 pb-5 text-white">
        <p className="text-xs text-white/65">
          {shop.prefecture}
          {shop.city}
          <span className="mx-1.5 text-gold" aria-hidden="true">
            ／
          </span>
          {shop.genre}
        </p>
        <p className="mt-0.5 font-display text-2xl font-bold tracking-wider">
          <Link href={localizedPath(`/shop/${shop.slug}`, locale)}>{shop.name}</Link>
        </p>
        <p className="mt-2 text-sm">
          <a
            href={telHref(shop.phone)}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-3 py-1.5 font-bold tracking-wide tabular-nums"
          >
            <PhoneIcon />
            {shop.phone}
          </a>
        </p>
        {!shop.acceptingReservations && <p className="mt-3 rounded-lg bg-white/10 p-2.5 text-sm">{guestMessages[locale].shop.webStopped}</p>}
      </header>
      <ShopActionBar slug={shop.slug} phone={shop.phone} locale={locale} />
    </>
  );
}
