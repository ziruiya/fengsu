/*
 * 女孩端 Service Worker（scope /cast）。docs/cast-portal.md「PWA」节。
 * 缓存方针——个人信息尽量不落到设备上：
 *   - 只缓存「出勤表」页（/cast/schedule），离线时显示最后一次在线打开的内容；
 *   - 今日任务、報酬、プロフ、提醒接口一律不缓存（离线时显示离线页）；
 *   - /_next/static 与图标等无个人信息的静态资源缓存；
 *   - 会话失效（被重定向到 /login）时清空页面缓存；登录页加载时也会清空（见 ClearCastData）。
 */
const VERSION = "v1";
const STATIC_CACHE = `fs-cast-static-${VERSION}`;
const PAGE_CACHE = `fs-cast-pages-${VERSION}`;
const OFFLINE_URL = "/cast/offline.html";
const PRECACHE = [OFFLINE_URL, "/cast/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("fs-cast-") && k !== STATIC_CACHE && k !== PAGE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isSchedule = (url) => url.pathname === "/cast/schedule";

/** 缓存键去掉一次性的结果码（?ok= / ?err=） */
function pageKey(url) {
  const u = new URL(url);
  u.searchParams.delete("ok");
  u.searchParams.delete("err");
  return u.toString();
}

async function navigate(request) {
  const url = new URL(request.url);
  try {
    const res = await fetch(request);
    if (new URL(res.url).pathname === "/login") {
      await caches.delete(PAGE_CACHE);
    } else if (isSchedule(url) && res.ok && isSchedule(new URL(res.url))) {
      const cache = await caches.open(PAGE_CACHE);
      await cache.put(pageKey(request.url), res.clone());
    }
    return res;
  } catch {
    if (isSchedule(url)) {
      const cache = await caches.open(PAGE_CACHE);
      const hit = (await cache.match(pageKey(request.url))) || (await cache.match(new URL("/cast/schedule", url).toString()));
      if (hit) return hit;
    }
    return (await caches.match(OFFLINE_URL)) || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && url.pathname.startsWith("/cast")) {
    event.respondWith(navigate(request));
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || /^\/cast\/(icon-|apple-touch-icon)/.test(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok) cache.put(request, res.clone());
        return res;
      }),
    );
  }
  // 其余（RSC 数据、/cast/alerts、媒体预览等）不经缓存，直接走网络
});

self.addEventListener("message", (event) => {
  if (event.data === "clear-cast-pages") event.waitUntil(caches.delete(PAGE_CACHE));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/cast", self.location.origin).toString();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.location.origin + "/cast") && "focus" in c) {
          c.navigate(target);
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
