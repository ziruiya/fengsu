import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { diaryMessages } from "@/i18n/messages/diary";
import { localizedPath } from "@/i18n/routing";
import { diaryPath, type listDiaries } from "@/server/content/diaries";
import type { PublicCastPhoto } from "@/server/content/submissions";
import { formatTokyo } from "@/lib/time/tokyo";

export function DiaryList({ entries, locale, pagination, photos }: {
  entries: Awaited<ReturnType<typeof listDiaries>>;
  locale: Locale;
  photos?: Map<string, PublicCastPhoto>;
  pagination?: { previous?: string; next?: string };
}) {
  if (!entries.length && !pagination?.previous) return null;
  const t = diaryMessages[locale];
  return (
    <section id="diaries" className="space-y-3" aria-label={t.heading}>
      <h2 className="g-h2">{t.heading}</h2>
      <ul className="divide-y">
        {entries.map((entry) => {
          const photo = photos?.get(entry.castId);
          return (
            <li key={entry.id} className="flex items-center gap-3 py-2">
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo.src} srcSet={photo.srcSet} sizes="40px" width={photo.width} height={photo.height} alt={`${entry.stageName}の写真`} loading="lazy"
                  className="aspect-[3/4] w-10 shrink-0 rounded object-cover" />
              ) : (
                <div aria-hidden="true" className="flex aspect-[3/4] w-10 shrink-0 items-center justify-center rounded bg-[#3a2433] font-display text-white">
                  {entry.stageName.slice(0, 1)}
                </div>
              )}
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                <Link prefetch={false} className="break-words underline" href={localizedPath(diaryPath(entry.castId, entry.id), locale)}>
                  {entry.title}
                </Link>
                <span className="g-note">{entry.stageName}</span>
                <time className="g-note" dateTime={entry.publishedAt.toISOString()}>{formatTokyo(entry.publishedAt)}</time>
              </div>
            </li>
          );
        })}
      </ul>
      {!entries.length && <p className="g-note">{t.empty}</p>}
      {(pagination?.previous || pagination?.next) && (
        <nav className="flex gap-3" aria-label={t.heading}>
          {pagination.previous && <Link prefetch={false} className="g-btn g-btn-ghost" href={pagination.previous}>{t.previous}</Link>}
          {pagination.next && <Link prefetch={false} className="g-btn g-btn-ghost" href={pagination.next}>{t.next}</Link>}
        </nav>
      )}
    </section>
  );
}
