"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { Locale } from "@/i18n/config";
import { videoMessages } from "@/i18n/messages/video";

const UPLOAD_ERRORS = ["video_too_large", "video_too_long", "invalid_video", "video_unavailable", "too_many_pending_videos"] as const;

export function VideoUpload({ locale, maxBytes, maxSeconds }: { locale: Locale; maxBytes: number; maxSeconds: number }) {
  const t = videoMessages[locale];
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("video");
    if (!(file instanceof File) || !file.size || data.get("consent") !== "1") return;
    if (file.size > maxBytes) {
      setMessage(t.video_too_large);
      return;
    }
    setPending(true);
    setMessage("");
    try {
      const response = await fetch("/cast/profile/video", {
        method: "POST", headers: { "x-video-consent": "1", "Content-Type": "application/octet-stream" }, body: file,
      });
      if (response.ok) {
        form.reset();
        setMessage(t.submitted);
        router.refresh();
      } else {
        const { error } = await response.json();
        const code = UPLOAD_ERRORS.find((known) => known === error);
        setMessage(code ? t[code] : t.failed);
      }
    } catch {
      setMessage(t.failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="upload-video" className="rounded border bg-white p-4">
      <h2 id="upload-video" className="font-bold">{t.upload}</h2>
      <form onSubmit={submit} className="mt-3 space-y-3 text-sm">
        <label className="block">
          {t.limits((maxBytes / (1024 * 1024)).toLocaleString(locale, { maximumFractionDigits: 2 }), maxSeconds)}
          <input name="video" type="file" accept="video/mp4,video/webm,.mp4,.webm" required className="mt-1 block w-full" />
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="consent" value="1" required />
          {t.consent}
        </label>
        <button disabled={pending} className="rounded bg-accent px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          {pending ? t.sending : t.send}
        </button>
        <p role="status">{message}</p>
      </form>
    </section>
  );
}
