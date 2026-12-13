"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { PublicCastPhoto } from "@/server/content/submissions";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";

/**
 * 女孩页写真画廊：CSS columns 瀑布流＋手写灯箱（不引新依赖）。
 * 首图是页首主视觉，由页面单独渲染，不进画廊（页面传 slice(1) 后的数组）。
 * alt 口径与旧网格一致：caption 优先，无 caption 时用 photoAlt(名前, 通し番号)。
 */
export function CastGallery({
  photos,
  altPrefix,
  locale,
  photoIndexOffset = 1,
}: {
  photos: PublicCastPhoto[];
  /** alt 前缀＝源氏名（caption が無い写真の alt 生成に使う） */
  altPrefix: string;
  locale: Locale;
  /** alt の通し番号オフセット（首图を 1 枚目として数えるためページ側で指定） */
  photoIndexOffset?: number;
}) {
  const t = guestMessages[locale].cast;
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(new Set());
  const count = photos.length;

  const altOf = useCallback(
    (p: PublicCastPhoto, i: number) => p.caption ?? t.photoAlt(altPrefix, i + photoIndexOffset),
    [altPrefix, photoIndexOffset, t],
  );

  const close = useCallback(() => setOpenIndex(null), []);
  const step = useCallback(
    (dir: 1 | -1) => setOpenIndex((cur) => (cur === null ? cur : (cur + dir + count) % count)),
    [count],
  );

  // 灯箱打开中：锁定 body 滚动＋Esc／方向键操作。卸载・关闭时恢复。
  useEffect(() => {
    if (openIndex === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [openIndex, close, step]);

  if (count === 0) return null;
  const current = openIndex !== null ? photos[openIndex] : null;

  return (
    <>
      <div className="columns-2 gap-2.5 [&>button]:mb-2.5">
        {photos.map((p, i) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setOpenIndex(i)}
            aria-label={altOf(p, i)}
            className="block w-full overflow-hidden rounded-[2px] bg-line"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={p.src}
              srcSet={p.srcSet}
              sizes="(min-width: 640px) 33vw, 50vw"
              width={p.width}
              height={p.height}
              alt={altOf(p, i)}
              loading="lazy"
              onLoad={() => setLoaded((s) => (s.has(i) ? s : new Set(s).add(i)))}
              className={`h-auto w-full transition duration-500 ${loaded.has(i) ? "scale-100 opacity-100 blur-0" : "scale-105 opacity-0 blur-sm"}`}
            />
          </button>
        ))}
      </div>

      {current && openIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={altOf(current, openIndex)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/95"
          onClick={close}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={current.src}
            srcSet={current.srcSet}
            sizes="100vw"
            width={current.width}
            height={current.height}
            alt={altOf(current, openIndex)}
            className="max-h-full max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            onClick={close}
            aria-label={t.galleryClose}
            className="absolute top-3 right-3 flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10"
          >
            <X size={24} aria-hidden="true" />
          </button>
          {count > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); step(-1); }}
                aria-label={t.galleryPrev}
                className="absolute top-1/2 left-2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-white hover:bg-white/10"
              >
                <ChevronLeft size={28} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); step(1); }}
                aria-label={t.galleryNext}
                className="absolute top-1/2 right-2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-white hover:bg-white/10"
              >
                <ChevronRight size={28} aria-hidden="true" />
              </button>
            </>
          )}
          <p className="absolute bottom-4 left-1/2 -translate-x-1/2 text-sm text-white tabular-nums" aria-live="polite">
            {t.galleryCount(openIndex + 1, count)}
          </p>
        </div>
      )}
    </>
  );
}
