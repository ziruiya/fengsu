import { BookingReviewQueue } from "@/components/admin/BookingReviewQueue";
import { canAccessShop } from "@/server/authz";
import type { Metadata } from "next";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { formatTokyo } from "@/lib/time/tokyo";
import { AdminShell, Flash, Loading, StatusBadge } from "@/components/admin/AdminShell";
import { shopScope } from "@/server/admin/ledger";
import { listPublishedDiaries, listPublishedPhotos, listPublishedVideos, listReviewQueue, type ReviewItem } from "@/server/content/submissions";
import { diaryMessages } from "@/i18n/messages/diary";
import { videoMessages } from "@/i18n/messages/video";
import type { Locale } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { adminMessages, type AdminMessages } from "@/i18n/messages/admin";
import { readFlash } from "../flash";
import { approveSubmissionAction, rejectSubmissionAction, takeDownSubmissionAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].titles.review };
}

export default function ReviewPage(props: PageProps<"/admin/shops/[shopId]/review">) {
  return (
    <Suspense fallback={<Loading />}>
      <ReviewContent {...props} />
    </Suspense>
  );
}

/**
 * 资料/照片审核后发布（计划书 §5.2、设计稿 §8）。审核人＝所属店店长或本部；
 * 照片预览走私有地址（只有本人与审核人能取），通过后才生成去元数据的公开派生图。
 */
