-- §12 暂定：含今天的 60 个营业日；旧预约只有改动开始时间时才重验。
ALTER TABLE booking_shop_settings ADD COLUMN advance_booking_days int NOT NULL DEFAULT 60
  CHECK (advance_booking_days BETWEEN 1 AND 365);

CREATE FUNCTION bookings_check_advance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cutoff int;
  days int;
  today date;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.starts_at = OLD.starts_at THEN RETURN NEW; END IF;
  SELECT s.day_cutoff_hour, st.advance_booking_days INTO cutoff, days
    FROM shops s JOIN booking_shop_settings st ON st.shop_id = s.id
   WHERE s.id = NEW.shop_id FOR SHARE OF st;
  today := ((clock_timestamp() AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => cutoff))::date;
  IF ((NEW.starts_at AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => cutoff))::date >= today + days THEN
    RAISE EXCEPTION 'start is outside the booking horizon' USING ERRCODE = 'FS051';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bookings_check_advance BEFORE INSERT OR UPDATE OF starts_at ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_check_advance();

CREATE TABLE price_book_party_rates (
  price_book_id uuid NOT NULL REFERENCES price_books(id) ON DELETE CASCADE,
  party_size int NOT NULL CHECK (party_size BETWEEN 2 AND 20),
  multiplier_bp int NOT NULL CHECK (multiplier_bp BETWEEN 10000 AND 100000),
  PRIMARY KEY (price_book_id, party_size)
);
CREATE TRIGGER price_book_party_rates_guard BEFORE INSERT OR UPDATE OR DELETE ON price_book_party_rates
  FOR EACH ROW EXECUTE FUNCTION price_book_item_guard();

ALTER TABLE price_quotes
  ADD COLUMN party_size int NOT NULL DEFAULT 1 CHECK (party_size BETWEEN 1 AND 20),
  ADD COLUMN party_multiplier_bp int NOT NULL DEFAULT 10000 CHECK (party_multiplier_bp BETWEEN 10000 AND 100000);

CREATE TABLE coupon_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corporation_id uuid NOT NULL REFERENCES corporations(id),
  shop_id uuid,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 100),
  kind text NOT NULL CHECK (kind IN ('fixed', 'newcomer', 'web', 'immediate', 'review')),
  discount_yen int NOT NULL CHECK (discount_yen > 0),
  stackable boolean NOT NULL,
  exclusions text[] NOT NULL DEFAULT '{}',
  declaration_required boolean NOT NULL,
  public_claim boolean NOT NULL,
  starts_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > starts_at),
  total_limit int NOT NULL CHECK (total_limit > 0),
  person_limit int NOT NULL CHECK (person_limit BETWEEN 1 AND total_limit),
  created_by uuid REFERENCES users(id),
  FOREIGN KEY (shop_id, corporation_id) REFERENCES shops(id, corporation_id),
  CHECK (kind <> 'review' OR NOT public_claim)
);
CREATE INDEX coupon_campaigns_scope ON coupon_campaigns (corporation_id, shop_id, expires_at);

CREATE TABLE coupon_campaign_shops (
  campaign_id uuid NOT NULL REFERENCES coupon_campaigns(id),
  shop_id uuid NOT NULL REFERENCES shops(id),
  PRIMARY KEY (campaign_id, shop_id)
);

CREATE FUNCTION fs_coupon_in_scope(c coupon_campaigns, s shops) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT ($1).corporation_id = ($2).corporation_id AND (($1).shop_id IS NULL OR ($1).shop_id = ($2).id OR EXISTS (
    SELECT 1 FROM coupon_campaign_shops a WHERE a.campaign_id = ($1).id AND a.shop_id = ($2).id
  ))
$$;

CREATE TABLE coupon_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES coupon_campaigns(id),
  code text NOT NULL UNIQUE,
  member_id uuid REFERENCES members(id),
  guest_booking_id uuid REFERENCES bookings(id),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  issued_by uuid REFERENCES users(id),
  CHECK (num_nonnulls(member_id, guest_booking_id) = 1)
);
CREATE INDEX coupon_codes_campaign ON coupon_codes (campaign_id);
CREATE INDEX coupon_codes_member ON coupon_codes (member_id) WHERE member_id IS NOT NULL;
CREATE INDEX coupon_codes_guest ON coupon_codes (guest_booking_id) WHERE guest_booking_id IS NOT NULL;

