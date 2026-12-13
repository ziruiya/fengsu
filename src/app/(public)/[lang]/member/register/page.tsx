import { Suspense } from "react";
import { Loading } from "@/components/guest/ui";
import { memberMessages } from "@/i18n/messages/member";
import { privateRobots } from "@/lib/site";
import { localeOf } from "@/server/guest/locale";
import { AuthPage } from "../AuthPage";

type Props = PageProps<"/[lang]/member/register">;

export async function generateMetadata({ params }: Props) {
  return { title: memberMessages[await localeOf(params)].register, robots: privateRobots };
}

export default async function Page({ params, searchParams }: Props) {
  const locale = await localeOf(params);
  return <Suspense fallback={<Loading />}><AuthPage locale={locale} mode="register" searchParams={searchParams} /></Suspense>;
}
