# SEO / SafeSearch 技术审计记录（2026-12-13）

依据：Gemini 获客报告的三条 SafeSearch 技术规范。逐项查实现现状、给证据、不合格项已修复。
基线 HEAD `90ed6ef`，预发 http://100.64.165.73:3100（fengsu_dev）实测。

## 审计项 1：年龄确认实现 —— 合格（未改）

- 现状：`src/components/AgeGate.tsx` 为服务端组件，与正文同在 `(public)/[lang]/layout.tsx` 渲染；
  正文始终 SSR 进 HTML，确认框是覆盖层 `<dialog>`（`AgeGateDialog.tsx`，水合后 showModal），
  未确认只挡真人操作，不删正文、不跳转。`src/proxy.ts` 只做语言 rewrite 与实体 404，无年龄跳转；
  全仓无 middleware 年龄拦截。确认动作 `src/app/age-actions.ts` 只写会话 cookie `fs_age_ok`。
- 实测（改前预发，无 cookie）：Googlebot UA 与普通 iPhone UA 拉 `/` 均 200、响应体同为 69,877 字节，
  正文含店铺名等真实内容，年龄确认框同时存在。即爬虫与真人拿到同一份完整 HTML，无 cloaking。

## 审计项 2：adult / rating 元标签 —— 合格（未改）

- 现状：全仓 grep `name="rating"`、`RTA-5042`、`rating` meta —— src 与 public 下零命中
  （仅有的 rating 是口コミ评分字段，与元标签无关）。任何页面都不带 adult rating，不存在常规页误标。
- 实测：预发首页与女孩页 HTML 中 `name="rating"` 0 命中、RTA 0 命中。

## 审计项 3：视频 Sitemap 与视频抓取 —— 不合格（已修复）

改前现状：
- `src/app/sitemap.ts` 零视频条目（预发 sitemap 180 个 URL、`<video:video>` 0 个）。
- 公开视频文件 `/media/p/[token]/video` 强制要求年龄确认 cookie，无 cookie 一律 404：
  爬虫永远抓不到视频文件；且视频响应带 `X-Robots-Tag: noindex`。
- robots.txt 本身没问题：`PRIVATE_PATHS`（`src/lib/site.ts`）不含 /media，上线开 SITE_INDEXABLE 后不挡媒体。

修复：
1. 媒体路由对主流搜索引擎官方 bot UA（Googlebot/Bingbot 等，`isSearchCrawler`，`src/lib/request-meta.ts`）
   豁免年龄 cookie 抓取公开视频，且爬虫响应不带 `X-Robots-Tag: noindex`；
   真人无 cookie 仍 404、确认后响应仍带 noindex（文件 URL 本身不单独进搜索结果）。
   说明：年龄确认是自我申报制，页面级遮罩不受影响；豁免只认 bot UA 关键字，属业界通行做法。
2. sitemap 女孩页条目挂视频扩展：`listSitemapVideos()`（公开条件与客人端一致＋所属店公开）
   ＋ `buildCastVideoEntries()`（`src/lib/video-sitemap.ts`）组装——
   content_loc=公开视频文件、duration 取整秒、publication_date=审核通过时间、
   thumbnail_loc=女孩本人公开主写真（无公开写真的女孩不入图，因无合法缩略图来源）、
   **family_friendly 一律 "no"**：出演者视频无法逐条自动分级，按保守口径标注（成人服务视频）。

测试：新增 17 例（单测 request-meta/video-response/video-sitemap＋DB 集成 seo-video），
全套 324 passed / 7 skipped（基线 307），lint/typecheck/build 全过。
