import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";
import { localizedPath } from "@/i18n/routing";
import type { getShopCastRanking } from "@/server/guest/reviews";

export function RankingList({ entries, locale }: {
  entries: Awaited<ReturnType<typeof getShopCastRanking>>;
  locale: Locale;
}) {
  const t = guestMessages[locale].shop.ranking;
  return (
    <ol className="divide-y">
      {entries.map(({ castId, stageName, count, average, photo }, index) => (
        <li key={castId}>
          <Link href={localizedPath(`/girl/${castId}`, locale)} className="flex items-center gap-3 py-2 hover:text-accent">
            <span className={`w-8 shrink-0 text-center text-xl font-bold ${index < 3 ? "text-accent" : "text-muted"}`}>
              {index + 1}
            </span>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo.src} srcSet={photo.srcSet} sizes="48px" width={photo.width} height={photo.height} alt={`${stageName}の写真`} loading="lazy"
                className="aspect-[3/4] w-12 shrink-0 rounded object-cover" />
            ) : (
              <div aria-hidden="true" className="flex aspect-[3/4] w-12 shrink-0 items-center justify-center rounded bg-gradient-to-b from-[#3a2433] to-[#6e1a38] font-display font-bold text-white">
                {stageName.slice(0, 1)}
              </div>
            )}
            <span className="min-w-0 break-words font-bold">{stageName}</span>
            <span className="ml-auto shrink-0 text-right tabular-nums">
              <span className="font-bold text-accent">★{average.toFixed(1)}</span>{" "}
              <span className="text-sm text-muted">（{t.count(count)}）</span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
