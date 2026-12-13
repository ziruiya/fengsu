# 女孩端（キャスト画面）

对应施工计划书 v1.2 **§5.3**（女孩端）、**§8**（女孩端内通知）、**§9**（可暂停接单、可拒绝不安全任务，入口在女孩端）、**§15.2**（応援班次可确认/提出异议）。
路由 `/cast`（今日）・`/cast/schedule`（出勤）・`/cast/earnings`（報酬），手机优先。服务端入口 `src/server/cast/portal.ts`，Server Actions 在 `src/app/cast/actions.ts`，数据库部分在 `db/migrations/0008_cast_portal.sql`。验收测试 `tests/db/cast-portal.test.ts`、`tests/unit/cast-shift-input.test.ts`。

## 1. 画面

| 画面 | 内容 |
|---|---|
| 今日 `/cast` | 暂停接单开关（可选「手动再开」或今天某个时刻自动再开）；待回答的応援班次（确认／附理由提出异议）；今日任务（跨店，时间・店・コース/指名/オプション名・状态，可辞退）；48 小时内的お知らせ |
| 出勤 `/cast/schedule` | 7 日一页、最多看 31 天。全店班次合在一张表里按营业日分组、标店名与「応援」。每段显示状态（申请中 + 各侧店长确认进度／确定／保留（请假冻结）／见送り + 理由／取消）、该段内已被约走的时段（只有时刻）。可：申请出勤、撤回申请、冻结后再申请、对已确定班次提取消申请、応援确认/异议 |
| 報酬 `/cast/earnings` | 按月的バック明细（跨店合并，标勤務店与応援；每行按合同口径拆分）、合计、件数、应援件数、合同未登录而未计算的件数；冲正以负数行显示；现在生效的本人合同口径 |
| プロフ `/cast/profile` | 当前公开资料（源氏名・年龄・身高・ひとこと、公开/非公开）；资料修改申请（只交改动项，需勾选掲載同意，审核前前台不变）；照片投稿（JPEG/PNG/WebP ≤12MB，去除位置信息时提示本人）；申请・投稿履历（状态、见送り/掲載终了理由、本人可见的预览）；待审可取り下げ，掲載中照片可撤回掲載同意（立即下架删除）。后端见 docs/media.md |

## 2. 规则

- **只看本人**：所有读取按登录会话的 `castId`，不接受外部传入的女孩 id；写操作先锁定并确认对象（班次/订单）属于本人，他人的一律当作不存在（`not_own_shift` / `not_own_booking`）。バック明细沿用 `getCastBackStatement` 的权限判定。
- **不给客人个人信息**（§4）：任务只含时间、店、コース・指名・特別指名・延長・オプション名、状态、無店舗型的派遣エリア名；不含电话（含后 4 位）、姓名、备注、地址、客人历史。仮予約（未确认）不进任务列表——未确定不派遣。
- **出勤申请**：选店（所属店以外＝応援，需两店店长确认）、营业日、30 小时制起止（30 分一格、≥1 小时、在该店营业时间内、未来、最远 31 天）。重叠、同日跨店移动缓冲、请假中由数据库守卫拒绝，画面上显示对应日文提示。申请只是 `requested`，店长确认后客人端才显示。
- **结果提示**：动作完成后回到原页，URL 只带结果码（`?ok=requested` / `?err=travel_buffer_violated`），不带任何个人信息。

## 3. 暂停接单（受付一時停止）

- 表 `cast_booking_pauses`（只追加式记录：开始、可选自动恢复时刻、实际结束、操作人）。每人最多一条未收尾记录。
- `fs_cast_paused(cast_id)`：现在是否暂停中。`cast_pause(...)` 重复提交无害；`cast_resume(...)` 无暂停时什么也不做。
- **暂停中任何渠道（网页・电话・现场）都不能新建她的预约**：`bookings` 的 BEFORE INSERT 触发器报 `FS100`（`BookingError.code = "cast_paused"`）。与建单经同一把人级锁（`fs_lock_cast`）串行，不会漏。已有预约不受影响；改期（既有客人）不受影响。
- `cast_free_ranges` 在暂停中返回空：客人端时间表自然不出 ○。客人端如需显示「受付停止中」可调 `fs_cast_paused`。

## 4. 辞退任务（安全上の理由など）

- `cast_decline_task(booking, cast, user, reason_kind, note)`：本人、且订单仍在等的状态（仮予約〜派遣中）才可辞退；一单只辞退一次（`cast_task_declines.booking_id` 唯一）。
- 辞退**不改订单状态**（状态机只归店员与内核），而是给**勤務店**生成一条店员待办 `booking_followup_tasks.reason = 'cast_declined'`（`decline_id` 指向辞退记录），由店员联系客人改派/取消。管理端用现有 `listOpenFollowups` 即可拿到。
- 理由分类 `safety` / `health` / `other`，补充说明可选。

## 5. 错误码（`CAST_ERRORS`）

| 码 | code | 含义 |
|---|---|---|
| FS100 | `cast_paused` | 暂停接单中不能新建预约（也在 `BOOKING_ERRORS` 里） |
| FS101 | `not_own_booking` | 不是本人的单 |
| FS102 | `not_declinable` | 订单已结束/取消，不能辞退 |
| FS103 | `already_declined` | 已辞退过 |
| FS104 | `bad_resume_time` | 自动恢复时刻不在未来 |

## 6. 手机应用（PWA）与应用内提醒

- **安装**：`/cast/manifest.webmanifest`（scope `/cast`，名称随语言 Cookie），图标 `public/cast/icon-*.png`（`node scripts/make-cast-icons.mjs` 生成）。Android/Chrome 出「ホーム画面に追加」按钮；iPhone 显示「共有 → ホーム画面に追加」提示（可关闭）。
- **Service Worker** `public/cast-sw.js`（scope `/cast`）。缓存方针——个人信息尽量不落到手机上：
  - 只缓存「出勤表」页（`/cast/schedule`），离线时显示最后一次在线打开的内容，并在顶部提示离线；
  - 今日任务、報酬、プロフ、`/cast/alerts` 一律不缓存，离线时显示双语离线页 `public/cast/offline.html`；
  - `/_next/static` 与图标缓存；
  - 会话失效被转到 `/login` 时清空页面缓存；登录页加载时（退出登录、换人、会话过期）也清空页面缓存与提醒记录（`ClearCastData`）。
- **应用内提醒**（不接付费推送服务）：`CastPwa` 在页面/应用打开期间每分钟（回到前台时立即）请求 `/cast/alerts`，
  拿到今后 14 天的确定任务 id 与待回答的応援班次（`getMyAlertState`，无客人信息），与本机记住的 id 比较，新出现的显示提示条；
  本人允许通知后同时弹系统通知（经 Service Worker 的 `showNotification`，点开回到今日页）。应用图标角标显示待回答応援数（支持的系统）。
  首次打开只记住现状不提醒。应用完全关闭时收不到提醒——要做到需推送服务（二期再议）。

## 7. 一期未做 / 待接入

- 日记（写メ日記）：后端尚无投稿类型（`content_submissions.kind` 只有 profile/photo），待后端加类型后再接画面。
- 资料修改只覆盖日文列；中文资料（`catch_copy_zh` 等）目前由管理端录入。
- お知らせ为即时推导（订单状态/改期、班次生效/驳回/取消/冻结），未做已读管理与推送；推送通知二期。
- 请假登记目前只在管理端（`registerAbsence`）；女孩端的「临时停接」用暂停接单代替。
