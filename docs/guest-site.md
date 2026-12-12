# 客人端（一期）

对应施工计划书 §5.1、§6、§10、§14.1、§15.3。代码：页面 `src/app/(public)`，数据装配 `src/server/guest`，纯函数 `src/lib/availability.ts`、`src/lib/guest-booking.ts`，迁移 `db/migrations/0007_guest_site.sql`，验收测试 `tests/db/guest-site.test.ts`、`tests/unit/guest-availability.test.ts`。

## 页面与 URL（每类内容独立稳定 URL，全部服务端渲染）

| URL | 内容 | 收录 |
|---|---|---|
| `/` | 集团首页：店铺列表（不排名）、エリア导线 | 公开页 |
| `/area/<area_slug>`、`/area/<area_slug>/<genre_slug>` | エリア／エリア×業種着陆页；只有存在公开店铺的组合才有页面（業種未定 `genre_slug` 为空则不生成组合页） | 公开页 |
| `/station/<station_slug>`、`/station/<station_slug>/<genre_slug>` | 駅／駅×業種着陆页：关联的公开店铺（店舗型＝徒歩分，無店舗型＝派遣可能）。车站数据在 `stations`/`shop_stations`（0009），**试点期为虚构占位（名称带「（仮）」）**，客户提供后替换数据即可 | 公开页 |
| `/shop/<slug>` | 店铺トップ：本日出勤、料金抜粋、店舗情報、LocalBusiness JSON-LD | 公开页 |
| `/shop/<slug>/girls` | 女の子一覧：状态徽章（次回 HH:MM〜／ご案内中／受付終了／次回出勤日）、三围（未公开为「-」）、基本料金〜；今日有空档者置顶 | 公开页 |
| `/shop/<slug>/schedule` | 店铺级 30 分时间表（◎○△TEL-，`?d=` 切换日期，canonical 到无参数页）＋ 7 日出勤表（含応援标记） | 公开页 |
| `/shop/<slug>/price`、`/shop/<slug>/info` | 料金システム；店舗情報（店舗型＝住所／無店舗型＝派遣エリア，只由 `business_type` 推导） | 公开页 |
| `/girl/<id>` | 女孩个人页（全连锁一个）：按「日期＋店铺」分段的个人时间表，点 ○ 带入预约 | 公开页 |
| `/shop/<slug>/available?start=` | 某格可约的女孩＋フリー入口 | noindex |
| `/reserve`、`/reserve/complete` | 免登录 5 步预约、仮予約受理页 | noindex、robots 禁 |
| `/reservation` | 免登录查询/取消 | noindex、robots 禁 |

不存在或未公开的店/女孩/エリア由 `src/proxy.ts` 在流式输出前返回真 404（Cache Components 下页面内 `notFound()` 只能给 soft 404）。

## 时间表判定（有出勤 ≠ 可约）

一格 = 最短コース能否从该时刻开始：服务时段在本店空档内（`cast_free_ranges`：本店已生效班次 − 她在全连锁的占用 − 请假 − 暂停接单），且新单的前后缓冲不压到她在任何店的占用，且开始前留足最小准备时间。再按内核同口径判网页条件（店员值班中、网页接单开、留得出回拨窗口）：满足为 ○，只差网页条件为 TEL。派遣中/接客中且超过预计结束的单，按「现在＋整理缓冲＋一格」继续占着（§6.6）。最终以内核事务内重验为准。

## 预约流程

①日時：时间表的 ○ 带入（女孩或フリー、店铺、开始时刻；URL 不含个人信息）→ ②コース（装不下的コース不可选）＋延長 → ③指名（特別指名料并入显示）・オプション（コース込み自动标示）・派遣エリア（無店舗型必选）・初回入会金 → ④电话（必填，最后一步）・昵称・備考 → ⑤确认（明细、合计、确认流程与取消规则）。
顶部合计每次由服务端计价引擎按同一版本价格簿重算；提交时同一事务内写价格快照并调用 `createHold`（重验、占枠、生成电话待办），审计记 guest/web。フリー：在能接这一格的女孩里按顺序尝试（SAVEPOINT），店方确认时可改派。同一页面重复提交按幂等键返回同一单。

## 免登录凭证（§10）

- 予約番号 = 连号 `booking_no` ＋ 4 位随机確認番号 `guest_pin`（如 `1024-7391`），防按连号枚举；照会/取消再要电话下 4 位。
- 失败限流：同一予約番号 24 小时 5 次、同一来源（IP 的 SHA-256）1 小时 20 次，超限锁定，可致电店铺。来源取 `x-forwarded-for` 首段：**部署时须确认反向代理会覆盖该头**。
- 预约成功的浏览器另存随机令牌（httpOnly 会话 cookie，库里只存哈希），本机可直接查看/取消；令牌不进 URL、不回传给脚本。
- 网页取消：仮予約随时可取消；予約確定单在开始前 `guest_cancel_cutoff_minutes`（默认 60，按店配置）之前可取消，之后请致电。

## SEO 开关（试点期全站 noindex）

| 环境变量 | 作用 |
|---|---|
| `SITE_INDEXABLE` | `true` 时公开页输出 index、robots.txt 只挡管理/女孩/登录/预约/查询并声明 sitemap；默认关闭＝全站 noindex、robots 全禁。robots.txt 构建时生成，切换后重新构建部署 |
| `APP_BASE_URL` | 正本域名：canonical、sitemap、JSON-LD 的绝对 URL |
| `SITE_NAME` | title 后缀的集团站名 |

title 模板含「地域＋業種＋店名／女孩名」，全站唯一；`sitemap.xml` 按请求实时生成（新店、新女孩、新着陆页自动入图）；年龄确认是全屏遮罩，正文对真人和爬虫是同一份 HTML（不 cloaking），页脚始终带 18 岁未满禁止标示。

## 中日双语（日文默认）

- URL：日文无前缀（正本、x-default），中文 `/zh/...`；`/ja/...` 301 到无前缀。页面实体在 `app/(public)/[lang]/`，`src/proxy.ts` 把无前缀 rewrite 到 `/ja`，并在同一处做实体真 404。
- 每页 `canonical` 指本语言 URL，`hreflang` 双向；sitemap 两种语言都列。页眉的语言切换是普通链接（保留 query），不写 Cookie、不按浏览器语言跳转。
- 界面文案：`src/i18n/messages/guest.ts`（含报错、预约状态、取消规则）。服务端函数带可选 `locale` 参数（默认 ja）。
- 业务数据：店名・コース・オプション・エリア・駅・女孩评语按 `fs_l10n` / `l10n` / `lineLabel` 取 `_zh` 列，未录入回退日文。女孩源氏名不翻译。
- 只有 `[lang]` 一个动态段的页面壳按 ja/zh 预渲染；带其他动态段的页面在 Suspense 内读 params（占位为语言无关的「…」）。

## 未含 / 待定

- 照片：媒体审核与派生图管线未接，卡片用占位（alt＝艺名＋店名）。
- 駅×業種着陆页：结构已就位，车站为虚构占位数据，待客户提供每店最寄り駅/派遣可能駅后替换。
- 地图、クーポン、イベント、写メ日記、口コミ、会员页：二期以后。
- 中日双语：等 i18n 基础设施上 main 后接入。
