# 照片与媒体（计划书 §9；一期）

女孩资料与照片「先入私有审核区，审核通过才公开」。审核区的表是管理端在 `0007` 建的 `content_submissions`
（状态、驳回理由、下架理由、发布同意时刻），本模块在 `0011_media.sql` 只加文件层，不改 0007 的约束语义。
代码：`src/server/media/`（存储、图片处理）、`src/server/content/submissions.ts`（投稿/审核/下架/读取）。

## 1. 流程

```
女孩上传 ──► sharp：按 EXIF Orientation 转正 → 重新编码 JPEG（丢弃全部元数据）──► private/<uuid>.jpg（私有母版）
              │  原始上传字节只在内存里，从不落盘；记录原图是否带过 EXIF / GPS
              ▼
        content_submissions(pending) + media_objects(original)
              │
   店长审核 ──┼─ 通过：母版 → w320 / w640 / w1280 webp ──► public/<随机token>/wNNN.webp，public_key = token
              ├─ 驳回（必填理由）：母版作废并删除
              └─ 女孩撤回：母版作废并删除
   公开中 ────┬─ 店长下架（必填理由）
              └─ 女孩撤回掲載同意（= 下架，理由自动记「本人による掲載同意の撤回」）
                 → public_key 清空，母版与派生图全部作废并删除
```

- **作废即失效**：`content_submissions` 状态变为 rejected/withdrawn/taken_down 时，触发器在同一事务里给该投稿的全部
  `media_objects` 打 `deleted_at`。公开路由每次查库，只给「投稿 approved + 文件未作废」的派生图，所以提交那一刻起直链就 404。
  物理文件在提交后删除；删失败或进程中断留下的文件由 `npm run media:sweep` 兜底（建议每小时跑一次；1 小时内新写的文件跳过）。
- **顺序**：先写文件、再提交事务；事务失败立刻删掉刚写的文件。所以数据库里登记的文件一定存在，存储里多出来的只可能是待清扫的残留。
- **资料修改**（`kind = profile`）：只收 `stage_name / age(≥18) / height_cm(120–200) / catch_copy(≤60)`，只存与现值不同的字段；
  同一人只留一份待审（新申请自动撤回旧申请）。通过时同一事务写进 `casts` 并把资料设为公开；待审期间前台不变。艺名法人内唯一，撞名在通过时报错、申请保持待审。

## 2. 表 `media_objects`

| 列 | 说明 |
|---|---|
| `role` / `variant` | `original`+`master`（私有母版）或 `derivative`+`w320/w640/w1280`（公开 webp） |
| `storage_key` | `private/<uuid>.jpg` 或 `public/<22位token>/wNNN.webp`；存储层只接受这两种形态（防路径穿越） |
| `mime / bytes / width / height / sha256` | 存储后的文件属性 |
| `had_exif / had_gps` | 仅母版：原图是否带过 EXIF / GPS（已去除）。审核画面据此提示风险 |
| `deleted_at / deleted_reason` | 作废标记，只能写一次 |

数据库兜底：行不可删、除一次性删除标记外不可改（FS110）；母版只能挂在待审照片投稿上且键必须等于 `original_key`，派生图只能挂在已通过的照片投稿上（FS111）。
客人端只读视图 `public_cast_photos`。

## 3. 路由

| 路由 | 给谁 | 缓存 |
|---|---|---|
| `/media/p/<token>/w320|w640|w1280.webp` | 任何人；只给 approved 且未作废的派生图，否则 404 | `public, max-age=300` |
| `/media/private/<submissionId>` | 本人（待审/公开中）、该投稿所属店的店长、本部；其他人（含受入店店长、店员、财务）404 | `private, no-store` |

接 CDN 时：下架/撤回后须清该 token 的缓存（或把 max-age 再调短）。派生图文件名含随机 token，删除后不会被猜回来。

