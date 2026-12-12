"use client";

import { useActionState } from "react";
import type { AuthMessages } from "@/i18n/messages/auth";
import { login, type LoginState } from "./actions";

export function LoginForm({ next, t }: { next?: string; t: AuthMessages }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, undefined);
  return (
    <form action={action} className="space-y-4">
      {next && <input type="hidden" name="next" value={next} />}
      <label className="block text-sm">
        {t.loginId}
        <input name="loginId" autoComplete="username" required className="mt-1 w-full rounded border p-2" />
      </label>
      <label className="block text-sm">
        {t.password}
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
          {t.errors[state.error]}
        </p>
      )}
      <button type="submit" disabled={pending} className="w-full rounded bg-accent py-2 font-bold text-white">
        {pending ? t.submitting : t.submit}
      </button>
    </form>
  );
}
