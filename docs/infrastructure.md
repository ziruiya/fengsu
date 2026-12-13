# 基础设施即代码（草案，未部署）

AWS 东京区域（ap-northeast-1）的全套资源，用 AWS CDK（TypeScript）写在 `infra/`。**只有代码和文档：没有开通账号、没有部署、没有花钱。**
托管选型、费用与条款核查以 [deployment.md](deployment.md) 为准；每天跑什么、备份与保存期限以 [operations.md](operations.md) 为准；
照片存储见 [media.md](media.md) §5。本文只讲「代码里建了什么、为什么这样建、真要部署时按什么顺序做」。

## 1. 校验（不需要 AWS 凭证）

```bash
npm --prefix infra ci
npm --prefix infra run check   # tsc + staging/production 两套 cdk synth --strict，含 cdk-nag（AwsSolutions 规则包）
```

synth 不连 AWS：账号留空（模板与账号无关），区域固定东京。`check` 里传的证书 ARN、age 公钥是占位值，只为让 `--strict` 通过。
cdk-nag 的每条豁免都写在代码里并附理由（`Validations.of(...).acknowledge`），新增资源若触发新规则，synth 会直接失败。

## 2. 两个栈

| 栈 | 内容 | 为什么分开 |
|---|---|---|
| `Fengsu-<env>-Data` | VPC（2 AZ：公有／应用私有／DB 隔离子网，NAT 1 台，S3 网关端点，拒绝流量的 Flow Log）、RDS PostgreSQL 16、S3 桶 4 个、Secrets Manager 2 个 | 有状态。生产开终止保护；RDS 删除时留快照，桶一律 RETAIN |
| `Fengsu-<env>-App` | ECR、ECS 集群、Fargate Web 服务＋ALB、定时任务、日志、告警 | 无状态，可随时删掉重建，不碰数据 |

DB 安全组的入站规则建在 App 栈里，所以 Data 栈从不依赖 App 栈；跨栈引用用 weak（`cdk.json`），避免「导出值被占用删不掉」的死锁。

环境差异只在 `infra/lib/config.ts`：

| | staging | production |
|---|---|---|
| RDS | t4g.micro、单 AZ、备份 7 天、无删除保护 | t4g.small、Multi-AZ、备份 14 天、删除保护 |
| Web 任务 | 0.5 vCPU / 1 GB ×1 | 1 vCPU / 2 GB ×1 |
| 日志保留 | 30 天 | 90 天 |

都是 ARM64（Graviton）Fargate。规格是试点起步值，压测结果（docs/demo-and-loadtest.md）出来后再调。

## 3. 关键设计

**数据库**
- PostgreSQL 16（`btree_gist` 在 RDS 允许列表里，迁移用管理员账号建）。`rds.force_ssl=1`；连接串用 `sslmode=verify-full`。
- 自动备份＝PITR（7/14 天），备份窗口 03:00–04:00 JST，在 `ops:retention`（04:00）之前。
- **不记录 SQL 语句**（`log_statement=none`）：语句里可能有电话号码；只记 2 秒以上慢查询的耗时。
- 两个密钥：`fengsu-<env>-db-admin`（RDS 生成，只给迁移/运维用）、`fengsu-<env>-app-database-url`（应用用的非超级用户连接串，部署时由人填，见 §6）。

**照片（S3）**
- `media-private`（母版）、`media-public`（派生图）两个桶：全部 Block Public Access、SSE-S3、强制 TLS、版本管理、旧版本 30 天后删除、访问日志。
- 一期**不开匿名读、不接 CloudFront**：`/media/p/...` 每次查库确认仍公开再从 S3 取，「下架即 404」不靠缓存失效。
- 应用用任务角色访问，不放访问密钥（预发/生产设了 `STORAGE_ACCESS_KEY` 启动校验会拒绝）。
- S3 上的照片不进备份 tar 包，靠版本管理恢复（30 天内）。

**备份桶** `backups`：`ops:backup` 产生的 age 加密文件。30 天后转低频存储，**90 天后删除**——备份里有客人信息，保留期必须明显短于 365 天的匿名化期限，否则匿名化形同虚设。

