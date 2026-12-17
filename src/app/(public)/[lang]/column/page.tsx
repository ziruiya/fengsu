import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { localeOf } from "@/server/guest/locale";
import { siteShop } from "@/server/guest/pages";
import { publicMetadata } from "@/lib/site";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { columnArticlesForSite, columnHeadingForSite } from "@/lib/column";
import { Breadcrumbs, Loading } from "@/components/guest/ui";
import { ShopChrome } from "@/components/guest/shop/ShopChrome";

type Props = PageProps<"/[lang]/column">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  if (!shop) return {};
  return publicMetadata({
    title: `${columnHeadingForSite(shop.slug)}｜${shop.name}`,
    description: `${shop.city}の駅・ホテル街・派遣の目安など、地元目線の一次情報をまとめたコラム一覧です。`,
    path: "/column",
    locale,
  });
}

export default function ColumnListPage({ params }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <ColumnList params={params} />
    </Suspense>
  );
}

async function ColumnList({ params }: Pick<Props, "params">) {
  await connection();
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  if (!shop) return null;
  const articles = columnArticlesForSite(shop.slug);
  if (articles.length === 0) return null;
  const m = guestMessages[locale];
  return (
    <article className="space-y-6">
      <ShopChrome locale={locale} />
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.top, path: "/" },
          { name: columnHeadingForSite(shop.slug), path: "/column" },
        ]}
      />
      <h1 className="text-xl font-bold">{columnHeadingForSite(shop.slug)}</h1>
      <p className="text-sm leading-relaxed">
        {shop.city}の駅周辺やホテル街、派遣の到着目安など、ご利用前に知っておくと便利な地元の一次情報をまとめています。
      </p>
      <ul className="border-t border-line text-[15px]">
        {articles.map((a) => (
          <li key={a.slug} className="border-b border-line">
            <Link
              href={localizedPath(`/column/${a.slug}`, locale)}
              className="flex min-h-11 items-center justify-between gap-3 py-3 hover:text-accent"
            >
              <span>
                <span className="block font-bold">{a.title}</span>
                <span className="mt-0.5 block text-xs text-muted">{a.publishedAt}</span>
              </span>
              <span aria-hidden="true" className="text-muted">›</span>
            </Link>
          </li>
        ))}
      </ul>
    </article>
  );
}
