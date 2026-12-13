import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireCast } from "@/lib/auth/session";
import { getMyProfile, type MyProfile } from "@/server/cast/portal";
import { listMySubmissions, type MySubmission } from "@/server/content/submissions";
import { formatTokyo } from "@/lib/time/tokyo";
import { videoLimits } from "@/server/media/video";
import { videoMessages } from "@/i18n/messages/video";
import { VideoUpload } from "./VideoUpload";
import { getLocale } from "@/i18n/server";
import { castMessages, type CastMessages } from "@/i18n/messages/cast";
import { Badge, CastFrame, pickResult } from "../ui";
import { submitPhotoAction, submitProfileAction, withdrawSubmissionAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: castMessages[await getLocale()].titles.profile };
}

export default function CastProfilePage({ searchParams }: PageProps<"/cast/profile">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm">…</p>}>
      <ProfileContent searchParams={searchParams} />
    </Suspense>
  );
}

const input = "mt-1 w-full rounded border px-3 py-2 text-base";
const button = "rounded bg-accent px-4 py-2 text-sm font-bold text-white";

async function ProfileContent({ searchParams }: { searchParams: PageProps<"/cast/profile">["searchParams"] }) {
  const user = await requireCast();
  const locale = await getLocale();
  const tc = castMessages[locale];
  const t = tc.profile;
  const [profile, submissions] = await Promise.all([getMyProfile(user.castId), listMySubmissions(user)]);
  if (!profile) notFound();

  const limits = videoLimits();
  return (
    <CastFrame user={user} locale={locale} current="profile" result={pickResult(await searchParams)}>
      <CurrentProfile t={t} profile={profile} />

      <section aria-labelledby="edit-profile" className="rounded border bg-white p-4">
        <h2 id="edit-profile" className="font-bold">
          {t.editTitle}
        </h2>
        <p className="mt-1 text-xs text-gray-600">{t.editHelp}</p>
        <form action={submitProfileAction} className="mt-3 space-y-3 text-sm">
          <label className="block">
            {t.stageName}
            <input name="stage_name" defaultValue={profile.stageName} maxLength={20} required className={input} />
          </label>
          <div className="flex gap-3">
            <label className="block flex-1">
              {t.age}
              <input name="age" type="number" inputMode="numeric" min={18} max={99} defaultValue={profile.age ?? ""} className={input} />
            </label>
            <label className="block flex-1">
              {t.heightCm}
              <input
                name="height_cm"
                type="number"
                inputMode="numeric"
                min={120}
                max={200}
                defaultValue={profile.heightCm ?? ""}
                className={input}
              />
            </label>
          </div>
          <label className="block">
            {t.catchCopy}
            <input name="catch_copy" defaultValue={profile.catchCopy ?? ""} maxLength={60} className={input} />
          </label>
          <Consent name="consent" text={t.consentProfile} />
          <button className={button}>{t.submitProfile}</button>
        </form>
      </section>

      <section aria-labelledby="upload-photo" className="rounded border bg-white p-4">
        <h2 id="upload-photo" className="font-bold">
          {t.photoTitle}
        </h2>
        <p className="mt-1 text-xs text-gray-600">{t.photoHelp}</p>
        <form action={submitPhotoAction} className="mt-3 space-y-3 text-sm">
          <label className="block">
            {t.photoFile}
            <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required className="mt-1 block w-full text-sm" />
          </label>
          <label className="block">
            {t.caption}
            <input name="caption" maxLength={60} className={input} />
          </label>
          <Consent name="consent" text={t.consentPhoto} />
          <button className={button}>{t.submitPhoto}</button>
        </form>
      </section>

      <VideoUpload locale={locale} maxBytes={limits.bytes} maxSeconds={limits.seconds} />

      <section aria-labelledby="history">
        <h2 id="history" className="font-bold">
          {t.historyTitle}
        </h2>
        {submissions.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600">{t.historyEmpty}</p>
        ) : (
          <ul className="mt-2 divide-y rounded border bg-white">
            {submissions.map((x) => (
              <SubmissionItem key={x.id} tc={tc} item={x} videoLabel={videoMessages[locale].title} />
            ))}
          </ul>
        )}
      </section>
    </CastFrame>
  );
}