## 4. 服务端函数（`src/server/content/submissions.ts`）

女孩端（只作用于本人 `viewer.castId`）：

| 函数 | 说明 |
|---|---|
| `submitProfileChange(viewer, { stage_name?, age?, height_cm?, catch_copy?, consent })` | 资料修改申请 |
| `submitPhoto(viewer, { bytes, caption?, consent })` | 照片投稿（≤12MB，JPEG/PNG/WebP 静止画，短边 ≥320px；待审上限 20 张）。返回 `hadExif/hadGps` 可提示本人 |
| `withdrawSubmission(viewer, id)` | 待审→撤回；公开中的照片→撤回掲載同意（下架） |
| `listMySubmissions(viewer)` | 本人投稿一览（状态、驳回/下架理由、预览 URL、公开 URL） |

管理端（审核人 = `review_shop_id`（提交时的所属店）的店长，或本部；其余一律当不存在）：

| 函数 | 说明 |
|---|---|
| `listReviewQueue(viewer, shop)` | 待审队列；资料给出「现值→新值」，照片给出预览 URL、尺寸、EXIF/GPS 风险提示 |
| `listPublishedPhotos(viewer, shop)` | 公开中的照片（下架入口） |
| `approveSubmission(viewer, id)` | 通过（照片生成派生图） |
| `rejectSubmission(viewer, id, reason)` | 驳回，理由必填 |
| `takeDownSubmission(viewer, id, reason)` | 下架，理由必填 |

错误统一抛 `ContentError(code)`，日语文案在 `CONTENT_ERROR_MESSAGES`。审核/下架/本人撤回同意都写 `audit_logs`（`content.*`）。
照片投稿走 Server Action 时 `next.config.ts` 已把请求体上限调到 13MB。

## 5. 存储

`MediaStorage` 接口（`src/server/media/keys.ts`：put/get/delete/list）。存储层只接受两种键（`private/<uuid>.jpg`、`public/<token>/w320|640|1280.webp`），防路径穿越；两种实现共用同一套契约测试（`tests/db/media-s3.test.ts`）。

| 实现 | 何时用 | 说明 |
|---|---|---|
| `LocalMediaStorage` | 没设 `STORAGE_BUCKET`（开发、测试默认） | 根目录 `MEDIA_ROOT`（默认 `./media`，已在 `.gitignore`） |
| `S3MediaStorage` | 设了 `STORAGE_BUCKET`（预发、生产） | `private/` → `STORAGE_BUCKET`，`public/` → `STORAGE_PUBLIC_BUCKET`（不设就同一个桶） |

- **AWS 上**：`STORAGE_ENDPOINT` 和访问密钥都留空，凭证走 ECS 任务角色（默认凭证链）；预发/生产若设了 `STORAGE_ACCESS_KEY` 启动校验会报错。区域默认 `ap-northeast-1`。
- **加密与公开**：两个桶都开 Block Public Access、默认加密（SSE-S3）、版本管理，由 `infra/` 建（docs/infrastructure.md）。私有母版写入时 `Cache-Control: private, no-store`。
- **出图方式不变**：一期派生图也不开匿名读，`/media/p/<token>/<file>` 每次查库确认仍公开再从 S3 取，所以「下架即 404」不依赖缓存失效。将来要 CDN 再加 CloudFront＋OAC，并在下架时发失效请求。
- **清扫**：`npm run media:sweep` 对 S3 同样有效（ListObjectsV2 分页）。
- **备份**：S3 上的照片不进 `ops:backup` 的 tar 包，靠桶的版本管理＋生命周期（旧版本保留 30 天）恢复；`MEDIA_ROOT` 模式下照旧打包。
- **本地跑 S3 路径**：`docker compose up -d s3`（SeaweedFS，凭证见 `deploy/local/s3.json`，仅本地用的假值），再设 `STORAGE_ENDPOINT=http://localhost:8333`、`STORAGE_BUCKET=fengsu-dev-private`、`STORAGE_ACCESS_KEY=fengsu-dev`、`STORAGE_SECRET_KEY=fengsu-dev-secret`（SeaweedFS 首次写入时自动建桶，AWS 不会）。
- **测试**：`S3_TEST_ENDPOINT=http://localhost:8333 npm test` 会多跑 S3 契约与「投稿→审核→公开→清扫→下架」全流程；不设就跳过。CI 用同一镜像起服务并跑这组测试。不连真实 AWS。

