import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireCast } from "@/lib/auth/session";
import { formatTokyo } from "@/lib/time/tokyo";
import { castMessages } from "@/i18n/messages/cast";
import { diaryMessages } from "@/i18n/messages/diary";
import { getLocale } from "@/i18n/server";
import { DIARY_PAGE_SIZE, diaryPageIndex } from "@/server/content/diaries";
import { listMySubmissions } from "@/server/content/submissions";
import { submitDiaryAction, withdrawDiaryAction } from "../actions";
import { CastFrame, pickResult } from "../ui";

type Props = PageProps<"/cast/diary">;

export async function generateMetadata(): Promise<Metadata> {
  return { title: diaryMessages[await getLocale()].heading };
}

export default function CastDiaryPage({ searchParams }: Props) {
  return <Suspense fallback={<p className="p-4 text-sm">…</p>}><DiaryContent searchParams={searchParams} /></Suspense>;
}

const input = "mt-1 block w-full rounded border px-3 py-2 text-base";

async function DiaryContent({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireCast();
  const [locale, sp] = await Promise.all([getLocale(), searchParams]);
  const t = diaryMessages[locale];
  const profile = castMessages[locale].profile;
  const page = diaryPageIndex(sp.page);
  const entries = await listMySubmissions(user, DIARY_PAGE_SIZE + 1, true, page * DIARY_PAGE_SIZE);

  return (
    <CastFrame user={user} locale={locale} current="diary" result={pickResult(sp)}>
      <section className="space-y-3 rounded border bg-white p-4">
        <h1 className="font-bold">{t.heading}</h1>
        <form action={submitDiaryAction} className="space-y-3 text-sm">
          <label className="block">{t.title}<input name="title" maxLength={100} required className={input} /></label>
          <label className="block">{t.body}<textarea name="body" maxLength={5000} rows={6} required className={input} /></label>
          <label className="block">{t.photo}<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" className={input} /></label>
          <p className="text-xs text-gray-600">{t.risk}</p>
          <label className="block">
            {t.audience}
            <select name="audience" className={input}>
              <option value="public">{t.public}</option>
              <option value="favorites">{t.favorites}</option>
            </select>
          </label>
          <label className="flex items-start gap-2"><input type="checkbox" name="consent" value="1" required />{t.consent}</label>
          <button className="rounded bg-accent px-4 py-2 font-bold text-white">{t.submit}</button>
        </form>
      </section>

      <section id="history" className="space-y-3">
        <h2 className="font-bold">{t.history}</h2>
        {!entries.length && <p className="text-sm text-gray-600">{t.empty}</p>}
        {entries.slice(0, DIARY_PAGE_SIZE).map((entry) => entry.diary && (
          <article key={entry.id} className="space-y-2 rounded border bg-white p-3 text-sm">
            <h3 className="break-words font-bold">{entry.diary.title}</h3>
            <p className="text-xs text-gray-600">{profile.status[entry.status]} · {t[entry.diary.audience]} · {formatTokyo(entry.submittedAt)}</p>
            {entry.rejectReason && <p className="break-words text-red-700">{profile.rejectReason(entry.rejectReason)}</p>}
            {entry.takenDownReason && <p className="break-words text-gray-600">{profile.takenDownReason(entry.takenDownReason)}</p>}
            {entry.previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- 閲覧には本人のセッションが必要。
              <img src={entry.previewUrl} alt={profile.previewAlt} className="max-h-40 rounded" loading="lazy" />
            )}
            {entry.status === "pending" && (
              <form action={withdrawDiaryAction}>
                <input type="hidden" name="submissionId" value={entry.id} />
                <button className="underline">{profile.withdraw}</button>
              </form>
            )}
            {entry.status === "approved" && (
              <details>
                <summary className="cursor-pointer text-red-700 underline">{profile.withdrawConsent}</summary>
                <form action={withdrawDiaryAction} className="space-y-2 py-2">
                  <input type="hidden" name="submissionId" value={entry.id} />
                  <p>{profile.withdrawConsentConfirm}</p>
                  <button className="rounded bg-red-700 px-3 py-1 text-white">{profile.withdrawConsentGo}</button>
                </form>
              </details>
            )}
          </article>
        ))}
        <nav aria-label={t.history} className="flex gap-3 text-sm">
          {page > 0 && <Link href={`?page=${page}#history`} className="underline">{t.previous}</Link>}
          {entries.length > DIARY_PAGE_SIZE && <Link href={`?page=${page + 2}#history`} className="underline">{t.next}</Link>}
        </nav>
      </section>
    </CastFrame>
  );
}
