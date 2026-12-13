# 部署方案（草案，未购买、未部署）

状态：2026-12-12 起草，**需客户拍板后才执行**。本文件只做选型与清单，不含任何账号、密钥或真实主机名。
标「〔推测〕」的是开发方暂定的判断，签约前必须向服务商取得书面确认。

## 1. 约束（来自施工计划书与现有代码）

| 约束 | 出处 | 对部署的要求 |
|---|---|---|
| 东京区域 | 主人指示；§3「全系统以 Asia/Tokyo 为准」 | 应用与数据库都放在东京（或大阪备援），延迟与数据所在地一致 |
| 服务条款允许合法的成人行业网站 | 主人指示 | 选型第一道门槛，见 §2 |
| 单体 Next.js 16（`next build && next start`）+ PostgreSQL 16 | README | 需要 Node 22 长驻进程（不是纯静态托管）；PG 需 `btree_gist` 扩展 |
| 事务＋排他约束防双约 | §6 | 托管 PG 必须是真 PostgreSQL（不能换成不支持 `EXCLUDE` 的兼容库） |
| 到期清理每分钟一次 | `docs/admin-console.md` §2.4 | 一期单实例：进程内＋页面加载时顺带执行；多实例时需外部定时任务 |
| 照片/视频原图私有、派生图公开 | §3、§9 | S3 兼容对象存储：私有桶＋公开派生图（可经 CDN） |
| 开发/测试/生产三环境隔离 | §3 | 三套独立数据库与密钥；测试环境只放虚构数据 |
| 备份加密＋恢复演练、个人信息留存期限 | §10 | 托管 PG 的自动备份＋时间点恢复（PITR），每季度做一次恢复演练 |
| 一期不做在线支付 | §11 | 不涉及支付网关审查（二期如接卡支付另行评估） |

## 2. 服务条款核查（2026-12-12 阅读原文）

下表只摘条款原文对「合法成人内容/成人行业网站」的态度。**没有一家写明「风俗店官网可以」**，结论都需签约前书面确认。

