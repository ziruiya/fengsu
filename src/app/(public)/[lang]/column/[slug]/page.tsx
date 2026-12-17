import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { localeOf } from "@/server/guest/locale";
import { siteShop } from "@/server/guest/pages";
import { publicMetadata } from "@/lib/site";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";
import { columnArticlesForSite, columnHeadingForSite, getColumnArticle } from "@/lib/column";
import { Breadcrumbs, Loading, PhoneCtaBar, RelatedLinks } from "@/components/guest/ui";
import { ShopChrome } from "@/components/guest/shop/ShopChrome";

type Props = PageProps<"/[lang]/column/[slug]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  const { slug } = await params;
  const article = getColumnArticle(slug);
  if (!article) return {};
  const shop = await siteShop(locale);
  if (!shop || !columnArticlesForSite(shop.slug).some((a) => a.slug === slug)) return {};
  return publicMetadata({
    title: `${article.title}｜${columnHeadingForSite(shop.slug)}`,
    description: article.description,
    path: `/column/${article.slug}`,
    locale,
  });
}

export default function ColumnArticlePage(props: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <ColumnArticle {...props} />
    </Suspense>
  );
}

async function ColumnArticle({ params }: Props) {
  await connection();
  const locale = await localeOf(params);
  const { slug } = await params;
  const article = getColumnArticle(slug);
  if (!article) notFound();
  const shop = await siteShop(locale);
  if (!shop) notFound();
  if (!columnArticlesForSite(shop.slug).some((a) => a.slug === slug)) notFound();
  const m = guestMessages[locale];
  return (
    <article className="space-y-6">
      <ShopChrome locale={locale} />
      <Breadcrumbs
        locale={locale}
        items={[
          { name: m.nav.top, path: "/" },
          { name: columnHeadingForSite(shop.slug), path: "/column" },
          { name: article.title, path: `/column/${article.slug}` },
        ]}
      />
      <h1 className="text-xl font-bold">{article.title}</h1>
      <p className="g-note">{article.publishedAt}</p>
      {article.sections.map((section) => (
        <section key={section.heading} className="space-y-3">
          <h2 className="g-h2">{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph.slice(0, 16)} className="text-sm leading-relaxed">{paragraph}</p>
          ))}
        </section>
      ))}
      <PhoneCtaBar phone={shop.phone} locale={locale} />
      <RelatedLinks
        locale={locale}
        links={[
          { path: "/area/ichinomiya/delihel", label: "一宮市のデリヘル" },
          { path: "/girls", label: m.shop.related.girls(shop.name) },
          { path: "/schedule", label: m.shop.related.schedule(shop.name) },
          { path: "/price", label: m.shop.related.price(shop.name) },
        ]}
      />
      <p className="text-sm">
        <Link href={localizedPath("/column", locale)} className="g-link">
          {columnHeadingForSite(shop.slug)}の一覧へ
        </Link>
      </p>
    </article>
  );
}
