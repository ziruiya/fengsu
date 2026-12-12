# 跨店派遣（応援出勤）数据模型

对应施工计划书 v1.2 **第 15 节**（验收 15.6 ①–⑤）。正本在 `db/migrations/0006_cross_shop_dispatch.sql`，
TypeScript 入口在 `src/server/dispatch/`，验收测试在 `tests/db/cross-shop-dispatch.test.ts`。

一句话：**女孩只有一个身份，店铺是她每段班次的属性。** 不存在「女孩只属于一家店」的结构。

## 1. 核心表

| 表 | 一行是什么 | 要点 |
|---|---|---|
| `casts` | 一个女孩（全连锁唯一身份＋个人档案） | `home_shop_id`＝所属店，只是属性。艺名在法人内唯一（个人页全连锁一个）。实名 `legal_name` 只在后台。原 `cast_persons`＋`shop_casts` 合并而来，`shop_casts` 已删除 |
| `cast_home_shop_history` | 一次異動 | 改 `casts.home_shop_id` 时触发器自动记录（谁、何时、从哪到哪）。历史订单/班次/结算不迁移、不改写 |
| `shifts` | 女孩 × 时间带 × **勤務店** | `shop_id`＝勤務店；`home_shop_id`＝建班时所属店的**快照**（系统填，调用方填不进）；`is_ouen`＝两者不同 |
| `bookings` | 一单 | `shop_id`＝勤務店（价格、营收、待办都归它）；`home_shop_id`＝建单时所属店快照；`cast_id`＝人 |
| `cast_absences` | 一次请假/临时停工 | 按人生效于全店；只追加，可提前解除（`lifted_at`） |
| `booking_followup_tasks` | 一条「需要联系客人」的店员待办 | 挂在订单的勤務店上；原因：`ouen_shift_cancelled` / `shift_cancelled` / `cast_absence` |
| `shift_cancel_requests` | 一次取消已生效班次的申请 | 応援需两店店长都批准 |
| `cast_special_fees` | 某女孩某时刻起的特別指名料 | **跟人走**，全连锁一个价；只追加 |
| `cast_contracts` / `cast_contract_rules` | 女孩本人合同的一个版本及其各计价行的报酬口径 | 只追加；已被结算引用的版本不能再补规则 |
| `booking_settlements` | 一条结算分录（计提或冲正） | 记勤務店、所属店快照、营收、バック；只追加 |
| `shop_travel_buffers` | 某两店之间的移动缓冲覆盖值 | 法人默认在 `corporations.cross_shop_travel_buffer_minutes`（默认 60 分） |

## 2. 不变量（数据库保证，应用层只是提示）

| 规则（§15） | 实现 |
|---|---|
| 可用性全连锁一本账、跨店同时段防双约 | 班次：`shifts_no_overlap_per_person` 按 `cast_id` 排他（申请中也占）；预约：`bookings_no_overlap` 按 `cast_id` 排他（不分店）。同一人的排班/占位写入经 `fs_lock_cast` 串行 |
| 同日跨店留移动缓冲 | 班次守卫 `shifts_guard`：与他店有效班次的间隔 < `fs_travel_buffer(两店)` → `FS060`。缓冲里没有班次，任何店都约不进；直接重叠仍由排他约束拒绝（`23P01`） |
| 有出勤才可约（按店） | `booking_check_bookable`：服务时段必须完整落在**本店**已生效班次内（她在别店有班也不行 → `FS012`）；请假中 → `FS019` |
| 応援需双店长确认 | CHECK `shifts_confirmed_needs_approvals`：生效＝受入店（勤務店）店长确认，応援另需所属店店长确认。守卫校验签字人确实是对应店的店长（`fs_is_shop_manager`，否则 `FS067`），店员和他店店长签不了 |
| 応援班次的取消走同一审批链 | 已生效的応援班次只能经 `status='approved'` 的取消申请取消（直接改 → `FS066`） |
| 班次时间/店/人不可改 | 守卫拒绝改 `period/shop_id/cast_id`（`FS061`）：变更＝取消（走审批、生成待办）＋重新申请 |
| 取消后受影响订单无遗漏 | 触发器 `shifts_cancel_followups`：任何路径把已生效班次改成 `cancelled`，都为该班次内该店的未结束订单（仮予約・確認中・確定・派遣中）逐单生成待办 |
| 请假/停工按人生效于全店 | 触发器 `cast_absences_apply`：她在所有店的**未确认**班次 → `frozen`；期间内已有订单逐单生成待办；期间内新预约 `FS019`、新班次 `FS062` |
| 异动不改历史 | 班次、订单、结算上都存所属店快照；只有 `casts.home_shop_id` 变 |

### 班次状态

```
requested ──(所需各侧店长都确认)──▶ confirmed ──(取消申请获批)──▶ cancelled
    │  └─(任一侧店长驳回)──▶ rejected                     ▲
    │  └─(本人/店员撤回)──────────────────────────────────┘
    └─(请假停工)──▶ frozen ──(重新申请)──▶ requested
```

女孩本人对応援班次的回应 `cast_response`：`pending` → `acknowledged` / `objected`（异议不自动撤班，由两店店长处理）。

## 3. 价格与计价归属（§15.4）

