# 安全与隐私（审查记录）

2026-12-12 全仓审查。范围：鉴权绕过、店铺隔离、电话遮盖与查看留痕、跨店报酬可见性、注入、限流、日志泄露、响应头。

## 结论一览

| 项目 | 现状 | 依据 |
|---|---|---|
| 鉴权 | 每个页面、每个 Server Action、`ledger/feed` 路由各自调用 `require*` / `canAccessShop`，不依赖 layout | `src/lib/auth/session.ts`、各 `actions.ts` |
| 店铺隔离 | 无权的店一律 404；单据/班次/待办按 `shop_id` 二次校验；应援班次只对勤務店与所属店可见 | `src/server/admin/*`、`tests/db/access.test.ts` 等 |
| 电话 | 管理端只给遮盖值，完整号码只经 `revealPhone` 返回且每次写 `booking.phone_reveal` 审计；女孩端任务不含电话与姓名；客人端只显示遮盖值 | `src/server/admin/ledger.ts`、`src/server/cast/portal.ts` |
| 报酬 | 个人バック明细只给本人和 hq/finance；店长只看本店（勤務店）当日合计 | `getCastBackStatement`、`src/server/admin/reports.ts` |
| 注入 | SQL 全部参数化；拼接的只有代码内常量（列清单、表名常量） | — |
| 日志 | 应用代码无 `console.*` 输出个人信息；审计 `detail` 不含电话 | — |
| 密码/会话 | scrypt；会话令牌 32 字节随机、库里只存 SHA-256；httpOnly + SameSite=Lax；失效用户的会话立即无效 | `src/server/users.ts` |

## 本次修复

1. **登录防爆破**（新增）：同一登录名 15 分钟失败 5 次、同一来源 IP 15 分钟失败 30 次即暂停登录，暂停期间不校验密码。成功登录清除该账号计数。表 `rate_limit_hits`（0013），登录名与 IP 只存哈希。
2. **网上预约防占满**（新增）：同一电话号码同时有效的网上仮予約最多 2 件；同一来源 IP 1 小时最多提交 10 件。
3. **来源 IP 伪造**：原先取 `X-Forwarded-For` 第一段（客户端可任意伪造，可绕过予約番号照会的来源限流）。改为取可信代理追加的最后一段（`TRUSTED_PROXY_HOPS`，默认 1），见 `src/lib/request-meta.ts`。**部署时反向代理必须追加（不是透传）X-Forwarded-For。**
4. **开放重定向**：登录 `next` 与语言切换 `back` 原先放行含 Tab/换行的路径（浏览器会删掉控制字符，`/\t/evil` 变成 `//evil`）。统一用 `safeInternalPath()`。
5. **响应头**：全站 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy`，生产环境加 HSTS；`/admin`、`/cast`、`/login` 永远 `X-Robots-Tag: noindex`。

## 遗留（需要决定或上线前处理）

- CSP 尚未启用（Next 的内联脚本需要 nonce，等页面稳定后再加）。
- 登录名被他人恶意连续输错会被暂停 15 分钟（防爆破的代价）；店长可等待或由 hq 处理，暂不做解锁画面。
- `rate_limit_hits`、`guest_lookup_failures` 的旧记录：前者写入时顺手清 2 天前的，后者尚无清理任务。
