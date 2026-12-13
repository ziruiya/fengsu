# 运维与数据治理（计划书 §10、§14；一期）

本文管「上线后每天要跑什么、出事了怎么查、数据留多久、怎么备份恢复」。托管选型与部署步骤以 [deployment.md](deployment.md) 为准，
两边一致的前提是：**AWS 东京区域；ECS Fargate 跑 Node 22 的 Next.js 容器（一期 1 个实例，前置 ALB）；RDS for PostgreSQL 16
（自动备份＋PITR）；S3（原图桶、派生图桶，都不开匿名读，由应用转发；CloudFront 以后可选）；密钥放 Secrets Manager；日志进 CloudWatch Logs；
定时任务用 EventBridge Scheduler 起 ECS 任务**。脚本本身不绑定 AWS，换云只改调度与存储。

| 内容 | 位置 |
|---|---|
| 保存期限与匿名化（数据库规则） | `db/migrations/0015_data_governance.sql` |
| 服务端入口 | `src/server/ops/`（retention / audit / log / env） |
| 本部画面 | `/admin/hq/audit`（审计日志）、`/admin/hq/data`（保存期限）、`/admin/hq/reports`（店间分账） |
| 定时任务与运维脚本 | `scripts/ops/`、`scripts/media-sweep.ts` |
| 环境模板 | `deploy/env/*.env.example` |
| 健康检查 | `GET /api/health` |

## 1. 定时任务一览

| 任务 | 命令 | 频率（JST） | 失败时 |
|---|---|---|---|
| 保存期限处理 | `npm run ops:retention` | 每天 04:00 | 退出码 1 + 错误日志；第二天会补跑（幂等） |
| 照片残留清扫 | `npm run media:sweep` | 每小时 | 同上 |
| 加密备份 | `npm run ops:backup` | 每天 05:00 | 退出码非 0；须当天人工确认 |
| 恢复演练 | `npm run ops:restore-drill` | 每月第一个工作日 | 报告 FAIL 即视为备份不可用，立刻排查 |
| 仮予約到期释放 | （预约内核：每次读写时库内顺带释放，另可 cron 调 `expireDue`） | — | — |

全部是「跑一次就退出」的进程：用 EventBridge Scheduler 以同一镜像起 ECS 任务（命令覆盖成上表），退出码非 0 由 CloudWatch 告警。

**Fargate 没有持久本地盘**：预发/生产的照片放 S3，设 `STORAGE_BUCKET`/`STORAGE_PUBLIC_BUCKET`，凭证走任务角色（docs/media.md §5）；S3 上的照片靠桶版本管理恢复，不进备份 tar 包。基础设施代码草案见 `infra/`（docs/infrastructure.md）。
备份任务的 `BACKUP_DIR` 是任务内的临时目录，所以生产**必须设 `BACKUP_S3_URI`**（备份专用私有桶，开版本管理＋生命周期规则），镜像里要有 aws CLI 与 `postgresql16-client`。

## 2. 个人信息保存期限（§10「留存与删除期限可配置」）

| 数据 | 默认期限 | 到期后 |
|---|---|---|
| 客人电话・姓名・备注（订单上） | 订单结束后 **365 天**〔待客户拍板〕 | 电话改为 `0000000000`、姓名/备注清空、免登录凭证与確認番号换成新随机值（原予約番号＋下 4 位再也查不到）；同单的拨打备注、提醒确认备注、待办关闭备注、女孩辞退备注、审计 detail 一并清空 |
| 订单本身（时间、店、女孩、コース、价格快照、状态、结算、状态迁移记录） | 不删 | 报表、バック、店间分账不受影响 |
| 免登录查询失败记录（只有预约号＋来源哈希） | 30 天 | 删除 |
| 限流记录（只有哈希） | 2 天 | 删除 |
| 过期会话 | 过期后 1 天 | 删除 |
| 审计日志 | 3 年 | 删除 |

- 期限按**法人**设置，本部在 `/admin/hq/data` 修改（范围：客人信息 30〜3650 天，审计 365〜3650 天，查询失败 1〜365 天）；修改写审计 `retention.policy_update`（含前后值）。财务只读。
- 进行中的订单（仮予約〜対応中）永远不动；判断用「实际结束时刻，没有就用预定结束时刻」。
- 每次处理写一条审计 `retention.run`（只有件数），本部画面显示最近一次结果。
- `booking_payments.note`（退款理由）是只追加账目，不做清空：**录入时不要写客人个人信息**（台账画面已提示）。
- 照片：女孩撤回同意/下架即作废并删除文件（docs/media.md），不走这里的期限。

## 3. 审计日志（`/admin/hq/audit`，只给本部）

