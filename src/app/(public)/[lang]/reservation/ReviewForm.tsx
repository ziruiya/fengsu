"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import { reviewMessages } from "@/i18n/messages/reviews";
import { submitReviewAction, type ReviewFormState } from "./review-actions";

export function ReviewForm({ locale, refNumber, last4, dimensions }: {
  locale: Locale;
  refNumber: string;
  last4?: string;
  dimensions: { code: string; label: string }[];
}) {
  const [state, action, pending] = useActionState<ReviewFormState, FormData>(
    submitReviewAction.bind(null, locale, refNumber, last4 ?? null), undefined,
  );
  const t = reviewMessages[locale];
  if (state === "submitted") return <p role="status" className="g-ok">{t.pending}</p>;
  const scores = [5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>);
  return (
    <form action={action} className="space-y-2 border-t pt-3">
      <h3 className="font-bold">{t.write}</h3>
      {state && <p role="alert" className="g-alert">{t[state]}</p>}
      <label className="block text-sm">{t.rating}
        <select required name="rating" defaultValue="" className="g-field">
          <option value="" disabled>—</option>{scores}
        </select>
      </label>
      <label className="block text-sm">{t.body}
        <textarea required name="body" maxLength={2000} className="g-field" />
      </label>
      {dimensions.map((dimension) => (
        <label key={dimension.code} className="block text-sm">{dimension.label}（{t.optional}）
          <select name={`dimension:${dimension.code}`} className="g-field">
            <option value="">—</option>{scores}
          </select>
        </label>
      ))}
      <button disabled={pending} className="g-btn g-btn-primary">{t.submit}</button>
    </form>
  );
}
