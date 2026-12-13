import { registrationMessages } from "@/i18n/messages/member";
import { localeOf } from "@/server/guest/locale";

export default async function Page({ params }: PageProps<"/[lang]/member/privacy">) {
  const t = registrationMessages[await localeOf(params)];
  return (
    <article className="g-card mx-auto max-w-md space-y-3 p-4">
      <h1 className="text-2xl font-bold">{t.privacy}</h1>
      <p>{t.privacyText}</p>
    </article>
  );
}