- 按东京日期范围、操作种类（前缀匹配）、店铺、操作者、对象 ID 筛选；每页 100 条，按时间倒序翻页。
- 只看本法人：操作者属于本法人、或店铺属于本法人、或系统任务。
- 现有的审计动作：`booking.phone_reveal`（显示完整号码）、`booking.safety_check`、`content.*`（审核/下架/本人撤回同意）、
  `report.inter_shop.export`（店间分账 CSV）、`price*`（料金）、`retention.*`。新动作请在 `src/i18n/messages/hq.ts` 的 `audit.actions` 里加中日文名，没加的显示原始代码。
- 审计里本来就不存电话等个人信息（只记谁、何时、哪一单）。查看审计不再记审计；审计导出不在一期。

## 4. 日志与监控（接入点，不开通付费服务）

**日志**：`src/server/ops/log.ts`，一行一个 JSON 写 stdout/stderr（`t, level, env, msg, ...`），ECS 的 awslogs 驱动直接送进 CloudWatch Logs，可用 Logs Insights 按 `level`、`error.code` 查询。
写出前自动脱敏：9 位以上的号码样数字串 → `[redacted-number]`；`phone/customer*/name/note/email/address` 键 → `[pii]`；
`password/secret/token/cookie/session/pin/hash` 键 → `[secret]`。`LOG_LEVEL` 控制级别（生产默认 info）。

**未处理错误**：`src/instrumentation.ts` 的 `onRequestError` 接住渲染、Route Handler、Server Action 里的错误，
记录脱敏后的消息、SQLSTATE（`FS0xx` 等业务码）、路由与**只到路径**的 URL（不记查询串、不记请求头）。
设了 `ERROR_WEBHOOK_URL`（必须 https）就把同样的摘要 POST 过去——可以是 Slack Incoming Webhook、自建收集器，
或 Sentry 兼容网关；不设就只写日志。没有引入任何供应商 SDK。

**启动校验**：`register()` 在启动时跑环境校验（§6），预发/生产配置不合格直接拒绝启动（紧急情况可设 `SKIP_ENV_CHECK=1`，须事后补正）。

**健康检查**：`GET /api/health` → `{"status":"ok","db":"ok","dbLatencyMs":3,"migration":"0015_…","release":"…"}`；
库不通返回 503。给负载均衡的存活探测和外部拨测（UptimeRobot 免费档等）用。不含任何业务数据或配置值。

**建议告警**（接入时配置，一期不开通）：
- `/api/health` 连续 3 次非 200；
- 错误日志每 5 分钟超过 N 条（按 `level=error` 计数）；
- 定时任务退出码非 0（retention / backup / drill）；
- RDS 的 CPU、连接数、存储余量（CloudWatch 自带指标）；ALB 的 5xx 比例。

以上都用 CloudWatch 原生功能（Metric Filter＋Alarm＋SNS 邮件）即可，不需要第三方付费服务。

## 5. 备份与恢复

### 5.1 两层

1. **RDS 自动备份＋时间点恢复（PITR）**：保留 ≥7 天。误删/误改的第一选择（恢复成新实例，确认后切换连接）。deployment.md 上线前清单里的「恢复到新实例→应用连上→抽查数据」演练针对这一层。
2. **自管逻辑备份**（`scripts/ops/backup.sh`）：每天 `pg_dump -Fc` ＋ 照片目录打包，**加密后**落 `BACKUP_DIR`，可选复制到异地对象存储
   （`BACKUP_S3_URI`，需 aws CLI）。用于跨账号/跨供应商灾备、长期保管、恢复演练。本地保留 `BACKUP_KEEP_DAYS`（默认 14）天。

### 5.2 加密

- 推荐 **age**：服务器上只放公钥（`BACKUP_AGE_RECIPIENTS`），私钥离线保管（两人分持）。服务器被攻破也解不开旧备份。
- 备选 openssl AES-256-CBC＋PBKDF2（`BACKUP_PASSPHRASE_FILE`，权限 600）。
- 两者都没配时脚本拒绝运行（只有开发机可设 `BACKUP_ALLOW_PLAINTEXT=1`）。
- 每个文件旁有 `.sha256`；清单 `*.manifest.json` 记录迁移版本与主要表行数（只有计数）。

### 5.3 恢复与演练

```bash
# 恢复到指定库（库名必须写进 CONFIRM_RESTORE，防止手滑覆盖生产）
CONFIRM_RESTORE=fengsu_restore BACKUP_AGE_IDENTITY=~/backup-key.txt \
  scripts/ops/restore.sh /var/backups/fengsu/fengsu-20261212T050000Z.manifest.json postgres://…/fengsu_restore /tmp/media

# 演练：自动取最新备份 → 恢复到一次性库 fengsu_restore_drill → 核对 → 删库，报告写 BACKUP_DIR/drill-<ts>.txt
DRILL_ADMIN_URL=postgres://admin@host/postgres BACKUP_DIR=/var/backups/fengsu BACKUP_AGE_IDENTITY=… npm run ops:restore-drill
```

