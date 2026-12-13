CREATE TABLE review_dimensions (
  code text PRIMARY KEY CHECK (code ~ '^[a-z_]{1,30}$'),
  name text NOT NULL,
  name_zh text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0
);
INSERT INTO review_dimensions (code, name, name_zh, sort) VALUES
  ('service', '接客', '服务', 1), ('cleanliness', '清潔感', '清洁度', 2);

CREATE TABLE booking_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id),
  cast_id uuid NOT NULL REFERENCES casts(id),
  shop_id uuid NOT NULL REFERENCES shops(id),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX booking_reviews_cast_idx ON booking_reviews (cast_id, created_at DESC, id DESC);
CREATE INDEX booking_reviews_shop_idx ON booking_reviews (shop_id, created_at DESC, id DESC);

CREATE TABLE booking_review_scores (
  review_id uuid NOT NULL REFERENCES booking_reviews(id),
  dimension_code text NOT NULL REFERENCES review_dimensions(code),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  PRIMARY KEY (review_id, dimension_code)
);

CREATE TABLE booking_review_decisions (
  review_id uuid NOT NULL REFERENCES booking_reviews(id),
  stage text NOT NULL CHECK (stage IN ('shop', 'hq')),
  approved boolean NOT NULL,
  reason text CHECK (approved OR coalesce(length(btrim(reason)) BETWEEN 1 AND 500, false)),
  actor_user_id uuid NOT NULL REFERENCES users(id),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (review_id, stage)
);
CREATE VIEW public_booking_reviews AS
  SELECT r.id, r.cast_id, r.shop_id, r.rating, r.body, r.created_at
    FROM booking_reviews r
    JOIN booking_review_decisions s ON s.review_id = r.id AND s.stage = 'shop' AND s.approved
    JOIN booking_review_decisions h ON h.review_id = r.id AND h.stage = 'hq' AND h.approved;

CREATE TABLE booking_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id),
  cast_id uuid NOT NULL REFERENCES casts(id),
  starts_at timestamptz NOT NULL,
  service_period tstzrange NOT NULL,
  occupied tstzrange NOT NULL,
  phone text NOT NULL CHECK (phone ~ '^[0-9+]{6,20}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (shop_id, cast_id, starts_at, phone)
);
CREATE INDEX booking_waitlist_cast_idx ON booking_waitlist (cast_id, starts_at);

CREATE TABLE booking_waitlist_notifications (
  waitlist_id uuid PRIMARY KEY REFERENCES booking_waitlist(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  contacted_at timestamptz,
  contacted_by uuid REFERENCES users(id)
);

-- true: この枠に勤務があり、受付可能な時刻で、欠勤で塞がっていない。
CREATE FUNCTION fs_waitlist_eligible(p_shop uuid, p_cast uuid, p_service tstzrange) RETURNS boolean
LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (
    SELECT 1 FROM shifts sh
    JOIN casts c ON c.id = sh.cast_id
    JOIN shops s ON s.id = sh.shop_id
    JOIN booking_shop_settings st ON st.shop_id = s.id
    WHERE sh.cast_id = p_cast AND sh.shop_id = p_shop AND sh.status = 'confirmed'
      AND sh.period @> p_service AND c.status = 'active' AND c.profile_public
      AND s.is_public AND s.accepting_reservations
      AND lower(p_service) > clock_timestamp() + make_interval(mins => st.min_prep_minutes)
      AND NOT EXISTS (
        SELECT 1 FROM cast_absences a WHERE a.cast_id = p_cast AND a.lifted_at IS NULL AND a.period && p_service
      )
  )
$$;

CREATE FUNCTION fs_waitlist_blocked(p_cast uuid, p_occupied tstzrange) RETURNS boolean
LANGUAGE sql VOLATILE AS $$
  SELECT EXISTS (
    SELECT 1 FROM bookings b WHERE b.cast_id = p_cast
      AND booking_status_occupies(b.status) AND b.occupied && p_occupied
      AND (b.status NOT IN ('hold_awaiting_call', 'calling') OR b.hold_expires_at > clock_timestamp())
  )
$$;

-- 登録と解放の競合を直列化する。予約本体のロック順には介入しない。
CREATE FUNCTION fs_lock_waitlist(p_cast uuid) RETURNS void LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('fengsu.waitlist:' || p_cast::text, 0))
$$;

CREATE FUNCTION fs_waitlist_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fs_lock_waitlist(OLD.cast_id);
  INSERT INTO booking_waitlist_notifications (waitlist_id)
    SELECT w.id FROM booking_waitlist w
    WHERE w.cast_id = OLD.cast_id AND w.starts_at > clock_timestamp() AND w.occupied && OLD.occupied
      AND fs_waitlist_eligible(w.shop_id, w.cast_id, w.service_period)
      AND NOT fs_waitlist_blocked(w.cast_id, w.occupied)
    ON CONFLICT (waitlist_id) DO NOTHING;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER bookings_waitlist_release
AFTER UPDATE ON bookings DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW WHEN (
  booking_status_occupies(OLD.status)
  AND (NOT booking_status_occupies(NEW.status) OR OLD.occupied <> NEW.occupied OR OLD.cast_id <> NEW.cast_id)
)
EXECUTE FUNCTION fs_waitlist_release();