CREATE TABLE coupon_redemptions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code_id uuid NOT NULL REFERENCES coupon_codes(id),
  booking_id uuid NOT NULL REFERENCES bookings(id),
  price_quote_id uuid NOT NULL REFERENCES price_quotes(id),
  redeemed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_at timestamptz,
  release_reason text,
  CHECK ((released_at IS NULL) = (release_reason IS NULL))
);
CREATE UNIQUE INDEX coupon_redemptions_one_active ON coupon_redemptions (code_id) WHERE released_at IS NULL;
CREATE INDEX coupon_redemptions_booking ON coupon_redemptions (booking_id) WHERE released_at IS NULL;

CREATE FUNCTION bookings_apply_coupons() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  coupon_id uuid;
  ids uuid[];
BEGIN
  IF NEW.status IN ('cancelled_by_customer', 'cancelled_by_store', 'expired_no_contact',
                    'expired_store_unhandled', 'invalid_number', 'rejected') THEN
    IF TG_OP = 'UPDATE' AND OLD.status <> NEW.status THEN
      UPDATE coupon_redemptions SET released_at = clock_timestamp(), release_reason = NEW.status::text
        WHERE booking_id = NEW.id AND released_at IS NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.price_quote_id = NEW.price_quote_id THEN RETURN NEW; END IF;
  SELECT ARRAY(SELECT (line->>'refId')::uuid FROM jsonb_array_elements(q.lines) AS line
                WHERE line->>'kind' = 'coupon_discount' ORDER BY 1)
    INTO ids FROM price_quotes q WHERE q.id = NEW.price_quote_id;
  UPDATE coupon_redemptions SET released_at = clock_timestamp(), release_reason = 'requote'
    WHERE booking_id = NEW.id AND released_at IS NULL AND NOT (code_id = ANY(ids));
  FOREACH coupon_id IN ARRAY ids LOOP
    PERFORM id FROM coupon_codes WHERE id = coupon_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM coupon_redemptions WHERE code_id = coupon_id AND booking_id = NEW.id AND released_at IS NULL)
      THEN CONTINUE; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM coupon_codes cc JOIN coupon_campaigns c ON c.id = cc.campaign_id
        JOIN shops s ON s.id = NEW.shop_id
       WHERE cc.id = coupon_id AND fs_coupon_in_scope(c, s)
         AND c.starts_at <= clock_timestamp() AND c.expires_at > clock_timestamp()
    ) THEN RAISE EXCEPTION 'coupon expired or outside shop scope' USING ERRCODE = 'FS052'; END IF;
    BEGIN
      INSERT INTO coupon_redemptions (code_id, booking_id, price_quote_id) VALUES (coupon_id, NEW.id, NEW.price_quote_id);
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'coupon already redeemed' USING ERRCODE = 'FS052';
    END;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER bookings_apply_coupons AFTER INSERT OR UPDATE OF price_quote_id, status ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_apply_coupons();

-- 即ヒメ：正在当班、无派遣/接客中订单，且选中的时段在最快可回拨/准备并对齐格点后的第一格。
-- 现有系统以确认班次代表当班，并未记录单独的签到事件。
CREATE FUNCTION fs_coupon_immediate(p_shop uuid, p_cast uuid, p_start timestamptz, p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM shops s JOIN booking_shop_settings st ON st.shop_id = s.id
      JOIN shifts sh ON sh.shop_id = s.id AND sh.cast_id = p_cast AND sh.status = 'confirmed'
    WHERE s.id = p_shop AND sh.period @> p_at AND sh.period @> p_start
      AND p_start >= p_at + make_interval(mins => st.min_prep_minutes + st.min_callback_window_minutes)
      AND mod(extract(epoch FROM p_start - fs_business_day_start(p_start, s.day_cutoff_hour))
              - s.open_minute * 60, s.slot_minutes * 60) = 0
      AND p_start < p_at + make_interval(mins => st.min_prep_minutes + st.min_callback_window_minutes + s.slot_minutes)
      AND NOT fs_cast_paused(p_cast)
      AND NOT fs_cast_absent(p_cast, tstzrange(p_at, p_start + interval '1 second', '[)'))
      AND NOT EXISTS (
        SELECT 1 FROM bookings b WHERE b.cast_id = p_cast AND
          (b.status IN ('dispatched', 'in_service') OR
           (booking_status_occupies(b.status) AND b.occupied && tstzrange(p_at, p_start, '[)')))
      )
  )
$$;
