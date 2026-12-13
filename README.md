# fengsu

日本风俗连锁店自有预约网站（客户项目，私有仓库）。

三端构成（同一个应用，按角色分路由，见计划书第 3 节「单体 Web 应用」）：
- **客人端**（`src/app/(public)`）：年龄确认 → 选店铺 → 店铺页（トップ/女の子一覧/出勤情報＋30 分时间表/料金/店舗情報）→ 女孩个人页（全连锁一个，按「日期＋店铺」分段的时间表）→ 免登录 5 步预约（最后一步必填电话）→ 仮予約受理；凭予約番号＋电话下 4 位查询/取消。见 [docs/guest-site.md](docs/guest-site.md)。
- **管理端**（`src/app/admin`）：按店铺隔离的台账入口、7 日出勤表（含申请中）；预约台账/电话确认/派单/报表后续接入。
- **女孩端**（`src/app/cast`）：今日任务（不含客人电话/姓名）与辞退、暂停接单、応援确认/异议、跨店出勤表与出勤申请/撤回/取消申请、本人バック明细，见 [docs/cast-portal.md](docs/cast-portal.md)。
- **服务端**（`src/server`）与**数据库迁移**（`db/migrations`）：店铺/女孩/班表/商品目录/账号角色/审计，以及数据库层的不变量约束。

## 施工正本

施工前必读：[docs/construction-plan.md](docs/construction-plan.md)（v1.2）。试点店与测试数据：[docs/pilot-shops.md](docs/pilot-shops.md)。

设计文档：[客人端](docs/guest-site.md)・[预约内核](docs/booking-kernel.md)・[计价引擎](docs/pricing.md)・[跨店派遣（応援）数据模型](docs/cross-shop-dispatch.md)・[管理端设计稿](docs/admin-console.md)・[女孩端](docs/cast-portal.md)・[中日双语](docs/i18n.md)・[安全与隐私](docs/security.md)。

操作手册（中日双语，店员／店长／总部与财务／女孩）：[docs/manual/](docs/manual/README.md)。

要点（与计划书冲突时以计划书为准）：
1. 网站/电话/现场接单共用同一本预约台账，禁止第二套账。
2. 客人提交＝仮予約；管理方电话确认后才确定；未确定不许派遣。
3. 价格只许一处维护，展示价与计价同源同版本。
4. 占位、超时释放、双约防护按计划书第 6 节实现（事务＋区间重叠约束）。
5. 女孩一人一身份，所属店只是属性；班次带勤務店，可用性全连锁一本账（计划书第 15 节）。

## 技术选型与理由

| 层 | 选择 | 理由 |
|---|---|---|
| 框架 | **Next.js 16（App Router）+ React 19 + TypeScript** | 计划书 14.1.2 要求 SSR：公开页 HTML 直接含店名/出勤/料金正文；三端在同一代码库按路由分区，Server Components 让数据访问与鉴权留在服务端，电话等个人信息不进客户端包。TypeScript 一门语言覆盖前后端，三个讨论串并行开发时类型可共享。 |
| 数据库 | **PostgreSQL 16** | 计划书第 3 节要求关系型＋事务＋区间重叠约束。PG 原生 `tstzrange` + `btree_gist` 的 `EXCLUDE` 排他约束能在数据库层保证「同一人/同一资源区间不重叠」，并发下只成一单，不靠「先查后写」。 |
| 数据访问 | **`pg` 直连 + 手写 SQL**，迁移为纯 SQL 文件 | 核心不变量（排他约束、跨表一致性外键、CHECK）必须原样写在 SQL 里；ORM 生成的迁移表达不了 `EXCLUDE`，反而要两处维护。迁移器很小（`src/server/migrate.ts`），按文件名顺序、每文件一个事务执行。 |
| 鉴权 | 自建会话（DB 存令牌 SHA-256、httpOnly cookie）+ scrypt 口令 | 一期只有店员/女孩登录，客人免登录；角色与店铺范围是业务规则（第 4 节），放在 `src/server/authz.ts` 纯函数里可单测。每个页面/动作自行调用 `require*`，不依赖 layout 拦截。 |
| 测试 | **Vitest**（单测 + 连真实 PG 的集成测试） | 区间约束、并发、店铺隔离必须对真实 PostgreSQL 测。集成测试用 `TEST_DATABASE_URL`（库名须含 `test`），每个文件重建 schema→迁移→种子。进程时区故意设为 UTC，保证代码不依赖服务器时区。 |
| 图片处理 | **sharp** | 照片上传时转正并去掉 EXIF/GPS 等全部元数据，审核通过时生成多尺寸 webp（计划书 §9）。libvips 原生实现，速度与内存占用适合服务端；预编译包随 npm 安装，无需系统依赖。见 [docs/media.md](docs/media.md)。 |
| 样式 | Tailwind CSS 4 | 手机优先、无需设计系统即可快速迭代。 |
| 部署 | **未定**（假设：Node 22 容器 + 托管 PostgreSQL，东京区域） | 需与客户确认托管方与预算。应用无状态、`next build && next start` 即可运行；三环境（开发/测试/生产）用不同 `DATABASE_URL` 隔离。注意部分托管平台可能不允许成人内容，选型时须确认条款。 |

