"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import { reviewMessages } from "@/i18n/messages/reviews";
import { formatTokyo } from "@/lib/time/tokyo";
import { waitlistTaskAction, type TaskState } from "./waitlist-actions";

export function WaitlistTask({ shopId, locale, task }: {
  shopId: string;
  locale: Locale;
  task: { id: string; cast: string; starts_at: Date; last4: string };
}) {
  const [state, action, pending] = useActionState<TaskState, FormData>(
    waitlistTaskAction.bind(null, shopId, task.id), undefined,
  );
  const t = reviewMessages[locale];
  return (
    <article className="space-y-2 rounded border p-3 text-sm">
      <p>{formatTokyo(task.starts_at)} · {task.cast} · {state?.phone ? <a className="underline" href={`tel:${state.phone}`}>{state.phone}</a> : `****${task.last4}`}</p>
      {state?.error && <p role="alert" className="text-red-800">{t.failed}</p>}
      <form action={action} className="flex flex-wrap gap-2">
        {!state?.phone && <button disabled={pending} name="operation" value="reveal" className="rounded border px-2 py-1">{t.reveal}</button>}
        <button disabled={pending} name="operation" value="contacted" className="rounded border px-2 py-1">{t.contacted}</button>
      </form>
    </article>
  );
}
