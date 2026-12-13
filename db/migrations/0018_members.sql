-- 0018 会员、同法人积分与マイガール（§7.4、§10、§15.5）
CREATE TABLE members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corporation_id uuid NOT NULL REFERENCES corporations(id),
  phone text NOT NULL UNIQUE CHECK (phone ~ '^0[0-9]{9,10}$'),
  password_hash text NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, corporation_id)
);

CREATE TABLE member_sessions (
  token_hash bytea PRIMARY KEY,
  member_id uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX member_sessions_expiry_idx ON member_sessions (expires_at);

CREATE TABLE member_favorites (
  member_id uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  cast_id uuid NOT NULL REFERENCES casts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, cast_id)
);

ALTER TABLE bookings ADD COLUMN member_id uuid,
                     ADD COLUMN member_corporation_id uuid,
                     ADD FOREIGN KEY (member_id, member_corporation_id) REFERENCES members(id, corporation_id) MATCH FULL,
                     ADD FOREIGN KEY (shop_id, member_corporation_id) REFERENCES shops(id, corporation_id);
CREATE INDEX bookings_member_idx ON bookings (member_id, created_at DESC) WHERE member_id IS NOT NULL;

-- §12-6 暂定默认：100 円 = 1pt、365 天、1pt = 1 円、100pt 起且按 100pt 单位。
CREATE TABLE corporation_member_settings (
  corporation_id uuid PRIMARY KEY REFERENCES corporations(id),
  earn_yen_per_point int NOT NULL DEFAULT 100 CHECK (earn_yen_per_point > 0),
  expiry_days int NOT NULL DEFAULT 365 CHECK (expiry_days BETWEEN 1 AND 36500),
  redeem_yen_per_point int NOT NULL DEFAULT 1 CHECK (redeem_yen_per_point > 0),
  redeem_min_points int NOT NULL DEFAULT 100 CHECK (redeem_min_points > 0),
  redeem_unit_points int NOT NULL DEFAULT 100 CHECK (redeem_unit_points > 0),
  sms_verification_required boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE VIEW effective_member_settings AS
SELECT c.id AS corporation_id, coalesce(s.earn_yen_per_point, 100) AS earn_yen_per_point,
       coalesce(s.expiry_days, 365) AS expiry_days, coalesce(s.redeem_yen_per_point, 1) AS redeem_yen_per_point,
       coalesce(s.redeem_min_points, 100) AS redeem_min_points, coalesce(s.redeem_unit_points, 100) AS redeem_unit_points,
       coalesce(s.sms_verification_required, false) AS sms_verification_required
  FROM corporations c LEFT JOIN corporation_member_settings s ON s.corporation_id = c.id;

CREATE TABLE points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES members(id),
  booking_id uuid REFERENCES bookings(id),
  lot_id uuid REFERENCES points(id),
  payment_id bigint REFERENCES booking_payments(id),
  kind text NOT NULL CHECK (kind IN ('earn', 'redeem', 'earn_reversal', 'redeem_return', 'expire')),
  delta int NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind = 'earn' AND lot_id IS NULL AND expires_at IS NOT NULL)
      OR (kind <> 'earn' AND lot_id IS NOT NULL AND expires_at IS NULL)),
  CHECK ((kind IN ('earn', 'redeem_return') AND delta > 0)
      OR (kind IN ('redeem', 'expire') AND delta < 0)
      OR (kind = 'earn_reversal' AND delta <= 0)),
  CHECK ((kind = 'expire') = (booking_id IS NULL)),
  CHECK ((kind = 'earn_reversal') = (payment_id IS NOT NULL))
);
CREATE UNIQUE INDEX points_earn_once_idx ON points (booking_id) WHERE kind = 'earn';
CREATE UNIQUE INDEX points_booking_lot_once_idx ON points (booking_id, lot_id, kind) WHERE booking_id IS NOT NULL AND lot_id IS NOT NULL;
CREATE INDEX points_member_idx ON points (member_id, created_at DESC);
CREATE INDEX points_lot_idx ON points (lot_id) WHERE lot_id IS NOT NULL;

CREATE FUNCTION points_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'points is append-only';
END $$;
CREATE TRIGGER points_immutable BEFORE UPDATE OR DELETE ON points
  FOR EACH ROW EXECUTE FUNCTION points_append_only();

-- 每次写流水先锁会员行；按最早到期的批次扣，退抵扣回到原批次。
CREATE FUNCTION member_point_lots(p_member uuid)
RETURNS TABLE (id uuid, expires_at timestamptz, remaining bigint) LANGUAGE sql STABLE AS $$
  SELECT e.id, e.expires_at, e.delta + coalesce(sum(p.delta), 0)
    FROM points e LEFT JOIN points p ON p.lot_id = e.id
   WHERE e.member_id = p_member AND e.kind = 'earn'
   GROUP BY e.id
