-- 0004_booking_price_quote.sql — 预约 ↔ 价格快照（0003 计价引擎）挂钩
-- 展示价与计价同源同版本：每张预约必须指向本店的一份不可变报价快照，且快照的
-- 开始时刻、时长（コース＋延長）、指名女孩、派遣エリア必须与预约本身一致。
-- 改期时须换一份与新时段一致的新快照（booking_reschedule 已要求传入新 quote id）。

ALTER TABLE price_quotes ADD CONSTRAINT price_quotes_id_shop_key UNIQUE (id, shop_id);
ALTER TABLE bookings
  ADD CONSTRAINT bookings_price_quote_fk
  FOREIGN KEY (price_quote_id, shop_id) REFERENCES price_quotes(id, shop_id);

CREATE FUNCTION bookings_quote_matches() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE q price_quotes%ROWTYPE;
BEGIN
  SELECT * INTO q FROM price_quotes WHERE id = NEW.price_quote_id AND shop_id = NEW.shop_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'price quote not found for this shop' USING ERRCODE = 'FS050';
  END IF;
  IF q.start_at <> NEW.starts_at
     OR NEW.ends_at - NEW.starts_at <> make_interval(mins => q.course_minutes + q.extension_minutes)
     OR (q.shop_cast_id IS NOT NULL AND q.shop_cast_id <> NEW.shop_cast_id)
     OR q.dispatch_area_id IS DISTINCT FROM NEW.dispatch_area_id THEN
    RAISE EXCEPTION 'price quote does not match the booking (time/length/cast/area)' USING ERRCODE = 'FS050';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER bookings_quote_matches
  BEFORE INSERT OR UPDATE OF price_quote_id, starts_at, ends_at, shop_cast_id, dispatch_area_id ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_quote_matches();
