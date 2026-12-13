import Link from "next/link";
import { z } from "zod";
import { memberMessages } from "@/i18n/messages/member";
import { localizedPath } from "@/i18n/routing";
import type { Locale } from "@/i18n/config";
import { memberRegistrationCorporations } from "@/server/members";
import { MemberAuthForm } from "./MemberForms";
import { MemberRegistrationForm } from "./MemberRegistrationForm";

export async function AuthPage({ locale, mode, searchParams }: {
  locale: Locale;
  mode: "login" | "register";
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = memberMessages[locale];
  const [sp, corporations] = await Promise.all([searchParams, mode === "register" ? memberRegistrationCorporations() : []]);
  const girl = z.uuid().safeParse(sp.girl).data ?? "";
  const other = mode === "login" ? "register" : "login";
  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-2xl font-bold">{t[mode]}</h1>
      {mode === "register"
        ? <MemberRegistrationForm locale={locale} corporations={corporations} />
        : <MemberAuthForm locale={locale} girl={girl} />}
      <Link className="underline" href={localizedPath(`/member/${other}`, locale) + (girl ? `?girl=${girl}` : "")}>{t[other]}</Link>
    </div>
  );
}
