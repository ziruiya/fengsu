"use client";

import { useActionState } from "react";
import type { RevealState } from "@/app/admin/shops/[shopId]/bookings/[bookingId]/actions";

/** 遮盖号码 + 「番号を表示」。完整号码只存在于当次页面状态，刷新即消失；每次显示都会留痕。 */
export function RevealPhone({
  masked,
  shopId,
  bookingId,
  action,
  labels,
}: {
  masked: string;
  shopId: string;
  bookingId: string;
  action: (prev: RevealState, f: FormData) => Promise<RevealState>;
  labels: { reveal: string; revealed: string; forbidden: string; notFound: string };
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  if (state?.phone) {
    return (
      <span>
        <a href={`tel:${state.phone}`} className="font-mono text-lg text-accent underline">
          {state.phone}
        </a>
        <span className="ml-2 text-xs text-gray-500">{labels.revealed}</span>
      </span>
    );
  }
  return (
    <form action={formAction} className="inline">
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="bookingId" value={bookingId} />
      <span className="font-mono text-lg">{masked}</span>
      <button type="submit" disabled={pending} className="ml-3 rounded border px-2 py-0.5 text-xs">
        {labels.reveal}
      </button>
      {state?.error && (
        <span className="ml-2 text-xs text-red-700">{state.error === "forbidden" ? labels.forbidden : labels.notFound}</span>
      )}
    </form>
  );
}
