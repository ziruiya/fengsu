"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { isLocale, DEFAULT_LOCALE } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestUiMessages } from "@/i18n/messages/guest-ui";

/** 公开页渲染出错时的页面：说明怎么办，给「重试」和「回店铺列表」两条路 */
export default function GuestError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const lang = useParams<{ lang?: string }>().lang;
  const locale = isLocale(lang) ? lang : DEFAULT_LOCALE;
  const t = guestUiMessages[locale].error;
  return (
    <div role="alert" className="mx-auto max-w-md space-y-4 py-12 text-center">
      <h1 className="text-xl font-bold">{t.title}</h1>
      <p className="text-sm text-muted">{t.body}</p>
      <button type="button" onClick={reset} className="g-btn g-btn-primary w-full">
        {t.retry}
      </button>
      <Link href={localizedPath("/", locale)} className="g-btn g-btn-ghost w-full">
        {t.home}
      </Link>
    </div>
  );
}
