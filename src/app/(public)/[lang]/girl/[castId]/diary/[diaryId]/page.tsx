import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { Breadcrumbs, Loading, RelatedLinks } from "@/components/guest/ui";
import { diaryMessages } from "@/i18n/messages/diary";
import { localizedPath } from "@/i18n/routing";
import { getCurrentMember } from "@/lib/auth/member-session";
import { publicMetadata } from "@/lib/site";
import { formatTokyo } from "@/lib/time/tokyo";
import { diaryPath, getDiary } from "@/server/content/diaries";
import { query } from "@/server/db";
import { guestMessages } from "@/i18n/messages/guest";
import { localeOf } from "@/server/guest/locale";
import { homeNavLabel, siteShopSlug } from "@/server/site-shop";

type Props = PageProps<"/[lang]/girl/[castId]/diary/[diaryId]">;

const diaryForRequest = cache(async (castId: string, diaryId: string) =>
  getDiary(castId, diaryId, (await getCurrentMember())?.id),
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { castId, diaryId } = await params;
  const diary = await diaryForRequest(castId, diaryId);
  if (!diary || diary.audience === "favorites") return { robots: { index: false, follow: false } };
  return publicMetadata({
    title: `${diary.title} | ${diary.stageName}`,
    description: diary.body.slice(0, 150),
    path: diaryPath(castId, diaryId),
    locale: await localeOf(params),
  });
}

export default function DiaryPage({ params }: Props) {
  return <Suspense fallback={<Loading />}><DiaryContent params={params} /></Suspense>;
}

async function DiaryContent({ params }: Pick<Props, "params">) {
  const { castId, diaryId } = await params;
  const diary = await diaryForRequest(castId, diaryId);
  if (!diary) notFound();
  const locale = await localeOf(params);
  const t = diaryMessages[locale];
  // 一店一站：所属店不是本站店铺（応援来的女孩）时显示本站店铺，不暴露其他分店
  const site = siteShopSlug();
  const [homeShop] = site
    ? await query<{ slug: string; name: string }>(
        'SELECT s.slug, fs_l10n(s.name, s.name_zh, $2) AS name FROM shops s WHERE s.slug = $1 AND s.is_public',
        [site, locale],
      )
    : await query<{ slug: string; name: string }>(
        'SELECT s.slug, fs_l10n(s.name, s.name_zh, $2) AS name FROM casts c JOIN shops s ON s.id = c.home_shop_id WHERE c.id = $1',
        [castId, locale],
      );
  return (
    <article className="space-y-4">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: homeNavLabel(guestMessages[locale].nav), path: "/" },
          { name: guestMessages[locale].nav.girls, path: "/girls" },
          { name: diary.stageName, path: `/girl/${castId}` },
          { name: diary.title, path: diaryPath(castId, diaryId) },
        ]}
      />
      {homeShop && (
        <p className="text-sm text-muted">
          {guestMessages[locale].cast.home}
          <Link className="g-link" href={localizedPath('/', locale)}>
            {homeShop.name}
          </Link>
        </p>
      )}
      <h1 className="g-h1 break-words">{diary.title}</h1>
      <p className="g-note">
        <time dateTime={diary.publishedAt.toISOString()}>{formatTokyo(diary.publishedAt)}</time>
        {diary.audience === "favorites" && <span className="ml-3">{t.favorites}</span>}
      </p>
      {diary.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- 日記の派生画像はアクセス制御と下架時の即時失効が必要。
        <img src={diary.imageUrl} alt={`${diary.stageName}「${diary.title}」の写真`} loading="eager" fetchPriority="high" className="max-h-[32rem] max-w-full rounded object-contain" />
      )}
      <p className="whitespace-pre-wrap break-words">{diary.body}</p>
      <RelatedLinks
        locale={locale}
        links={[
          { path: `/girl/${castId}`, label: `${diary.stageName}のプロフィール・出勤情報` },
          ...(homeShop
            ? [{ path: "/schedule", label: guestMessages[locale].shop.related.schedule(homeShop.name) }]
            : []),
          { path: "/girls", label: guestMessages[locale].nav.girls },
        ]}
      />
    </article>
  );
}