## 6. 照片审核暂未覆盖

- 背景里的身份信息（门牌、车牌、窗外景物）无法自动识别：只给 EXIF/GPS 提示，由审核人目视判断。
- 照片排序编辑（`sort` 列已在，画面待做）。

## 图文日记（0020）

女孩端「日记」记录标题、正文、公开范围与刊登同意，可附一张照片（最大 12 MB）。照片沿用私有去元数据母版和审核通过后生成的 WebP 派生图。所属店店长或本部在「掲載審査」处理投稿，驳回必填理由。本人可在投稿历史查看处理结果、撤回待审核投稿或下架已刊登日记。下架与派生图失效沿用 0011 的事务触发器，日记图片响应使用 `private, no-store`。

日记按女孩本人聚合，审核店仅用于授权。店铺首页使用现有女孩列表的范围：本店所属及当天起七个营业日内在本店有已确认応援班次的女孩，最多显示五篇。个人页按审核通过时间倒序分页，全站共用同一篇详情 URL（另有语言版本）。

マイガール限定日记对游客和未收藏该女孩的会员**完全隐藏**。列表、分页、详情、派生图片、sitemap 均不泄露其存在。收藏按女孩身份跨店生效，取消收藏后的后续请求立即失去访问权限。只有全体公开的已刊登日记进入 sitemap。

## 三期视频投稿（0021）

女孩在「我的资料」选择 MP4 / WebM 并同意公开后提交。文件大小和时长通过
`VIDEO_MAX_BYTES`、`VIDEO_MAX_SECONDS` 配置，**暂定默认 100 MB（104857600 字节）／180 秒**。
同一个女孩最多有 5 条待审视频。视频上传走独立的鉴权路由，分块计数，照片的 Server Action 上限保持原样。

- `0021_video.sql` 给 `content_submissions.kind` 增加 `video`，复用发布同意、门店审核权限、
  状态机、审核日志和素材下架触发器。给 `media_objects` 增加视频 MIME、时长与 `had_metadata`，
  保留照片的母版、派生图及其约束。避免平行的审核表和两套下架事务。
- 容器探测与去标签封装使用本机 `ffprobe` 和 `ffmpeg`。原上传写入仅处理进程可访问的临时目录，
  处理结束清除。容器或轨道中检测到可能有隐私风险的标签时在审核卡片亮提示，只存布尔值。
  封装仅复制主要视频和第一条音轨，去除上传标签、章节、附件及数据轨。审核仍需核对画面与声音。
  生产镜像和 CI 安装了 FFmpeg，本地运行需在 PATH 提供两个命令。
- 清理后的封装只存一份私有对象，通过前仅本人和对应审核人可以预览。通过后颁发随机公开令牌。
  公开播放器每次请求须有现有站点年龄确认 Cookie，并核对令牌、活跃公开的女孩与有效审核记录。
  本地和 S3 都经媒体存储抽象流式读对象或指定字节区间，视频响应使用 `private, no-store`。
  撤回同意、驳回或下架时同事务作废文件记录，已公开直链立即返回 404，物理清理由应用执行，
  残留由现有 sweep 任务清除。
- 客人端只在女孩个人页展示视频，用 HTML5 播放器、`preload="none"` 和黑色占位。
  本期不做转码、首帧提取或外部转码服务。播放器兼容性取决于上传视频的音视频编码和浏览器。