- **价格跟勤務店走**：报价快照 `price_quotes.shop_id` 必须等于 `bookings.shop_id`（0004 触发器），而快照只能用该店的价格簿——応援日自然用勤務店的コース/オプション/指名料/时间带/交通費（出張費エリア表也是勤務店的）。
- **特別指名料跟人走**：`cast_special_fees`（人级、按 `effective_from` 取生效行），不再属于店铺价格簿。快照里记 `cast_id` 和所用的 `cast_special_fee_id`。编辑入口放在女孩档案（`addCastSpecialFee`）。
- **营收记勤務店**：订单完了时触发器写一条 `booking_settlements`（accrual），`working_shop_id = bookings.shop_id`，`revenue_yen = 快照总额`。
- **バック按本人合同**：取服务开始时刻生效的 `cast_contracts` 版本，对快照的每一行按 `line_kind` 规则计算：`floor(金额 × rate_bp / 10000) + fixed_yen`，没有规则的行种不计。不因応援换店换公式。当时没有合同 → `back_yen` 为空（待补登后冲正再计提），日报 `back_pending` 计数。
- **已结算不改写**：`settlement_reverse` 写反向分录；之后可 `settlement_accrue` 重算。

## 4. 报表数据（数据先留全；本部的店间分账画面已出）

| 视图 | 用途 |
|---|---|
| `report_shop_daily` | 勤務店日报：件数、其中応援件数、营收、バック、バック待补 |
| `report_inter_shop_matrix` | 店间结算矩阵：所属店 × 勤務店 × 营业日 的件数/营收/バック（是否真分账由客户拍板） |
| `report_ouen_attendance` | 所属店能查到本店女孩去别店応援的人次（班次数、人数） |
| `shift_pending_approvals` | 「待我店确认」：按 `awaiting_shop_id` 过滤即得某店店长要处理的确认与取消申请（作为勤務店侧或所属店侧） |
| `cast_free_ranges(cast, shop, range)` | 某女孩在某店的空档 = 本店已生效班次 − 她在全连锁的占用（含缓冲）− 请假。A 店被约走的时段在 B 店的空档里自动没有 |

**店间分账画面** `/admin/hq/reports`（`src/server/dispatch/inter-shop-report.ts`）：只给本部（hq）与财务（finance）。
按日期范围（最长 1 年）显示所属店 × 勤務店 的营收（记勤務店）、件数、バック矩阵，以及応援明细（出勤回数、期间内去重人数）。
CSV 导出单独授权：只给 finance，POST 且校验同源，每次写 `audit_logs(action='report.inter_shop.export', detail={from,to,rows})`；
CSV 为 BOM 付き UTF-8，文本单元格做公式注入防护。是否真做店间分账仍待客户拍板，画面只出数。

## 5. 权限（§15.5）

读取函数都带查看者（`src/server/dispatch/settlement.ts`）：

- 受入店店员看応援女孩：`listCastTasksAtShop` 只返回**本店**的单，且只有时间、コース/オプション名、状态——不含金额、报酬、她在别店的单。
- バック明细 `getCastBackStatement`：只有本人、本部、经理；任何店长/店员（含所属店、受入店）拿到 `null`。
- 日报/応援人次：本店店长或本部/经理；店间矩阵：仅本部/经理。

## 6. 给管理端的接口（`src/server/dispatch/`）

| 需求（管理端设计稿 0.1） | 用这个 |
|---|---|
| 班次按勤務店查询、能拿到所属店（标応援） | `getShopWeekBoard`（`src/server/shops.ts`）：本店所属女孩＋在本店有班的応援女孩，`ouenHere`、每格 `isOuen`；或直接查 `shifts.shop_id / home_shop_id / is_ouen` |
| 応援双店长审批状态与「待我店确认」 | `shifts.host_approved_* / home_approved_*`；`listPendingApprovals(db, shopId)`；`approveShift` / `rejectShift` / `requestShiftCancel` / `decideShiftCancel` |
| 预约按人全连锁排他、行上有勤務店 | `bookings.cast_id`（人）、`bookings.shop_id`（勤務店）、`bookings.home_shop_id`、`bookings.is_ouen` |
| 移动缓冲并入可用性 | 已在班次守卫里；管理端只读。配置：`corporations.cross_shop_travel_buffer_minutes`、`shop_travel_buffers` |
| 请假/停工与受影响订单待办 | `registerAbsence` / `liftAbsence`；`listOpenFollowups(db, shopId)` / `closeFollowup`；冻结的班次 `resubmitFrozenShift` |
| 特別指名料的存放位置 | 人级 `cast_special_fees` → 编辑入口放女孩档案（`addCastSpecialFee`），不在店铺价格簿 |

错误码见 `DISPATCH_ERRORS`（`FS060`–`FS073`）与内核的 `BOOKING_ERRORS`（新增 `FS019 cast_absent`，`FS011` 改为 `cast_not_active`，`FS012` 改为 `no_shift_at_shop`）。

## 7. 默认值与待客户拍板

| 项 | 当前默认 | 改法 |
|---|---|---|
| 同日跨店移动缓冲 | 法人默认 60 分；测试数据里岐阜⇔小牧/名古屋按店对 90 分 | 改 `corporations.cross_shop_travel_buffer_minutes` 或 `shop_travel_buffers`（只影响之后新排的班次） |
| 受入店前台「応援」标记 | 显示 | `shops.show_ouen_badge` |
| 特別指名料口径 | 跟人走、全连锁同价 | 客户定版不同时改数据结构（§15.4 写明「如客户另有定版改配置」） |
| 是否真做店间分账 | 未定，数据先留全 | 报表视图已按矩阵出数 |
| 审批人 | 只认对应店的「店长」角色，本部不代签 | `fs_is_shop_manager` 一处修改 |
| 积分（二期）全连锁通算、口コミ挂订单（三期） | 未实现 | 订单已带勤務店与所属店快照，届时直接聚合 |