$$;

CREATE FUNCTION member_points_expire(p_member uuid, p_at timestamptz) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM members WHERE id = p_member FOR NO KEY UPDATE;
  INSERT INTO points (member_id, lot_id, kind, delta)
    SELECT p_member, id, 'expire', -remaining FROM member_point_lots(p_member)
     WHERE expires_at <= p_at AND remaining > 0;
END $$;

CREATE FUNCTION member_points_balance(p_member uuid, p_at timestamptz) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT greatest(0, coalesce(sum(CASE WHEN expires_at > p_at THEN remaining ELSE least(remaining, 0) END), 0))::bigint
    FROM member_point_lots(p_member)
$$;

CREATE FUNCTION member_points_redeem(p_member uuid, p_booking uuid, p_points int) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  v_at timestamptz;
  v_left int := p_points;
  v_take int;
  lot record;
BEGIN
  PERFORM 1 FROM members WHERE id = p_member FOR NO KEY UPDATE;
  v_at := clock_timestamp();
  IF p_points <= 0 OR member_points_balance(p_member, v_at) < p_points
     OR NOT EXISTS (SELECT 1 FROM bookings WHERE id = p_booking AND member_id = p_member) THEN
    RETURN false;
  END IF;
  PERFORM member_points_expire(p_member, v_at);
  FOR lot IN SELECT * FROM member_point_lots(p_member)
              WHERE expires_at > v_at AND remaining > 0 ORDER BY expires_at, id
  LOOP
    v_take := least(v_left, lot.remaining);
    INSERT INTO points (member_id, booking_id, lot_id, kind, delta)
      VALUES (p_member, p_booking, lot.id, 'redeem', -v_take);
    v_left := v_left - v_take;
    EXIT WHEN v_left = 0;
  END LOOP;
  RETURN true;
END $$;

CREATE FUNCTION member_points_on_booking() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_at timestamptz;
BEGIN
  PERFORM 1 FROM members WHERE id = NEW.member_id FOR NO KEY UPDATE;
  v_at := clock_timestamp();
  PERFORM member_points_expire(NEW.member_id, v_at);
  IF NEW.status = 'completed' THEN
    INSERT INTO points (member_id, booking_id, kind, delta, expires_at)
      SELECT NEW.member_id, NEW.id, 'earn', q.total_yen / s.earn_yen_per_point, v_at + make_interval(days => s.expiry_days)
        FROM price_quotes q JOIN effective_member_settings s ON s.corporation_id = NEW.member_corporation_id
       WHERE q.id = NEW.price_quote_id AND q.total_yen >= s.earn_yen_per_point
         AND NOT EXISTS (SELECT 1 FROM booking_payments WHERE booking_id = NEW.id AND kind = 'refund')
      ON CONFLICT DO NOTHING;
  ELSE
    INSERT INTO points (member_id, booking_id, lot_id, kind, delta)
      SELECT member_id, booking_id, lot_id, 'redeem_return', -delta
        FROM points WHERE booking_id = NEW.id AND kind = 'redeem'
      ON CONFLICT DO NOTHING;
    PERFORM member_points_expire(NEW.member_id, v_at);
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER bookings_member_points AFTER UPDATE OF status ON bookings
  FOR EACH ROW WHEN (NEW.member_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status
                     AND (NEW.status = 'completed' OR NOT booking_status_occupies(NEW.status)))
  EXECUTE FUNCTION member_points_on_booking();

CREATE FUNCTION member_points_on_refund() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  award points%ROWTYPE;
BEGIN
  SELECT * INTO award FROM points WHERE booking_id = NEW.booking_id AND kind = 'earn';
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM 1 FROM members WHERE id = award.member_id FOR NO KEY UPDATE;
  PERFORM member_points_expire(award.member_id, clock_timestamp());
  -- 已过期的部分已冲销。已消费的部分保留负账，由后续付与抵平。
  INSERT INTO points (member_id, booking_id, lot_id, payment_id, kind, delta)
    SELECT award.member_id, NEW.booking_id, award.id, NEW.id, 'earn_reversal',
           -greatest(0, award.delta + coalesce(sum(delta), 0))
      FROM points WHERE lot_id = award.id AND kind = 'expire'
    ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE TRIGGER booking_payments_member_points AFTER INSERT ON booking_payments
  FOR EACH ROW WHEN (NEW.kind = 'refund') EXECUTE FUNCTION member_points_on_refund();
