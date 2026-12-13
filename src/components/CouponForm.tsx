"use client";

import { useActionState, type ReactNode } from "react";

export type CouponFormState = { message?: string; code?: string; ok?: boolean };

export function CouponForm({ action, children, submit }: {
  action: (state: CouponFormState, form: FormData) => Promise<CouponFormState>;
  children: ReactNode;
  submit: string;
}) {
  const [state, run, pending] = useActionState(action, {});
  return <form action={run} className="space-y-3 rounded border p-3">
    {children}
    <button disabled={pending} className="rounded bg-accent px-3 py-2 text-sm text-white">{submit}</button>
    {state.message && <p role={state.ok ? "status" : "alert"}>{state.message}</p>}
    {state.code && <p role="status"><code className="select-all break-all">{state.code}</code></p>}
  </form>;
}