演练核对项：sha256；迁移版本与条数一致；主要表行数与备份时一致；排他约束（防双约）与触发器仍在；报表视图可查；
每个在用的照片文件都在。任何一项不符 → `verdict: FAIL`、退出码 1。报告里记录恢复耗时，作为 RTO 的实测值。

**演练手顺（每月）**：① 在运维机上跑上面的演练命令；② 把报告贴到运维记录；③ FAIL 时当天排查（最常见：私钥不对、备份中断、存储满）；
④ 每季度一次「从异地副本」恢复（先 `aws s3 cp` 下载再跑）。

**目标（试点期）**：RPO ≤ 24 小时（逻辑备份）/ 数分钟（PITR）；RTO ≤ 2 小时。

**注意**：恢复用的角色需要能 `CREATE EXTENSION btree_gist`（托管 PG 一般允许）；恢复到新库后应用账号的权限要另行 GRANT。

本地已实测（2026-12-12）：开发库备份→演练 PASS（约 1 秒）；篡改备份文件一个字节→sha256 不符、演练失败；未配加密→拒绝备份；
`CONFIRM_RESTORE` 不符→拒绝恢复。

## 6. 环境（开发 / 测试 / 预发 / 生产）

同一份代码、同一个镜像，只靠环境变量区分。`APP_ENV` 决定是哪套（`NODE_ENV` 只管 Next.js 的构建模式，预发也是 production）。

| | development | test | staging | production |
|---|---|---|---|---|
| 用途 | 本机开发 | CI／集成测试 | 上线前验收，只放虚构数据 | 正式 |
| 数据库 | 本机 / docker compose | CI 服务容器，**每个测试文件 DROP 重建**（库名须含 test） | 托管 PG（独立实例） | 托管 PG（独立实例），`sslmode=verify-full` |
| 种子数据 | `npm run db:seed` | 测试自动 | 种子可用（虚构） | **禁止**（脚本拒绝） |
| 照片存储 | `./media` | 临时目录 | 持久卷 / 对象存储 | 持久卷 / 对象存储 |
| 收录 | 否 | 否 | **永远否**（校验强制） | 试点期否（`SITE_INDEXABLE` 主人发话再开） |
| 备份 | 不需要 | 不需要 | 每天＋演练 | 每天＋每月演练 |
| 模板 | `deploy/env/development.env.example` | `test.env.example` | `staging.env.example` | `production.env.example` |

- 生产密钥只放 Secrets Manager，由 ECS 任务定义注入为环境变量，不落文件、不进仓库。`npm run env:check` 只输出键名与原因，不输出值。
- 预发/生产启动时自动校验（§4）：https 的 `APP_BASE_URL`、非本地非开发口令的 `DATABASE_URL` 且带 TLS、照片存储已配置、没有残留 `TEST_DATABASE_URL` / `E2E_DATABASE_URL`（测试会 DROP 那些库）。
- 部署顺序：`npm run env:check` → `npm run db:migrate`（迁移只追加，单独一步，失败不切流量）→ 切换新版本 → `/api/health` 确认 `migration` 为最新。

## 7. 待客户拍板

| 项 | 默认 | 说明 |
|---|---|---|
| 客人个人信息保存期限 | 365 天 | 风营法/税务上需要保留的是订单与金额，本系统都保留；电话等联系方式可更短 |
| 审计日志保存期限 | 3 年 | |
| 备份异地保管位置 | 未定 | 与部署方案一起定 |
| 错误通知去向 | 未定（只写日志） | Slack / 邮件网关 / Sentry 等，设 `ERROR_WEBHOOK_URL` 即可 |

## 口コミとキャンセル待ち（0022）

口コミは対応完了した予約に一件だけ投稿できる。投稿・審査状況の確認は予約番号と電話番号下4桁、または本人が会員アカウントに紐付けた予約を会員ページから利用する。勤務店の店長と本部の別アカウントが両方承認した口コミだけを掲載する。審査理由には電話番号などの個人情報を記入しない。評価項目は `review_dimensions` で管理し、使用済み項目は削除せず `enabled` を切り替える。

時間表の満枠からキャンセル待ちに登録できる。お客様は登録時に表示されたキャンセル待ち受付番号と登録電話番号で予約照会ページから状況を確認する。取消・改期等で空きが出ると、システムはサイト内に通知記録を作成し、勤務店の予約台帳に電話連絡のタスクを表示する。SMS・メールの外部送信、予約の自動確定、派遣は行わない。空きは確保されないため、希望者は通常の予約手続きに進む。連絡先の表示と連絡済み操作を監査ログに記録する。候補は開始時刻に自動失効し、電話を含む受付記録は既存のゲスト個人情報保存期限に従って定期削除する。