## 时间约定

全系统以 **Asia/Tokyo** 为准（`src/lib/time/tokyo.ts`）：
- 数据库存绝对时刻（`timestamptz`），连接会话时区固定 `Asia/Tokyo`。
- 「营业日」以店铺切换时刻（`shops.day_cutoff_hour`，默认 6）为界；30 小时制表记只用于输入与显示：营业日 12/12 的 `27:30` = 12/13 03:30 JST。
- 营业时间存「营业日 0:00 起的分钟数」（`open_minute` / `close_minute`，上限 1800 = 30:00）。

## 本地开发

```bash
cp .env.example .env            # 按需修改
docker compose up -d db         # 或使用本机 PostgreSQL 16（需 btree_gist 扩展）
npm install
npm run db:migrate && npm run db:seed
npm run dev                     # http://localhost:3000
```

测试账号见 [docs/pilot-shops.md](docs/pilot-shops.md)。照片文件存于 `MEDIA_ROOT`（默认 `./media`）；设了 `STORAGE_BUCKET` 就改存 S3（本地可 `docker compose up -d s3` 起 S3 兼容服务，见 [docs/media.md](docs/media.md) §5）。残留清扫：`npm run media:sweep`。常用命令：`npm run lint` / `npm run typecheck` / `npm test` / `npm run build`。CI（`.github/workflows/ci.yml`）在 PostgreSQL 16 服务容器上依次跑这些。

运维（定时任务、个人信息保存期限、审计日志、日志与监控、备份/恢复演练、四套环境）见 [docs/operations.md](docs/operations.md)。
AWS 东京的基础设施代码（CDK 草案，未部署）在 `infra/`，容器镜像 `Dockerfile`，见 [docs/infrastructure.md](docs/infrastructure.md)；校验：`npm --prefix infra ci && npm --prefix infra run check`。

演示/压测数据（三店几十名女孩、数周的班次・预约・完成・收款，只灌开发库）：`npm run db:demo`；负载测试：`npm run loadtest`。见 [docs/demo-and-loadtest.md](docs/demo-and-loadtest.md)。

## 目录

```
db/migrations/        纯 SQL 迁移（编号递增，已发布的不改，只追加）
src/app/(public)/     客人端（年龄确认在此 layout）
src/app/admin/        管理端
src/app/cast/         女孩端
src/app/login/        店员/女孩登录
src/lib/time/         东京时区与 30 小时制
src/lib/auth/         会话与鉴权（DAL，仅服务端）
src/server/           数据访问、角色规则、种子
src/server/booking/   预约内核入口
src/server/pricing/   计价引擎
src/server/dispatch/  班次审批（応援双店长）、请假停工、店员待办、结算与报表、空档、店间分账报表
src/server/content/   资料/照片投稿与审核
src/server/media/     媒体存储抽象与图片处理（去元数据、派生图）
src/app/media/        公开派生图与私有母版的鉴权路由
src/server/ops/       运维：保存期限与匿名化、审计查询、脱敏日志与错误上报、环境校验
scripts/ops/          定时任务与运维脚本（保存期限、加密备份、恢复演练、环境检查）
deploy/env/           开发/测试/预发/生产的环境变量模板
tests/unit/           纯函数单测
tests/db/             连 PostgreSQL 的集成测试
```

## 已知限制

- 版本化价格簿、计价引擎、下单价格快照和价格维护管理画面均已实现，见 [docs/pricing.md](docs/pricing.md)。二期待做优惠券、积分、多人コース倍率、支付手续费（随在线支付）。
- 无权访问的页面返回 404 页面内容，但因流式渲染 HTTP 状态码为 200（页面不含任何受保护数据）。
- 一期试点期间全站 `noindex` 且 robots 全禁（`SITE_INDEXABLE` 开关，见 [docs/guest-site.md](docs/guest-site.md)）；SEO 施工项已就位，上线时打开开关并提交 Search Console。
- DB 集成测试按设计使用真实时钟。占位截止前的剩余值班时长少于 `min_callback_window_minutes` 时，系统按预期以 `FS016` 拒绝创建 Web 占位。营业日切换前约 10 分钟跑全套测试会导致 Web 占位测试失败（测试将值班窗口放宽至 `0–1800`，以 6 点切日，对应 JST 05:50–06:00），CI 应避开此时段。

## 仓库规矩

- 长线分支只有 `main`，外加各店装修分支 `shop/<slug>`（一店一站，计划书 §0.2，主人 2026-12-13 定的唯一例外）。店铺分支只改装修文件，`main` 的修复用 `git merge main` 同步过去，不 rebase、不 force push，见 [docs/shop-branches.md](docs/shop-branches.md)。短命分支落 PR 后即删。
- 每个可验收批次一个提交，不攒大坨。
- 密钥、客户真实信息、真实照片**禁止入仓**；配置一律走环境变量（见 `.env.example`）。
- 测试用虚构数据；生产数据不进本仓。
