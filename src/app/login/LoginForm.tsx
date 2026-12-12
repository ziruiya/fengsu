"use client";

import { useActionState } from "react";
import { login, type LoginState } from "./actions";

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, undefined);
  return (
    <form action={action} className="space-y-4">
      {next && <input type="hidden" name="next" value={next} />}
      <label className="block text-sm">
        ログインID
        <input name="loginId" autoComplete="username" required className="mt-1 w-full rounded border p-2" />
      </label>
      <label className="block text-sm">
        パスワード
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="mt-1 w-full rounded border p-2"
        />
      </label>
      {state?.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="w-full rounded bg-accent py-2 font-bold text-white">
        {pending ? "ログイン中…" : "ログイン"}
      </button>
    </form>
  );
}
