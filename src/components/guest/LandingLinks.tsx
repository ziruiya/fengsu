import Link from "next/link";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import type { LandingLink } from "@/server/guest/station";

/** 着陆页之间的内链（業種 / 駅）。没有链接就不输出标题，避免空节 */
export function LandingLinks({ title, links, locale }: { title: string; links: LandingLink[]; locale: Locale }) {
  if (links.length === 0) return null;
  return (
    <nav aria-label={title} className="space-y-2">
      <h2 className="text-base font-bold">{title}</h2>
      <ul className="flex flex-wrap gap-2 text-sm">
        {links.map((l) => (
          <li key={l.path}>
            <Link href={localizedPath(l.path, locale)} className="inline-block rounded border px-3 py-2 text-accent underline">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