function CurrentProfile({ t, profile }: { t: CastMessages["profile"]; profile: MyProfile }) {
  const rows: [string, string][] = [
    [t.stageName, profile.stageName],
    [t.age, profile.age === null ? t.empty : t.ageValue(profile.age)],
    [t.heightCm, profile.heightCm === null ? t.empty : t.heightValue(profile.heightCm)],
    [t.catchCopy, profile.catchCopy || t.empty],
  ];
  return (
    <section aria-labelledby="current-profile" className="rounded border bg-white p-4">
      <h2 id="current-profile" className="font-bold">
        {t.currentTitle}
        <Badge tone={profile.profilePublic ? "ok" : "muted"}>{profile.profilePublic ? t.published : t.unpublished}</Badge>
      </h2>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-gray-600">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Consent({ name, text }: { name: string; text: string }) {
  return (
    <label className="flex items-start gap-2">
      <input type="checkbox" name={name} value="1" required className="mt-1" />
      <span>{text}</span>
    </label>
  );
}

const STATUS_TONE = { pending: "warn", approved: "ok", rejected: "muted", withdrawn: "muted", taken_down: "muted" } as const;

function SubmissionItem({ tc, item: x, videoLabel }: { tc: CastMessages; item: MySubmission; videoLabel: string }) {
  const t = tc.profile;
  const statusLabel = x.kind === "profile" && x.status === "approved" ? t.profileApproved : t.status[x.status];
  const changes: [string, string][] = x.profile
    ? (
        [
          [t.stageName, x.profile.stage_name],
          [t.age, x.profile.age === undefined ? undefined : t.ageValue(x.profile.age)],
          [t.heightCm, x.profile.height_cm === undefined ? undefined : t.heightValue(x.profile.height_cm)],
          [t.catchCopy, x.profile.catch_copy === undefined ? undefined : x.profile.catch_copy || t.empty],
        ] as [string, string | undefined][]
      ).filter((r): r is [string, string] => r[1] !== undefined)
    : [];
  return (
    <li className="flex gap-3 px-3 py-3 text-sm">
      {x.previewUrl && x.kind === "video" && (
        <video src={x.previewUrl} controls preload="none" aria-label={videoLabel} className="w-36 self-start rounded bg-black" />
      )}
      {x.previewUrl && x.kind === "photo" && (
        // 预览走鉴权路由（本人/审核人以外 404），不经 next/image 的公开优化缓存
        // eslint-disable-next-line @next/next/no-img-element
        <img src={x.previewUrl} alt={t.previewAlt} className="h-20 w-20 shrink-0 rounded object-cover" loading="lazy" />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p>
          <span className="font-bold">{x.kind === "video" ? videoLabel : x.kind === "photo" ? t.kindPhoto : t.kindProfile}</span>
          <Badge tone={STATUS_TONE[x.status]}>{statusLabel}</Badge>
          <span className="ml-2 text-xs text-gray-500">{t.submittedAt(formatTokyo(x.submittedAt))}</span>
        </p>
        {changes.length > 0 && (
          <ul className="text-xs text-gray-700">
            {changes.map(([k, v]) => (
              <li key={k}>
                {k}：{v}
              </li>
            ))}
          </ul>
        )}
        {x.caption && <p className="text-xs text-gray-700">{x.caption}</p>}
        {x.rejectReason && <p className="text-xs text-red-700">{t.rejectReason(x.rejectReason)}</p>}
        {x.takenDownReason && <p className="text-xs text-gray-600">{t.takenDownReason(x.takenDownReason)}</p>}
        {x.status === "pending" && (
          <form action={withdrawSubmissionAction}>
            <input type="hidden" name="submissionId" value={x.id} />
            <button className="text-xs text-gray-700 underline">{t.withdraw}</button>
          </form>
        )}
        {x.status === "approved" && x.kind !== "profile" && (
          <details className="text-xs">
            <summary className="cursor-pointer text-red-700 underline">{t.withdrawConsent}</summary>
            <form action={withdrawSubmissionAction} className="mt-2 space-y-2 rounded border border-red-200 bg-red-50 p-2">
              <p>{t.withdrawConsentConfirm}</p>
              <input type="hidden" name="submissionId" value={x.id} />
              <button className="rounded bg-red-700 px-3 py-1 font-bold text-white">{t.withdrawConsentGo}</button>
            </form>
          </details>
        )}
      </div>
    </li>
  );
}