async function ReviewContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/review">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId, ["manager", "hq"]);
  const locale = await getLocale();
  const t = adminMessages[locale];
  const R = t.review;
  const { ok, err } = await readFlash(searchParams);
  const scope = shopScope(shop);
  const V = videoMessages[locale];
  const [queue, published, diaries, videos] = await Promise.all([
    listReviewQueue(user, scope),
    listPublishedPhotos(user, scope),
    listPublishedDiaries(user, scope),
    listPublishedVideos(user, scope),
  ]);
  const hidden = (id: string) => (
    <>
      <input type="hidden" name="shopId" value={shop.id} />
      <input type="hidden" name="submissionId" value={id} />
    </>
  );

  return (
    <AdminShell user={user} shop={shop} active="review" locale={locale}>
      <Flash ok={ok} err={err} locale={locale} />
      <h1 className="text-xl font-bold">{R.heading}</h1>
      <p className="text-xs text-gray-600">{R.help}</p>

      {canAccessShop(user, scope, ["manager"]) && (
        <BookingReviewQueue user={user} locale={locale} stage="shop" shop={scope} saved={(await searchParams).reviewSaved} />
      )}
      <section className="space-y-3">
        <h2 className="font-bold">{R.queue(queue?.length ?? 0)}</h2>
        {!queue || queue.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-sm text-gray-400">{R.queueNone}</p>
        ) : (
          queue.map((item) => <QueueItem key={item.id} item={item} locale={locale} t={t} video={V} hidden={hidden(item.id)} />)
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">{R.published(published?.length ?? 0)}</h2>
        {!published || published.length === 0 ? (
          <p className="rounded border border-dashed p-3 text-sm text-gray-400">{R.publishedNone}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {published.map((p) => (
              <li key={p.id} className="space-y-2 rounded border p-3 text-sm">
                {/* eslint-disable-next-line @next/next/no-img-element -- 已是去元数据的 webp 派生图，不经 next/image 再处理 */}
                <img src={p.publicUrl} alt={p.caption ?? p.stageName} className="h-48 w-full rounded object-cover" />
                <div>
                  <b>{p.stageName}</b> <span className="text-xs text-gray-500">{R.approvedAt(formatTokyo(p.reviewedAt))}</span>
                </div>
                {p.caption && <p className="text-xs text-gray-600">{p.caption}</p>}
                <form action={takeDownSubmissionAction} className="flex gap-1">
                  {hidden(p.id)}
                  <input
                    name="reason"
                    required
                    placeholder={R.takeDownReason}
                    className="min-w-0 flex-1 rounded border p-1 text-xs"
                  />
                  <button className="rounded border border-red-400 px-2 py-1 text-xs text-red-700">{R.takeDown}</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
      {!!diaries?.length && (
        <section className="space-y-3">
          <h2 className="font-bold">{diaryMessages[locale].published}</h2>
          <ul className="divide-y">
            {diaries.map((d) => (
              <li key={d.id} className="space-y-2 py-2 text-sm">
                <p><b>{d.stageName}</b> · {d.title} · {formatTokyo(d.reviewedAt)}</p>
                <form action={takeDownSubmissionAction} className="flex gap-1">
                  {hidden(d.id)}
                  <input name="reason" required placeholder={R.takeDownReason} className="min-w-0 flex-1 rounded border p-1" />
                  <button className="rounded border border-red-400 px-2 py-1 text-red-700">{R.takeDown}</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      {videos && videos.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold">{V.published(videos.length)}</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((v) => (
              <li key={v.id} className="space-y-2 rounded border p-3 text-sm">
                <video src={v.publicUrl} controls preload="none" aria-label={v.stageName} className="h-48 w-full rounded bg-black" />
                <p><b>{v.stageName}</b> <span className="text-xs text-gray-500">{R.approvedAt(formatTokyo(v.reviewedAt))}</span></p>
                <form action={takeDownSubmissionAction} className="flex gap-1">
                  {hidden(v.id)}
                  <input name="reason" required placeholder={R.takeDownReason} className="min-w-0 flex-1 rounded border p-1 text-xs" />
                  <button className="rounded border border-red-400 px-2 py-1 text-xs text-red-700">{R.takeDown}</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AdminShell>
  );
}

function QueueItem({ item, locale, t, video, hidden }: { item: ReviewItem; locale: Locale; t: AdminMessages; video: typeof videoMessages.ja; hidden: React.ReactNode }) {
  const R = t.review;
  const D = diaryMessages[locale];
  const kindLabel = { diary: D.heading, photo: R.photo, profile: R.profile, video: video.title };
  return (
    <article className="space-y-3 rounded border p-4 text-sm">
      <header className="flex flex-wrap items-center gap-2">
        <StatusBadge label={kindLabel[item.kind]} tone={item.kind === "photo" || item.kind === "video" ? "blue" : "purple"} />
        <b>{item.stageName}</b>
        <span className="text-xs text-gray-500">{R.submitted(formatTokyo(item.submittedAt))}</span>
        <span className="text-xs text-gray-500">{R.consent(formatTokyo(item.consentAt))}</span>
      </header>

      {item.profileDiff && (
        <table className="w-full border-collapse text-sm">
          <thead className="bg-gray-50 text-xs text-gray-600">
            <tr>
              <th className="border p-2 text-left" />
              <th className="border p-2 text-left">{R.before}</th>
              <th className="border p-2 text-left">{R.after}</th>
            </tr>
          </thead>
          <tbody>
            {item.profileDiff.map((d) => (
              <tr key={d.field}>
                <th className="border p-2 text-left font-normal text-gray-600">{R.field[d.field] ?? d.field}</th>
                <td className="border p-2 whitespace-pre-wrap text-gray-500">{d.from ?? t.dash}</td>
                <td className="border bg-amber-50 p-2 whitespace-pre-wrap">{d.to}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {item.diary && (
        <div className="space-y-2">
          <p className="text-xs text-gray-600">{D[item.diary.audience]}</p>
          <h3 className="break-words font-bold">{item.diary.title}</h3>
          <p className="whitespace-pre-wrap break-words">{item.diary.body}</p>
        </div>
      )}

      {item.video && (
        <div className="mt-2 space-y-2">
          <video src={item.video.previewUrl} controls preload="none" aria-label={item.stageName} className="max-h-80 w-full rounded bg-black" />
          <p>{video.duration(Math.ceil(item.video.durationMs / 1000))}</p>
          {item.video.hadMetadata && <p className="rounded bg-amber-50 p-2 text-amber-900">{video.metadata}</p>}
        </div>
      )}

      {item.photo && (
        <div className="flex flex-wrap gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- 私有预览地址，需带登录 Cookie，不走 next/image 优化 */}
          <img src={item.photo.previewUrl} alt={item.stageName} className="max-h-80 rounded border object-contain" />
          <div className="space-y-1 text-xs">
            <p className="text-gray-600">{R.size(item.photo.width, item.photo.height)}</p>
            {item.photo.caption && <p>{item.photo.caption}</p>}
            {item.photo.hadGps && <p className="rounded bg-red-50 p-2 text-red-800">{R.gpsWarn}</p>}
            {item.photo.hadExif && !item.photo.hadGps && <p className="rounded bg-amber-50 p-2 text-amber-900">{R.exifWarn}</p>}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t pt-3">
        <form action={approveSubmissionAction}>
          {hidden}
          <button className="rounded bg-accent px-3 py-1.5 font-bold text-white">{R.approve}</button>
        </form>
        <form action={rejectSubmissionAction} className="flex flex-1 gap-1">
          {hidden}
          <input name="reason" required placeholder={R.rejectReason} className="min-w-0 flex-1 rounded border p-1" />
          <button className="rounded border px-3 py-1">{R.reject}</button>
        </form>
      </div>
    </article>
  );
}
