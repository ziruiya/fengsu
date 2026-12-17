import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { reviewMessages } from "@/i18n/messages/reviews";
import { listPublicReviews } from "@/server/guest/reviews";

export async function PublicReviews({ locale, scope, path, page, date, hideWhenEmpty = false }: {
  locale: Locale;
  scope: { shopId: string } | { castId: string };
  path: string;
  page: string | string[] | undefined;
  date?: string;
  /** true のとき口コミが 0 件なら整段出さない（トップページ用、映射表 首页 #9） */
  hideWhenEmpty?: boolean;
}) {
  const t = reviewMessages[locale];
  const requested = typeof page === "string" ? Number(page) : 1;
  const current = Number.isSafeInteger(requested) && requested > 0 && requested <= 214_748_364 ? requested : 1;
  const { average, reviews, count } = await listPublicReviews(scope, current, locale);
  if (hideWhenEmpty && count === 0) return null;
  const url = (number: number) => {
    const params = new URLSearchParams({ reviews: String(number) });
    if (date) params.set("d", date);
    return `${path}?${params}#reviews`;
  };
  return (
    <section id="reviews" className="space-y-3">
      <h2 className="g-h2">{t.title}</h2>
      {average !== null && <p className="text-sm font-bold">{t.average} {average.toFixed(1)} / 5（{count}）</p>}
      {reviews.length === 0 && <p className="g-note">{t.empty}</p>}
      {reviews.map((r) => (
        <article key={r.id} className="g-card space-y-2 p-4 text-sm">
          <p className="font-bold">{r.rating} / 5 · {"shopId" in scope ? r.cast : r.shop}</p>
          <p className="whitespace-pre-wrap break-words">{r.body}</p>
          {r.dimensions.length > 0 && <ul className="flex flex-wrap gap-3 text-xs">
            {r.dimensions.map((d, index) => <li key={index}>{d.label} {d.rating} / 5</li>)}
          </ul>}
        </article>
      ))}
      {(current > 1 || current * 10 < count) && (
        <nav aria-label={t.title} className="flex gap-3">
          {current > 1 && <Link href={url(Math.min(current - 1, Math.max(1, Math.ceil(count / 10))))} className="g-btn g-btn-ghost">{t.previous}</Link>}
          {current * 10 < count && <Link href={url(current + 1)} className="g-btn g-btn-ghost">{t.next}</Link>}
        </nav>
      )}
    </section>
  );
}
