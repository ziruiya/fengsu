# 一店一站与店铺分支

计划书 §0.2（v1.3，2026-12-13）。客户要求客人看不到其他分店：**一个网站只展示一家店**，每家店的装修放在自己的分支上。

## 1. 怎么锁定成一家店

| 环境变量 | 说明 |
|---|---|
| `SITE_SHOP_SLUG` | 本站店铺的 slug（如 `komaki`）。只许小写英数字和连字符，写错直接报错。**构建和运行都要设**（页面壳在构建时预渲染）。不设＝多店站（开发、测试用）。 |
| `SITE_NAME` | 站名，一店一站时就是店名（页眉、首页标题、title 后缀）。 |

实现集中在 `src/server/site-shop.ts`：客人端所有「店铺公开」「女孩公开」的 SQL 判定都经过 `publicShopSql()` / `publicCastSql()`，锁店后只认本站店铺。
单店化 B-2（2026-12-17）起管理端同样单店：URL 去掉 `[shopId]`（`/admin/*` 根层级，旧 URL 301），HQ 层并入单店管理端，角色判定去 shop 维度（单店全局），店铺切换器删除、页眉显示本店店名。管理端经 `getSiteShop()`（`src/server/shops.ts`）解析本站：设了 `SITE_SHOP_SLUG` 按 slug 取（不看 `is_public`），未设取最早创建的店；DB 里仍有演示店（gifu/nagoya）时管理端查询一律按本站过滤、不列出演示店。`user_roles.shop_id` 列保留不动（C 档删）：新建/授予 staff/manager 时仍填本站 id 以满足 DB CHECK，授权判定不再读它；DB `shifts_guard` 直改入口仍按该列校验。种子三店 `created_at` 按 PILOT_SHOPS 顺序错开 1 秒，保证未设 slug 时 fallback 确定性落到小牧。


锁店后客人端的表现：

- 首页、店铺页、エリア/駅着陆页、sitemap 只有本店；其他店的店铺页、女孩页返回 404。
- 女孩：所属本店的人，加上近 30 天内在本店有确认出勤的応援女孩。她的个人页、日记页只显示本店出勤，所属店写本店，不打「応援」标记。
- 页脚、面包屑的「店舗一覧」改叫「トップ」；料金页不出「他店舗所属の女の子」说明。

测试：`tests/unit/site-shop.test.ts`、`tests/db/single-shop-site.test.ts`。

## 2. 分支规则

```
main            共用代码 + 默认装修（夜刊式）。所有功能、修复、迁移只在这里改。
shop/komaki     小牧店装修（粉色柔和）
shop/gifu       以后：岐阜店装修
shop/nagoya     以后：名古屋店装修
```

店铺分支**只许改**这些文件：

- `src/app/(public)/[lang]/theme.ts`：字体（next/font，构建时自托管）和主题名。
- `src/app/(public)/[lang]/theme.css`：配色与字体变量、本店专用的外观覆盖（选择器带 `.theme-<名>`）。
- `public/shops/<slug>/`：本店素材（虚构/已授权的图，不许放真实客人信息）。
- `deploy/shops/<slug>.env.example`：本店部署用环境变量模板（不含密钥）。

其他文件在店铺分支上一律不改。需要改业务代码时：回 `main` 改、测、推，再合并到各店铺分支。

## 3. 把 main 的修复同步到店铺分支

```bash
git checkout shop/komaki
git pull --ff-only origin shop/komaki
git fetch origin main
git merge --no-edit origin/main      # 不 rebase、不 force push
npm run typecheck && npm test && npm run build
git push origin shop/komaki
```

因为店铺分支只碰上面几个装修文件，合并基本不会冲突；真冲突了，冲突只会在装修文件里，保留店铺分支的装修、吸收 `main` 的结构改动。

## 4. 新开一家店

1. `git checkout -b shop/<slug> origin/main`
2. 改 `theme.ts` / `theme.css`，放素材到 `public/shops/<slug>/`，写 `deploy/shops/<slug>.env.example`（`SITE_SHOP_SLUG=<slug>`、`SITE_NAME=<店名>`）。
3. 跑测试和构建，推分支。
4. 部署这家店的网站时从 `shop/<slug>` 构建。

## 5. 版本号

版本号以 `main` 的 `package.json` 为准；店铺分支合并 `main` 后版本随之更新，装修改动在店铺分支上记在提交说明里。

## 6. 部署构建必须带 .env 环境（2026-12-17 事故定版）

构建命令必须先把 `.env` 载入 shell 环境再 build：

```bash
set -a; . ./.env; set +a; npm run build
```

原因：`SITE_SHOP_SLUG` / `SITE_NAME` / `SITE_INDEXABLE` / `APP_BASE_URL` 等在
**构建时**就被烤进页面壳（预渲染）。不带 env 构建会把壳烤成多店模式——
2026-12-17 早晨事故：无 env 构建上线后，公网一度显示多店的 `hero.jpg` 与
测试横幅（开发环境 badge），而不是本店的 campaign-banner 与正式站名。
部署前核对：构建日志/页面壳里是本店 slug 与站名，`SITE_INDEXABLE=true`
只在正式域名部署时开启。运行环境同样要设同一组变量（构建和运行都要设）。
