-- 按勤務店营业月份归集，只关联分录，不改写既有台账。
-- 回填和安装触发器在迁移事务中一起完成，期间不能并发追加遗漏分录。
LOCK TABLE booking_payments, booking_settlements IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE back_reviews (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cast_id      uuid NOT NULL REFERENCES casts(id),
  period_start date NOT NULL CHECK (extract(day FROM period_start) = 1),
  revision     integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  reviewed_by  uuid REFERENCES users(id),
  reviewed_at  timestamptz,
  locked_by    uuid REFERENCES users(id),
  locked_at    timestamptz,
  CHECK ((reviewed_by IS NULL) = (reviewed_at IS NULL)),
  CHECK ((locked_by IS NULL) = (locked_at IS NULL)),
  CHECK (locked_at IS NULL OR (reviewed_at IS NOT NULL AND locked_at >= reviewed_at))
);
CREATE UNIQUE INDEX back_reviews_open_idx ON back_reviews (cast_id, period_start) WHERE locked_at IS NULL;
CREATE INDEX back_reviews_period_idx ON back_reviews (cast_id, period_start, id);

CREATE TABLE back_review_entries (
  settlement_id bigint PRIMARY KEY REFERENCES booking_settlements(id),
  review_id     bigint NOT NULL REFERENCES back_reviews(id)
);
CREATE INDEX back_review_entries_review_idx ON back_review_entries (review_id, settlement_id);

INSERT INTO back_reviews (cast_id, period_start, revision)
SELECT cast_id, business_date - (extract(day FROM business_date)::int - 1), count(*)::int
  FROM booking_settlements GROUP BY 1, 2;
INSERT INTO back_review_entries (settlement_id, review_id)
SELECT st.id, r.id FROM booking_settlements st
  JOIN back_reviews r ON r.cast_id = st.cast_id
   AND r.period_start = st.business_date - (extract(day FROM st.business_date)::int - 1);

CREATE TRIGGER back_review_entries_append_only BEFORE UPDATE OR DELETE ON back_review_entries
  FOR EACH ROW EXECUTE FUNCTION cast_contracts_append_only();

CREATE FUNCTION back_review_assign_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_review_id bigint;
BEGIN
  -- 和复核/锁定争用同一行。新增分录使未锁定的复核失效；锁定后开同月新单。
  INSERT INTO back_reviews (cast_id, period_start)
  VALUES (NEW.cast_id, NEW.business_date - (extract(day FROM NEW.business_date)::int - 1))
  ON CONFLICT (cast_id, period_start) WHERE locked_at IS NULL DO UPDATE
    SET revision = back_reviews.revision + 1, reviewed_by = NULL, reviewed_at = NULL
  RETURNING id INTO v_review_id;
  INSERT INTO back_review_entries (settlement_id, review_id) VALUES (NEW.id, v_review_id);
  RETURN NULL;
END $$;
CREATE TRIGGER booking_settlements_back_review AFTER INSERT ON booking_settlements
  FOR EACH ROW EXECUTE FUNCTION back_review_assign_entry();

CREATE FUNCTION back_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.locked_at IS NOT NULL
     OR (NEW.locked_at IS NOT NULL AND (OLD.reviewed_at IS NULL
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by)) THEN
    RAISE EXCEPTION 'back review must be reviewed before locking; locked reviews are immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER back_reviews_guard BEFORE UPDATE OR DELETE ON back_reviews
  FOR EACH ROW EXECUTE FUNCTION back_review_guard();

-- 未锁定的复核单应按最新实收/退款流水重新确认。
CREATE FUNCTION back_review_payment_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE back_reviews r
     SET revision = r.revision + 1, reviewed_by = NULL, reviewed_at = NULL
   WHERE r.locked_at IS NULL
     AND r.id IN (
       SELECT e.review_id FROM booking_settlements st
       JOIN back_review_entries e ON e.settlement_id = st.id
       WHERE st.booking_id = NEW.booking_id
     );
  RETURN NULL;
END $$;
CREATE TRIGGER booking_payments_back_review AFTER INSERT ON booking_payments
  FOR EACH ROW EXECUTE FUNCTION back_review_payment_changed();
