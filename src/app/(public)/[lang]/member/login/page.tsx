import { Suspense } from "react";
import { Loading } from "@/components/guest/ui";
import { memberMessages } from "@/i18n/messages/member";
import { privateRobots } from "@/lib/site";
import { localeOf } from "@/server/guest/locale";
import { AuthPage } from "../AuthPage";

type Props = PageProps<"/[lang]/member/login">;

export async function generateMetadata({ params }: Props) {
  return { title: memberMessages[await localeOf(params)].login, robots: privateRobots };
}

export default async function Page({ params, searchParams }: Props) {
  const locale = await localeOf(params);
  return <Suspense fallback={<Loading />}><AuthPage locale={locale} mode="login" searchParams={searchParams} /></Suspense>;
}
