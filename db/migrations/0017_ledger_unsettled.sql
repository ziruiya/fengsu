-- 0017_ledger_unsettled.sql — 台账「精算待ち」栏的增量登记（口径不变，只改取数方式）
--
-- 台账的「精算待ち」= 对応完了、且收款状态（booking_payment_summary.state）不是 paid 的单，不限日期
-- （没收清的单不能因为过了营业日就消失）。原写法每次都要对本店全部历史完成单算一遍收款状态，
-- 一年后每店约 1.5 万单，台账一次 50〜100ms。
--
-- 这里维护一张小表 booking_unsettled，只放「现在属于精算待ち」的单。由触发器在影响判定的唯一几处重算：
--   * bookings 的 status 或 price_quote_id 变化（完成、改期换报价）
--   * booking_payments 插入（流水只追加，不可改删）
-- 报价快照不可变（price_quotes_immutable），所以总额只会随 price_quote_id 变。触发器只写本表，不改 bookings。
-- 台账按三路索引取候选单（在途状态、本表、营业日内更新的完成/终止单），见 src/server/admin/ledger.ts。

CREATE TABLE booking_unsettled (
  booking_id  uuid PRIMARY KEY REFERENCES bookings(id),
  shop_id     uuid NOT NULL REFERENCES shops(id)
);
CREATE INDEX booking_unsettled_shop_idx ON booking_unsettled (shop_id);

CREATE FUNCTION fs_refresh_unsettled(p_booking_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_shop uuid;
BEGIN
  SELECT b.shop_id INTO v_shop
    FROM bookings b JOIN booking_payment_summary ps ON ps.booking_id = b.id
   WHERE b.id = p_booking_id AND b.status = 'completed' AND ps.state <> 'paid';
  IF v_shop IS NULL THEN
    DELETE FROM booking_unsettled WHERE booking_id = p_booking_id;
  ELSE
    INSERT INTO booking_unsettled (booking_id, shop_id) VALUES (p_booking_id, v_shop) ON CONFLICT (booking_id) DO NOTHING;
  END IF;
END $$;

CREATE FUNCTION bookings_refresh_unsettled() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM fs_refresh_unsettled(NEW.id); RETURN NULL; END $$;
CREATE TRIGGER bookings_refresh_unsettled AFTER UPDATE OF status, price_quote_id ON bookings
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.price_quote_id IS DISTINCT FROM NEW.price_quote_id)
  EXECUTE FUNCTION bookings_refresh_unsettled();

CREATE FUNCTION booking_payments_refresh_unsettled() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM fs_refresh_unsettled(NEW.booking_id); RETURN NULL; END $$;
CREATE TRIGGER booking_payments_refresh_unsettled AFTER INSERT ON booking_payments
  FOR EACH ROW EXECUTE FUNCTION booking_payments_refresh_unsettled();

-- 回填
INSERT INTO booking_unsettled (booking_id, shop_id)
  SELECT b.id, b.shop_id FROM bookings b JOIN booking_payment_summary ps ON ps.booking_id = b.id
   WHERE b.status = 'completed' AND ps.state <> 'paid';

-- 台账其余两路的索引：在途（含予約確定）状态、按更新时刻取营业日内结束的单
CREATE INDEX bookings_shop_live_idx ON bookings (shop_id)
  WHERE status IN ('hold_awaiting_call', 'calling', 'confirmed', 'dispatched', 'in_service');
CREATE INDEX bookings_shop_updated_idx ON bookings (shop_id, updated_at);
