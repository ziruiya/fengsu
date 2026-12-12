# 收款方式汇总・卡手续费・按女孩バック明细

「完成与实收记录 + 基础日报」里，精算流水、自动计提、基础日报由管理端完成（见 `docs/admin-console.md` §6–7）。
本文件是在那之上补的三块：日报里的收款方式汇总、卡手续费口径、本部/经理用的按女孩バック明细。

## 1. 收款方式汇总（日报）

- 位置：`/admin/shops/[id]/reports/daily` 的「支払方法別」表。代码 `src/server/settlement/payments.ts` 的 `getPaymentSummary`，组件 `src/components/admin/PaymentSummaryTable.tsx`。
- 口径与日报一致：本店（勤務店）在该营业日（30 小时制，按店 `day_cutoff_hour` 切日）内**开始**的预约，其 `booking_payments` 按 `method`（現金 / カード / その他）分列入金、返金、差引。应援女孩的单记在勤務店。
- 合计差引 = 日报卡片「入金（返金差引）」。

## 2. 卡手续费（一期：店铺承担，只在日报估算）

- 表 `shop_payment_settings`（迁移 `0014_payment_settings.sql`），按店一行，`card_fee_bp` 为万分比（0〜2000，即 0〜20%），默认 0 = 未设定。
- 设置入口：料金管理画面 `/admin/shops/[id]/prices` 底部「カード手数料」。本店店长或本部可改，每次改写 `audit_logs(action='payment_settings.card_fee')`，记录改前改后。
- 估算：卡净额（入金 − 返金）× 费率，向下取整到円；净额为负按 0。日报显示「手数料（見込み）」与「手数料控除後」。
- **不加到客人价格上**，不改任何收款流水。若客户（计划书 §12-7）定为「客人承担手续费」，需在计价引擎加「支付手续费」行并在料金表明示，届时另做。

## 3. 按女孩バック明细（本部/经理）

- 画面 `/admin/hq/backs`（入口：管理首页、日报バック区块的链接，只对本部/经理显示）。代码 `src/server/settlement/backs.ts`。
- 数据源是 `booking_settlements`（对応完了时数据库自动计提，冲正以反向分录抵消）。按营业日期间（最长 1 年）× 女孩汇总：件数、其中应援、营收（记勤務店）、バック、合同未登録件数。点「明細」看该女孩的逐笔分录（复用 `getCastBackStatement`，标勤務店、计提/冲正、按行种的バック构成）。
- 可见范围：本部（hq）、经理（finance）。店长、店员看不到（含受入店），与女孩端「自己的明细」同一口径。
- **合同补登后重算**：女孩当时没有生效合同时计提的 `back_yen` 为空（未计算）。登记合同后，在画面按「契約未登録分を再計算」：对期间内仍有效、未计算、且现在已有覆盖该单开始时刻的合同的计提，先 `settlement_reverse` 再 `settlement_accrue`，分录只追加，历史保留。写 `audit_logs(action='settlement.back_recompute')`。幂等，仍无合同的单保持原样。
- **CSV 导出**：只给经理，POST + 同源校验（`/admin/hq/backs/export`），每次写 `audit_logs(action='report.backs.export')`；以 `= + - @` 开头的文本加 `'` 防 CSV 注入；UTF-8 BOM 方便 Excel 打开。

## 4. 测试

- `tests/unit/settlement-payments.test.ts`：手续费取整、百分比解析、期间校验。
- `tests/db/settlement-reports.test.ts`：按方式汇总与卡费估算、设置权限与按店隔离、所属店看不到受入店收款；バック明细权限、汇总与计提一致、CSV 权限与留痕；合同补登后重算（冲正→重计提、幂等、店长无权）。
