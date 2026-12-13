import { Suspense } from "react";
import type { Metadata } from "next";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { HTML_LANG } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { authMessages } from "@/i18n/messages/auth";
import { LoginForm } from "./LoginForm";
import { ClearCastData } from "@/app/cast/CastPwa";

export async function generateMetadata(): Promise<Metadata> {
  return { title: authMessages[await getLocale()].title };
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-4 py-12">
      <Suspense fallback={null}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginContent({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const [{ next }, locale] = await Promise.all([searchParams, getLocale()]);
  const t = authMessages[locale];
  return (
    <div lang={HTML_LANG[locale]}>
      <ClearCastData />
      <div className="mb-4 flex justify-end">
        <LanguageSwitcher locale={locale} />
      </div>
      <h1 className="mb-1 text-xl font-bold">{t.heading}</h1>
      <p className="mb-6 text-xs text-gray-500">{t.lead}</p>
      <LoginForm next={typeof next === "string" ? next : undefined} t={t} />
    </div>
  );
}
