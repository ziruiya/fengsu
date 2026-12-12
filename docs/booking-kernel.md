# 预约内核（一期）

对应施工计划书 §0.2/0.4/0.5、§6、§7.1、§11 验收 ①②③④⑦。正本在 `db/migrations/0002_booking_kernel.sql`、`0004_booking_price_quote.sql`、`0005_booking_person_lock.sql`，v1.2 §15（跨店派遣）的修订在 `0006_cross_shop_dispatch.sql`（内核函数按「一人一身份、班次带勤務店」重建，详见 [cross-shop-dispatch.md](cross-shop-dispatch.md)）。TypeScript 入口在 `src/server/booking/kernel.ts`，验收测试在 `tests/db/booking-kernel.test.ts`。

## 不变量落在数据库

| 规则 | 实现 |
|---|---|
| 唯一台账 | 网页、电话、现场单都写 `bookings` 一张表，共用同一排他约束 |
| 防双约 | `bookings_no_overlap`：`EXCLUDE USING gist (cast_id WITH =, occupied WITH &&)`，只对占用状态生效。约束挂在「人」上（全连锁一本账），她在 A 店被约走的时段 B 店自动不可约 |
| 勤務店 | `bookings.shop_id` = 勤務店（价格、营收、待办都归它）；`home_shop_id` = 建单时所属店快照（店间分账用，异动后不改写）；`is_ouen` = 两者不同 |
| 占用区间 | `occupied = [开始 − 准备缓冲, 结束 + 返程/整理缓冲)`。缓冲取店铺默认值与派遣エリア往返缓冲中较大者；完成时收缩为「实际结束 + 整理缓冲」 |
| 同一人写入排队 | 建单/改期在重验时先取该人的事务级 advisory 锁（`fs_lock_cast`，排班也取同一把），同一人（含跨店）的占位写入串行执行，避免排他约束在并发冲突插入时互等死锁；后到者拿到干净的 `slot_taken` |
| 有出勤 ≠ 可约 | 服务时段必须完整落在**本店**已生效（`confirmed`）的班次内——她在别店有班不算（`FS012 no_shift_at_shop`）；女孩须在职、与店同法人（`FS011`）；请假/停工期间不可约（`FS019`）。同日跨店之间的移动缓冲由班次守卫保证（缓冲里没有班次） |
| 提交仮予約 | `booking_create_hold` 在一个事务里：重验 → 清该人该区间的过期占位 → 建单占枠 → 生成电话待办（`booking_call_tasks`） |
| 到期 | 以数据库时间判定。`booking_expire_due` 与 `booking_confirm` 争同一行锁，后到者按新行版本重新求值而落空，只会产生一个结果。过期单不可复活，回电只能按最新空档建新单 |
| 期限切れ分两种 | 有拨打记录 → `expired_no_contact`（連絡不通）；无拨打记录 → `expired_store_unhandled`（店员漏拨，不扣客人信用） |
| 状态机 | `booking_transitions` 白名单 + 触发器。派遣只能从 `confirmed` 进入 |
| 审计 | 每次状态变更由触发器写 `booking_events`（操作者、角色、来源、前后状态、时间）。没有先 `fs_set_actor` 的写入一律拒绝；审计表只追加 |
| 价格同源 | `bookings.price_quote_id` 外键指向本店（勤務店）不可变报价快照 `price_quotes`（0003 计价引擎）；触发器要求快照的开始时刻、时长（コース＋延長）、指名女孩、派遣エリア与预约一致，否则 `FS050 quote_mismatch` |
| 改期 | `booking_reschedule` 原地更新同一行并重验；冲突抛 `slot_taken`，事务回滚，原单不变。须客人同意。勤務店不变（换店＝取消原单＋在新店建单） |
| 完了即结算 | 进入 `completed` 时触发器写结算计提（营收记勤務店、バック按本人合同），见 [cross-shop-dispatch.md](cross-shop-dispatch.md) §3 |

## 占位时限（默认值，管理端可配置，上线前客户拍板）

`booking_shop_settings`（每店一行，新建店铺自动生成）：

- 占位 20 分钟，首拨 5 分钟，二拨 10 分钟
- 最小准备时间 30 分钟；硬截止 = min(提交 + 20 分, 开始 − 30 分, 店员值班结束)
- 硬截止距现在不足 10 分钟（留不出完整回拨窗口）的起始时间，不开放网页预约
- 前后缓冲各 15 分钟（派遣エリアの往返缓冲更大时取エリア值）
- 店员值班时段默认等于营业时间；时段外不收网页仮予約。网页接单总开关沿用 `shops.accepting_reservations`。电话/现场单不受这两项限制

## 调用方式

所有函数都要在 `withTransaction` 内、先调用 `setActor` 声明操作者与来源。价格由计价引擎在**同一事务**内先生成报价快照，把 quote id 传给内核；改期时同样先为新时段生成新报价。

```ts
await withTransaction(async (c) => {
  await setActor(c, { id: null, role: "guest", source: "web" });
  const quote = await createPriceQuote(c, shopId, quoteInput); // 计价引擎
  const r = await createHold(c, { ...booking, channel: "web", priceQuoteId: quote.id });
  // r.guestToken 只在新建时返回一次（库里只存 SHA-256）
});
```

错误码对照见 `BOOKING_ERRORS`（如 `FS001 slot_taken`、`FS022 hold_expired`、`FS904 illegal_transition`）。

## 一期未含 / 后续

- 到店型的房间资源锁（店舗型按需另锁房间）：业态与房间数确认后加第二个排他约束
- 定时清理任务（每分钟调用 `expireDue`）与店长漏拨提醒：接入管理端时实现
- 「工作中」推导、派出后相邻枠禁约（§6.6）在台账/时间表视图实现，基于本表状态；空档用 `cast_free_ranges`（全连锁一本账）