**Web 服务**
- ALB（HTTPS，TLS 推荐策略，HTTP→HTTPS 跳转，丢弃非法头）→ 私有子网里的 Fargate 任务，端口 3000。
- 健康检查 `GET /api/health`（库不通回 503）。部署失败自动回滚（circuit breaker），滚动时先起新任务再停旧任务。
- `TRUSTED_PROXY_HOPS=1`：ALB 只追加一段 X-Forwarded-For（docs/security.md）。
- ALB 访问日志进单独的桶，90 天。只有 IP 与路径，预约详情本来就不进 URL。
- `SITE_INDEXABLE=false` 写死在任务定义里：试点期主人发话前不开放收录。

**定时任务**（EventBridge Scheduler → 同一镜像起一次性 ECS 任务，失败重试 2 次）

| 任务 | 时间 | 权限 |
|---|---|---|
| `npm run ops:retention` | 每天 04:00 JST | 只连库 |
| `npm run media:sweep` | 每小时 | 连库＋两个照片桶的读/删 |
| `npm run ops:backup` | 每天 05:00 JST（给了 age 公钥才建） | 连库＋备份桶只写 |
| `ops:restore-drill` | **不自动跑**：解密要离线保管的 age 私钥，由持钥人每月手动执行（operations.md §5.3） | — |

`backup.sh` 设了 `BACKUP_S3_URI` 却没有 aws CLI 时现在直接失败（ECS 上本地目录是临时的，不能假装备份成功）。

**告警**（SNS 主题 `fengsu-<env>-alarms`，可订阅邮件）：目标不健康、5 分钟 5xx ≥10、RDS CPU ≥80%、RDS 剩余空间 <2 GiB、应用错误日志 5 分钟 ≥5 条、任一定时任务退出码非 0。

## 4. 容器镜像

根目录 `Dockerfile`：Ubuntu 24.04（自带 `postgresql-client-16` 与 `age`）＋ Node 22 ＋ aws CLI。Web 与所有定时任务用同一个镜像，只换命令。
镜像里没有密钥、没有数据（`.dockerignore` 排除 `.env*`、`media/`、`infra/`、`tests/`）。目前保留开发依赖，因为定时任务用 tsx 直接跑 TypeScript；
以后可把脚本预编译成 JS 再瘦身。ECR 标签不可变，部署时用 git SHA 做标签（同时写进 `APP_RELEASE`）。

## 5. 环境变量对照

与 `deploy/env/{staging,production}.env.example` 一致。CDK 写进任务定义的只有非密配置：
`APP_ENV`、`NODE_ENV`、`APP_BASE_URL`、`APP_RELEASE`、`STORAGE_BUCKET`、`STORAGE_PUBLIC_BUCKET`、`STORAGE_REGION`、`SITE_INDEXABLE`、`TRUSTED_PROXY_HOPS`、`LOG_LEVEL`（备份任务另加 `BACKUP_*`）。
`DATABASE_URL` 从 Secrets Manager 注入。`ERROR_WEBHOOK_URL` 需要时再加成密钥。

## 6. 真要部署时（需主人批准后才做）

1. 准备 AWS 账号（东京），开 MFA，用 IAM Identity Center；CI 用 GitHub OIDC，不发长期密钥。
2. ACM 在东京申请证书（DNS 验证）；准备告警邮箱；持钥人生成 age 密钥对，只把公钥交出来。
3. `npx cdk bootstrap aws://<账号>/ap-northeast-1`。
4. `npx cdk deploy Fengsu-<env>-Data -c env=<env>`。
5. 用管理员密钥连库：建应用角色（非超级用户，只给 fengsu 库的读写），执行 `npm run db:migrate`（staging 再 `db:seed`），把应用连接串（`sslmode=verify-full`）写进 `fengsu-<env>-app-database-url`。
6. 构建并推送镜像：`docker build --platform linux/arm64 -t <ECR>/fengsu-<env>-app:<sha> .`。
7. `npx cdk diff` 确认后 `npx cdk deploy Fengsu-<env>-App -c env=<env> -c imageTag=<sha> -c certificateArn=... -c baseUrl=https://... -c alarmEmail=... -c backupAgeRecipients="age1..."`。
8. DNS 指到 ALB；按 deployment.md 的上线前清单验收（含 PITR 恢复演练）。

## 7. 草案里还没做的

- 迁移任务（部署流水线里先跑 `db:migrate` 的一次性任务）与 GitHub Actions 部署流程。
- 管理员密钥自动轮换（cdk-nag SMG4 已豁免并注明）。
- WAF（登录防爆破与限流目前在应用层，docs/security.md）、CloudFront。
- 镜像瘦身（预编译脚本、去掉开发依赖）。
