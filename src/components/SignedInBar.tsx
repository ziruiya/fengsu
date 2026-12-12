import { logout } from "@/app/login/actions";
import type { SessionUser } from "@/server/authz";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { LanguageSwitcher } from "./LanguageSwitcher";

/** 登录条：区域名、本人、角色、语言切换、退出。area 由调用方按当前语言传入。 */
export function SignedInBar({ user, area, locale = DEFAULT_LOCALE }: { user: SessionUser; area: string; locale?: Locale }) {
  const t = commonMessages[locale];
  const roles = [...new Set(user.roles.map((r) => t.roles[r.role]))].join(t.listSep);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-gray-50 px-4 py-2 text-sm">
      <span>
        <b>{area}</b>
        <span className="ml-3">{user.displayName}</span>
        <span className="ml-2 text-gray-500">{roles}</span>
      </span>
      <span className="flex items-center gap-3">
        <LanguageSwitcher locale={locale} label={t.language} />
        <form action={logout}>
          <button type="submit" className="underline">
            {t.logout}
          </button>
        </form>
      </span>
    </div>
  );
}
