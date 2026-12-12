import "server-only";
import { notFound } from "next/navigation";
import { isLocale, type Locale } from "@/i18n/config";

/** 公开页 [lang] 段 → Locale（只有 ja / zh；其他值 404） */
export async function localeOf(params: Promise<{ lang: string }>): Promise<Locale> {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return lang;
}

export { PUBLIC_PATH_HEADER } from "@/lib/site";
