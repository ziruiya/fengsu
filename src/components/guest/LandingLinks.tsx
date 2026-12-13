import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import type { LandingLink } from "@/server/guest/station";

/** 着陆页之间的内链（業種 / 駅）。没有链接就不输出标题，避免空节 */
export function LandingLinks({ title, links, locale }: { title: string; links: LandingLink[]; locale: Locale }) {
  if (links.length === 0) return null;
  return (
    <nav aria-label={title}>
      <h2 className="g-h2">{title}</h2>
      <ul className="flex flex-wrap gap-2 text-sm">
        {links.map((l) => (
          <li key={l.path}>
            <Link href={localizedPath(l.path, locale)} className="inline-block rounded-full border bg-surface px-4 py-2 hover:border-accent/50 hover:text-accent">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
