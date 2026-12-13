"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CastMessages } from "@/i18n/messages/cast";

/**
 * 女孩端 PWA 的客户端部分：注册 Service Worker、离线提示、安装入口、应用内提醒。
 * 提醒不接推送服务：页面（或已安装的应用）打开期间每分钟轮询 /cast/alerts，
 * 与本机记住的 id 集合比较，新出现的任务 / 待回答的応援就显示提示（允许通知时再弹系统通知）。
 * 本机只记 id，不记任何客人信息；退出登录后由登录页清除（ClearCastData）。
 */

type AlertState = { tasks: { bookingId: string; startsAt: string }[]; ouenPending: { shiftId: string; from: string }[] };
type Seen = { tasks: string[]; ouen: string[] };
type Toast = { key: string; text: string };

const POLL_MS = 60_000;
export const SEEN_KEY_PREFIX = "fs-cast-seen:";

const whenText = (iso: string, lang: string) =>
  new Intl.DateTimeFormat(lang, {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));

export function CastPwa({ castId, lang, t }: { castId: string; lang: string; t: CastMessages["pwa"] }) {
  const [offline, setOffline] = useState(false);
  const [installEvent, setInstallEvent] = useState<(Event & { prompt: () => Promise<void> }) | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [notifyState, setNotifyState] = useState<NotificationPermission | "unsupported">("unsupported");
  const [toasts, setToasts] = useState<Toast[]>([]);

  // Service Worker・离线・安装
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/cast-sw.js", { scope: "/cast" }).catch(() => {});
    const sync = () => setOffline(!navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as Event & { prompt: () => Promise<void> });
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    // 浏览器环境的初始状态在挂载后读取（服务端渲染时没有 navigator / Notification）
    const frame = requestAnimationFrame(() => {
      sync();
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      setIosHint(ios && !standalone && localStorage.getItem("fs-cast-ios-hint") !== "off");
      setNotifyState("Notification" in window ? Notification.permission : "unsupported");
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      window.removeEventListener("beforeinstallprompt", onPrompt);
    };
  }, []);

  const notify = useCallback(
    async (items: Toast[]) => {
      setToasts((cur) => [...items, ...cur].slice(0, 5));
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      const reg = await navigator.serviceWorker?.getRegistration("/cast");
      for (const it of items) {
        const opts = { body: it.text, tag: it.key, icon: "/cast/icon-192.png", data: { url: "/cast" } };
        if (reg) await reg.showNotification(t.notifyTitle, opts);
        else new Notification(t.notifyTitle, opts);
      }
    },
    [t.notifyTitle],
  );

  // 轮询提醒
  useEffect(() => {
    const key = SEEN_KEY_PREFIX + castId;
    let stopped = false;
    async function poll() {
      if (stopped || document.visibilityState === "hidden" || !navigator.onLine) return;
      let state: AlertState;
      try {
        const res = await fetch("/cast/alerts", { cache: "no-store" });
        if (!res.ok) return;
        state = await res.json();
      } catch {
        return;
      }
      const raw = localStorage.getItem(key);
      const seen: Seen | null = raw ? JSON.parse(raw) : null;
      const fresh: Toast[] = [];
      if (seen) {
        for (const x of state.ouenPending)
          if (!seen.ouen.includes(x.shiftId)) fresh.push({ key: `ouen-${x.shiftId}`, text: t.newOuen.replace("{when}", whenText(x.from, lang)) });
        for (const x of state.tasks)
          if (!seen.tasks.includes(x.bookingId))
            fresh.push({ key: `task-${x.bookingId}`, text: t.newTask.replace("{when}", whenText(x.startsAt, lang)) });
      }
      // 第一次（或清除后）只记住现状，不提醒
      localStorage.setItem(key, JSON.stringify({ tasks: state.tasks.map((x) => x.bookingId), ouen: state.ouenPending.map((x) => x.shiftId) }));
      const badge = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
      if (state.ouenPending.length > 0) badge.setAppBadge?.(state.ouenPending.length).catch(() => {});
      else badge.clearAppBadge?.().catch(() => {});
      if (fresh.length > 0) await notify(fresh);
    }
    poll();
    const timer = setInterval(poll, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [castId, lang, notify, t.newOuen, t.newTask]);

  const askNotify = async () => {
    if (!("Notification" in window)) return;
    setNotifyState(await Notification.requestPermission());
  };

  return (
    <div className="space-y-2">
      {offline && (
        <p role="status" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {t.offline}
        </p>
      )}
      {toasts.length > 0 && (
        <div role="alert" className="space-y-1 rounded border border-accent bg-pink-50 p-3 text-sm">
          {toasts.map((x) => (
            <p key={x.key}>{x.text}</p>
          ))}
          <div className="flex gap-4 pt-1">
            <Link href="/cast" className="font-bold text-accent underline" onClick={() => setToasts([])}>
              {t.open}
            </Link>
            <button type="button" className="text-gray-600 underline" onClick={() => setToasts([])}>
              {t.dismiss}
            </button>
          </div>
        </div>
      )}
      {(installEvent || iosHint || notifyState === "default" || notifyState === "denied") && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-700">
          {installEvent && (
            <button
              type="button"
              className="rounded border border-accent px-2 py-1 text-accent"
              onClick={async () => {
                await installEvent.prompt();
                setInstallEvent(null);
              }}
            >
              {t.install}
            </button>
          )}
          {notifyState === "default" && (
            <button type="button" className="rounded border px-2 py-1" onClick={askNotify}>
              {t.enableNotify}
            </button>
          )}
          {notifyState === "denied" && <span>{t.notifyBlocked}</span>}
          {iosHint && (
            <span>
              {t.iosHint}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  localStorage.setItem("fs-cast-ios-hint", "off");
                  setIosHint(false);
                }}
              >
                {t.dismiss}
              </button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** 登录页加载时清掉女孩端留在本机的页面缓存与提醒记录（退出登录、换人登录、会话过期都会来到登录页） */
export function ClearCastData() {
  useEffect(() => {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(SEEN_KEY_PREFIX)) localStorage.removeItem(k);
    }
    if ("caches" in window) {
      caches
        .keys()
        .then((keys) => Promise.all(keys.filter((k) => k.startsWith("fs-cast-pages-")).map((k) => caches.delete(k))))
        .catch(() => {});
    }
    navigator.serviceWorker?.controller?.postMessage("clear-cast-pages");
  }, []);
  return null;
}
