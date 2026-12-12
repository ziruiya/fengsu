# 环境配置模板

四套环境共用同一份代码与同一个镜像，只靠环境变量区分（`APP_ENV`）。说明见 [docs/operations.md](../../docs/operations.md) §6。

| 文件 | 用途 |
|---|---|
| `development.env.example` | 本机开发（复制为仓库根的 `.env`） |
| `test.env.example` | CI / 本机跑集成测试 |
| `staging.env.example` | 预发：与生产同构、只放虚构数据、永不收录 |
| `production.env.example` | 生产：值由托管平台的密钥管理注入，**不落文件、不进仓库** |

填好的文件一律不提交（根目录 `.env*` 已被忽略；本目录只放 `*.example`）。部署前跑 `npm run env:check` 校验。
