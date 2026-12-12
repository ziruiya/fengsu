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

`MediaStorage` 接口（put/get/delete/list）。一期 `LocalMediaStorage`，根目录 `MEDIA_ROOT`（默认 `./media`，已在 `.gitignore`）。
部署时换成 S3 兼容实现：私有母版放不公开的桶/前缀；派生图可直接由对象存储/CDN 出，但「下架即失效」要靠删除对象 + 清缓存。

## 6. 一期不做

- 视频（计划书 §11：三期）。日记（二期，审核制，可复用本流程）。
- 背景里的身份信息（门牌、车牌、窗外景物）无法自动识别：只给 EXIF/GPS 提示，由审核人目视判断。
- 照片排序编辑（`sort` 列已在，画面待做）。
