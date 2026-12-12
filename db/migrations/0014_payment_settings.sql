-- 0014_payment_settings.sql — 收款方式汇总与卡手续费口径（计划书 §7.2 支付手续费、§12-7 收款方式待客户定）
--
-- 一期口径（客户未拍板前的默认值）：
--   * 收款方式沿用 booking_payments.method（cash / card / other）。
--   * 卡手续费由店铺承担：不加到客人价格上，只在日报里按「卡收款净额 × 费率」估算手续费成本与净入账。
--     费率按店设置（万分比，默认 0 = 未设定）。改费率只影响之后打开的日报估算，不改任何收款流水。
--   * 若客户定为「客人承担手续费」，需在计价引擎加「支付手续费」行并在料金表明示——届时另做，不在本迁移。

CREATE TABLE shop_payment_settings (
  shop_id      uuid PRIMARY KEY REFERENCES shops(id),
  card_fee_bp  int  NOT NULL DEFAULT 0 CHECK (card_fee_bp BETWEEN 0 AND 2000),  -- 0〜20%
  updated_by   uuid REFERENCES users(id),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
