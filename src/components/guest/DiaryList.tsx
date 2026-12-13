import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { diaryMessages } from "@/i18n/messages/diary";
import { localizedPath } from "@/i18n/routing";
import { diaryPath, type listDiaries } from "@/server/content/diaries";
import { formatTokyo } from "@/lib/time/tokyo";

export function DiaryList({ entries, locale, pagination }: {
  entries: Awaited<ReturnType<typeof listDiaries>>;
  locale: Locale;
  pagination?: { previous?: string; next?: string };
}) {
  if (!entries.length && !pagination?.previous) return null;
  const t = diaryMessages[locale];
  return (
    <section id="diaries" className="space-y-3" aria-label={t.heading}>
      <h2 className="g-h2">{t.heading}</h2>
      <ul className="divide-y">
        {entries.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
            <Link prefetch={false} className="underline" href={localizedPath(diaryPath(entry.castId, entry.id), locale)}>
              {entry.title}
            </Link>
            <span className="g-note">{entry.stageName}</span>
            <time className="g-note" dateTime={entry.publishedAt.toISOString()}>{formatTokyo(entry.publishedAt)}</time>
          </li>
        ))}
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