| 服务商 | 条款怎么写 | 判断 |
|---|---|---|
| **AWS**（东京 ap-northeast-1） | AUP 只禁止违法/欺诈及「child sexual exploitation or abuse」，未提成人内容（[AWS AUP](https://aws.amazon.com/aup)） | **可作为首选**〔推测〕：条款最窄。签约前经 AWS 日本销售/支持取得书面确认 |
| **Google Cloud**（东京 asia-northeast1） | AUP 禁止违法活动（含儿童性剥削）与非自愿私密影像，未提合法成人内容（[GCP AUP](https://cloud.google.com/terms/aup)） | **备选**〔推测〕，同样需书面确认 |
| **GMO クラウド VPS**（国内） | 社区整理转引其 FAQ：「可能です。ただし…法令または公序良俗に反する内容は禁止」（二手资料，见下方来源） | 国内 VPS 备选；需自行运维 PG、备份与补丁 |
| Vercel | AUP 禁止「offensive, obscene, graphic」内容与「objectionable purpose」；官方社区对同类问题未给结论，只让联系法务（[AUP](https://vercel.com/legal/acceptable-use-policy)、[社区回答](https://community.vercel.com/t/can-i-host-a-non-explicit-escort-showcase-site-on-vercel/14060)） | **不采用**：风险高，且被判违规时整站下线 |
| ConoHa | 会員規約第21条(24)禁止「性的な好奇心を煽る情報を掲載する行為」（[規約](https://www.conoha.jp/agreement/)） | **不采用** |
| エックスサーバー | 利用規約第24条禁止猥褻表现、裸体图像等（[規約](https://www.xserver.ne.jp/rule/rule_server.php)）；VPS 据二手资料亦不可 | **不采用** |
| さくらインターネット | 帮助页禁止「わいせつ」内容；二手资料称租赁服务器禁止成人站（[ご利用にあたって](https://help.sakura.ad.jp/purpose_beginner/2547/)） | **不采用** |
| KAGOYA | 二手资料转引第27条「アダルト系コンテンツ及びそれに関連するサイト」禁止 | **不采用** |

二手资料：[性表現に比較的寛容な日本のインターネット事業者はどこか（villagepump, 2026-06）](https://scrapbox.io/villagepump/%E6%80%A7%E8%A1%A8%E7%8F%BE%E3%81%AB%E6%AF%94%E8%BC%83%E7%9A%84%E5%AF%9B%E5%AE%B9%E3%81%AA%E6%97%A5%E6%9C%AC%E3%81%AE%E3%82%A4%E3%83%B3%E3%82%BF%E3%83%BC%E3%83%8D%E3%83%83%E3%83%88%E4%BA%8B%E6%A5%AD%E8%80%85%E3%81%AF%E3%81%A9%E3%81%93%E3%81%8B)。社区页面，作者本人也提示以各社最新条款为准。

**域名注册商也要查**：部分注册商（例：二手资料提到 Interlink 系明确禁止含性表现的站点）对成人站有单独限制。域名与 DNS 建议放在已确认的云服务内（如 Route 53）或经确认的注册商。

## 3. 推荐方案：AWS 东京区域

```
Route 53（DNS）
   └─ ALB（HTTPS，ACM 证书）
        └─ ECS on Fargate：Next.js 容器 ×1（一期单实例）
              ├─ RDS for PostgreSQL 16（Multi-AZ 二期再开；一期单 AZ + 自动备份 + PITR）
              ├─ S3 母版桶：原图（不开匿名读，ECS 任务角色访问）
              ├─ S3 派生图桶：同样不开匿名读，由应用 /media/p 每次查库后转发（下架即 404，不靠缓存失效）；CloudFront 列为以后的选项
              └─ Secrets Manager：DATABASE_URL 等
EventBridge Scheduler（多实例时）→ 每分钟调用到期清理端点
CloudWatch Logs（不记录电话号码与预约明细，§10）
```

理由：
- 条款最窄（§2）；东京区域齐全；RDS 支持 `btree_gist`，有自动备份与时间点恢复，满足 §10 的备份与恢复演练。
- Fargate 跑容器，免管服务器补丁；一期单实例即可，与「进程内到期清理」的现有实现一致。
- 三环境用三个 AWS 账号或至少三套 VPC/RDS 隔离；测试环境只灌虚构种子数据。

一期规模（3 家店、几名店员）选最小规格即可；费用以 AWS 官方计价器估算后报客户，本文件不写金额〔需报价时再算〕。

### 与运维/基础设施文档的对齐

运维与数据治理写在 [`docs/operations.md`](operations.md)，基础设施代码草案（CDK，只 synth 不部署）与部署顺序写在 [`docs/infrastructure.md`](infrastructure.md)（§6），两处重叠时以它们为准。部署时要照顾到的几点：

- **环境变量**：除 `DATABASE_URL`、`SITE_INDEXABLE` 外，另有 `STORAGE_BUCKET`（母版）、`STORAGE_PUBLIC_BUCKET`（派生图）、`STORAGE_REGION`，以及 `APP_ENV`（development/test/staging/production）、`LOG_LEVEL`、`ERROR_WEBHOOK_URL`、`APP_RELEASE`、`BACKUP_*`；模板在 `deploy/env/*.env.example`。预发/生产启动时会校验，残留 `TEST_DATABASE_URL`/`E2E_DATABASE_URL` 会拒绝启动；AWS 上凭证走 ECS 任务角色，设了 `STORAGE_ACCESS_KEY` 也会拒绝启动。
- **来源 IP**：ALB 会在 `X-Forwarded-For` 末尾追加客户端 IP，与 `TRUSTED_PROXY_HOPS=1`（默认）一致；若前面再加 CloudFront，改为 2（见 `docs/security.md`）。
- **健康检查**：ALB 目标组用 `GET /api/health`（库不通返回 503）。
- **照片存储**：S3 已接上。设 `STORAGE_BUCKET` 与 `STORAGE_PUBLIC_BUCKET` 即切到 S3，不用 EFS（`MEDIA_ROOT` 只用于本地开发）。
- **备份任务**：必须设 `BACKUP_S3_URI`；镜像需带 aws CLI 与 `postgresql16-client`。备份桶内文件 90 天后删除（备份含客人信息，须短于 365 天匿名化期限）。
- **定时任务**（EventBridge Scheduler → ECS 任务）：`ops:retention` 每天、`media:sweep` 每小时、`ops:backup` 每天。`ops:restore-drill` 由持钥人每月手动执行（解密要用离线保管的 age 私钥，不能放进定时任务）。

### 备选 A：Google Cloud 东京
Cloud Run（容器）＋ Cloud SQL for PostgreSQL 16 ＋ Cloud Storage。结构与 AWS 同构，迁移成本低。注意 Cloud Run 按请求伸缩，进程内定时任务不可靠，需配 Cloud Scheduler 调用到期清理端点。

### 备选 B：国内 VPS（GMO 系）
一台 VPS 跑 Docker（Next.js + PostgreSQL 16）。便宜、国内厂商沟通方便，但 PG 备份、补丁、监控、加密都要自己做，恢复演练成本高。只建议在客户明确要求国内厂商时采用。

## 4. 上线前清单（部署相关）

1. **向选定服务商取得书面确认**：说明业态（日本合法登记的性风俗特殊营业的官网与预约系统，含 18 禁年龄确认，不含违法内容），确认不违反 AUP。保存回复。
2. 计划书 §2 前置门：各店届出种别、可公开地址、广告标示——确认前生产环境 `shops.is_public = false`、不接真实订单。
3. 三环境：开发（本地 docker compose）、测试（云上，虚构数据，`APP_ENV=staging`）、生产。
4. 数据库：`npm run db:migrate` 由部署流水线执行；**生产绝不运行 `db:seed`**（脚本已在 `NODE_ENV/APP_ENV=production` 下拒绝运行）。
5. 密钥只放 Secrets Manager；`.env` 不进仓库。
6. 备份：自动备份保留期、PITR 开启；上线前做一次「恢复到新实例→应用连上→抽查数据」的演练并记录（步骤见 `docs/operations.md`，部署顺序见 `docs/infrastructure.md` §6）。
7. 日志：确认访问日志不含电话号码、预约详情、免登录凭证（URL 参数里本来就不放，§10）。
8. 到期清理：单实例部署确认进程内任务在跑；扩到多实例前先配外部定时任务。
9. SEO：上线时去掉全站 `noindex` 与 robots 全禁，按 `scripts/seo-check.ts --strict` 全部通过、在 Search Console 验证所有权并提交 sitemap（§14）。
10. 端到端验收：`npm run e2e` 在 CI/本地对生产构建跑（它会清空自己的 E2E 库，所以不能指向预发/生产；预发环境启动时也会拒绝 `E2E_DATABASE_URL`）。全部通过且「待测」项清零（见 `docs/acceptance-e2e.md`），再在预发环境人工走一遍三端并跑 `npm run seo:check -- <预发 URL>`，之后才切生产。

## 5. 待客户拍板

1. 云服务商（推荐 AWS 东京）与付费账号归属（客户名义开户，开发方只拿 IAM 权限）
2. 域名与注册商
3. 是否需要大阪区域备援（一期默认不做）
4. 预算上限（按计价器估算后报）
