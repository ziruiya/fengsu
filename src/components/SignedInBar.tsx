import { logout } from "@/app/login/actions";
import { ROLE_LABELS, type SessionUser } from "@/server/authz";

export function SignedInBar({ user, area }: { user: SessionUser; area: string }) {
  const roles = [...new Set(user.roles.map((r) => ROLE_LABELS[r.role]))].join("・");
  return (
    <div className="flex items-center justify-between border-b bg-gray-50 px-4 py-2 text-sm">
      <span>
        <b>{area}</b>
        <span className="ml-3">{user.displayName}</span>
        <span className="ml-2 text-gray-500">{roles}</span>
      </span>
      <form action={logout}>
        <button type="submit" className="underline">
          ログアウト
        </button>
      </form>
    </div>
  );
}
