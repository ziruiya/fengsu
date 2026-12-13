"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Feed = {
  cursor: number;
  newHolds: { bookingNo: number; castName: string; channel: string }[];
  awaiting: number;
  overdueFirstCall: number;
  nearDeadline: number;
  waitlistVersion: string;
};

const POLL_MS = 10_000;

export type LedgerAlarmLabels = {
  enableSound: string;
  newHolds: string;
  listSep: string;
  close: string;
};

/**
 * 新单提醒（画面 + 提示音 + 标签页标题计数）。每 10 秒轮询本店增量摘要（不含电话等个人信息），
 * 有新的仮予約或首拨超时/截止临近时响铃并刷新台账。浏览器要求先有一次用户操作才能出声，
 * 所以首次进台账显示「开启提示音」按钮。文案由服务端按当前语言传入。
 */
export function LedgerAlarm({
  feedUrl,
  initialCursor,
  initialAwaiting,
  initialWaitlistVersion,
  labels,
}: {
  feedUrl: string;
  initialCursor: number;
  initialAwaiting: number;
  initialWaitlistVersion: string;
  labels: LedgerAlarmLabels;
}) {
  const router = useRouter();
  const cursor = useRef(initialCursor);
  const waitlistVersion = useRef(initialWaitlistVersion);
  const audio = useRef<AudioContext | null>(null);
  const warned = useRef({ overdue: 0, near: 0 });
  const [soundOn, setSoundOn] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [awaiting, setAwaiting] = useState(initialAwaiting);

  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s*/, "");
    document.title = awaiting > 0 ? `(${awaiting}) ${base}` : base;
  }, [awaiting]);

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const res = await fetch(`${feedUrl}?since=${cursor.current}`, { cache: "no-store" });
        if (!res.ok || stopped) return;
        const feed = (await res.json()) as Feed;
        const changed = feed.cursor !== cursor.current || feed.waitlistVersion !== waitlistVersion.current;
        waitlistVersion.current = feed.waitlistVersion;
        cursor.current = feed.cursor;
        setAwaiting(feed.awaiting);
        let ring = false;
        if (feed.newHolds.length > 0) {
          ring = true;
          setBanner(`${labels.newHolds} ${feed.newHolds.map((h) => `No.${h.bookingNo}（${h.castName}）`).join(labels.listSep)}`);
        }
        if (feed.overdueFirstCall > warned.current.overdue || feed.nearDeadline > warned.current.near) ring = true;
        warned.current = { overdue: feed.overdueFirstCall, near: feed.nearDeadline };
        if (ring) beep(audio.current);
        if (changed || ring) router.refresh();
      } catch {
        // 网络抖动：下次轮询再试
      }
    };
    const id = setInterval(tick, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [feedUrl, router, labels]);

  return (
    <div className="space-y-2">
      {!soundOn && (
        <button
          type="button"
          className="rounded border border-accent px-3 py-1 text-sm text-accent"
          onClick={() => {
            audio.current = new AudioContext();
            beep(audio.current);
            setSoundOn(true);
          }}
        >
          {labels.enableSound}
        </button>
      )}
      {banner && (
        <div role="alert" className="flex items-center justify-between rounded border border-amber-400 bg-amber-50 p-3 text-sm">
          <span>{banner}</span>
          <button type="button" className="underline" onClick={() => setBanner(null)}>
            {labels.close}
          </button>
        </div>
      )}
    </div>
  );
}

function beep(ctx: AudioContext | null) {
  if (!ctx) return;
  const t = ctx.currentTime;
  for (const [i, freq] of [880, 660, 880].entries()) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.2, t + i * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.25 + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t + i * 0.25);
    osc.stop(t + i * 0.25 + 0.22);
  }
}
