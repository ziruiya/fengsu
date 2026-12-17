import { decideReviewAction } from "@/app/admin/reviews/actions";
import type { Locale } from "@/i18n/config";
import { reviewMessages } from "@/i18n/messages/reviews";
import type { SessionUser } from "@/server/authz";
import { listReviewQueue, type ReviewStage } from "@/server/guest/reviews";

export async function BookingReviewQueue({ user, locale, stage, shop, saved }: {
  user: SessionUser;
  locale: Locale;
  stage: ReviewStage;
  shop: { id: string; corporationId: string };
  saved?: string | string[];
}) {
  const t = reviewMessages[locale];
  const queue = await listReviewQueue(user, stage, shop);
  const action = decideReviewAction.bind(null, stage);
  return (
    <section id="booking-reviews" className="space-y-3">
      {/* shop 阶段嵌在掲載審査页（已有 h1）下用 h2；hq 阶段独立成页用 h1 */}
      {stage === "shop" ? (
        <h2 className="text-xl font-bold">{t.shopReview}</h2>
      ) : (
        <h1 className="text-xl font-bold">{t.hqReview}</h1>
      )}
      {saved === "1" && <p role="status" className="text-sm text-green-800">{t.saved}</p>}
      {saved === "0" && <p role="alert" className="text-sm text-red-800">{t.failed}</p>}
      {queue.length === 0 && <p className="rounded border border-dashed p-3 text-sm text-gray-500">{t.queueEmpty}</p>}
      {queue.map((r) => (
        <article key={r.id} className="space-y-3 rounded border p-4 text-sm">
          <p className="font-bold">{r.stage_name} · {r.rating} / 5</p>
          <p className="whitespace-pre-wrap break-words">{r.body}</p>
          <div className="flex flex-wrap gap-3">
            <form action={action}>
              <input type="hidden" name="reviewId" value={r.id} />
              <input type="hidden" name="decision" value="approve" />
              <button className="rounded bg-accent px-3 py-1.5 font-bold text-white">{t.approve}</button>
            </form>
            <form action={action} className="flex flex-wrap gap-2">
              <input type="hidden" name="reviewId" value={r.id} />
              <input type="hidden" name="decision" value="reject" />
              <input required maxLength={500} name="reason" aria-label={t.reason} placeholder={t.reason} className="rounded border p-1" />
              <button className="rounded border px-3 py-1">{t.reject}</button>
            </form>
          </div>
        </article>
      ))}
    </section>
  );
}
