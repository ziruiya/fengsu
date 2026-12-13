ALTER TABLE bookings
  ADD COLUMN venue_kind text CHECK (venue_kind IS NULL OR venue_kind IN ('hotel', 'home', 'other')),
  ADD COLUMN venue_name text CHECK (char_length(venue_name) <= 200),
  ADD COLUMN venue_address text CHECK (char_length(venue_address) <= 300);

-- Drop the old signatures so calls using the default arguments remain unambiguous.
DROP FUNCTION booking_create_confirmed(uuid, uuid, uuid, timestamptz, timestamptz, booking_channel, text, text, text, uuid, bytea, uuid);
DROP FUNCTION booking_create_hold(uuid, uuid, timestamptz, timestamptz, booking_channel, text, text, text, uuid, bytea, text, uuid);

CREATE OR REPLACE FUNCTION booking_create_hold(
  p_shop_id uuid, p_cast_id uuid, p_starts_at timestamptz, p_ends_at timestamptz,
  p_channel booking_channel, p_phone text, p_customer_name text, p_note text,
  p_price_quote_id uuid, p_guest_token_hash bytea,
  p_idempotency_key text DEFAULT NULL, p_dispatch_area_id uuid DEFAULT NULL,
  p_venue_kind text DEFAULT NULL, p_venue_name text DEFAULT NULL, p_venue_address text DEFAULT NULL)
RETURNS TABLE (booking_id uuid, booking_no bigint, hold_expires_at timestamptz, created boolean)
LANGUAGE plpgsql AS $$
DECLARE
  st booking_shop_settings%ROWTYPE;
  sh shops%ROWTYPE;
  v_now timestamptz := clock_timestamp();
  v_home uuid;
  v_deadline timestamptz;
  v_day0 timestamptz; v_staffed_from timestamptz; v_staffed_to timestamptz;
  v_travel int := 0;
  v_pre interval; v_post interval; v_occ tstzrange;
  v_id uuid; v_no bigint;
BEGIN
  IF fs_source() IS NULL THEN
    RAISE EXCEPTION 'call fs_set_actor first' USING ERRCODE = 'FS902';
  END IF;
  SELECT * INTO sh FROM shops WHERE id = p_shop_id;
  SELECT * INTO st FROM booking_shop_settings WHERE shop_id = p_shop_id;
  IF sh.id IS NULL OR st.shop_id IS NULL THEN
    RAISE EXCEPTION 'unknown shop' USING ERRCODE = 'FS013';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    RETURN QUERY SELECT b.id, b.booking_no, b.hold_expires_at, false
                   FROM bookings b WHERE b.shop_id = p_shop_id AND b.idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN; END IF;
  END IF;

  v_home := booking_check_bookable(p_shop_id, p_cast_id, p_starts_at, p_ends_at);

  IF p_starts_at < v_now + make_interval(mins => st.min_prep_minutes) THEN
    RAISE EXCEPTION 'start is too soon' USING ERRCODE = 'FS015';
  END IF;

  v_deadline := least(v_now + make_interval(mins => st.hold_minutes),
                      p_starts_at - make_interval(mins => st.min_prep_minutes));

  IF p_channel = 'web' THEN
    IF NOT sh.accepting_reservations THEN
      RAISE EXCEPTION 'web bookings are closed for this shop' USING ERRCODE = 'FS014';
    END IF;
    v_day0 := fs_business_day_start(v_now, sh.day_cutoff_hour);
    v_staffed_from := v_day0 + make_interval(mins => coalesce(st.staffed_from_minute, sh.open_minute));
    v_staffed_to   := v_day0 + make_interval(mins => coalesce(st.staffed_to_minute,   sh.close_minute));
    IF v_now < v_staffed_from OR v_now >= v_staffed_to THEN
      RAISE EXCEPTION 'no staff on duty to call back now' USING ERRCODE = 'FS017';
    END IF;
    v_deadline := least(v_deadline, v_staffed_to);
    IF v_deadline - v_now < make_interval(mins => st.min_callback_window_minutes) THEN
      RAISE EXCEPTION 'no full callback window before this start time' USING ERRCODE = 'FS016';
    END IF;
  END IF;

  IF p_dispatch_area_id IS NOT NULL THEN
    SELECT travel_buffer_minutes INTO v_travel FROM shop_dispatch_areas
     WHERE id = p_dispatch_area_id AND shop_id = p_shop_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'dispatch area does not belong to this shop' USING ERRCODE = 'FS018';
    END IF;
  END IF;
  v_pre  := make_interval(mins => greatest(st.pre_buffer_minutes,  v_travel));
  v_post := make_interval(mins => greatest(st.post_buffer_minutes, v_travel));
  v_occ  := tstzrange(p_starts_at - v_pre, p_ends_at + v_post, '[)');

  PERFORM booking_expire_due(p_cast_id, v_occ);

  BEGIN
    INSERT INTO bookings (shop_id, cast_id, home_shop_id, dispatch_area_id, channel, status,
                          starts_at, ends_at, pre_buffer, post_buffer, occupied, hold_expires_at,
                          customer_phone, customer_phone_last4, customer_name, customer_note,
                          guest_token_hash, idempotency_key, price_quote_id, venue_kind, venue_name, venue_address)
    VALUES (p_shop_id, p_cast_id, v_home, p_dispatch_area_id, p_channel, 'hold_awaiting_call',
            p_starts_at, p_ends_at, v_pre, v_post, v_occ, v_deadline,
            p_phone, right(p_phone, 4), p_customer_name, p_note,
            p_guest_token_hash, p_idempotency_key, p_price_quote_id, p_venue_kind, p_venue_name, p_venue_address)
    RETURNING id, bookings.booking_no INTO v_id, v_no;
  EXCEPTION
    WHEN exclusion_violation THEN
      RAISE EXCEPTION 'slot already taken' USING ERRCODE = 'FS001';
    WHEN unique_violation THEN
      IF p_idempotency_key IS NOT NULL THEN
        RETURN QUERY SELECT b.id, b.booking_no, b.hold_expires_at, false
                       FROM bookings b WHERE b.shop_id = p_shop_id AND b.idempotency_key = p_idempotency_key;
        RETURN;
      END IF;
      RAISE;
  END;

  INSERT INTO booking_call_tasks (booking_id, shop_id, first_call_due_at, second_call_due_at, deadline_at)
  VALUES (v_id, p_shop_id,
          least(v_now + make_interval(mins => st.first_call_minutes),  v_deadline),
          least(v_now + make_interval(mins => st.second_call_minutes), v_deadline),
          v_deadline);

  RETURN QUERY SELECT v_id, v_no, v_deadline, true;
END $$;

CREATE OR REPLACE FUNCTION booking_create_confirmed(
  p_staff_id uuid, p_shop_id uuid, p_cast_id uuid, p_starts_at timestamptz, p_ends_at timestamptz,
  p_channel booking_channel, p_phone text, p_customer_name text, p_note text,
  p_price_quote_id uuid, p_guest_token_hash bytea, p_dispatch_area_id uuid DEFAULT NULL,
  p_venue_kind text DEFAULT NULL, p_venue_name text DEFAULT NULL, p_venue_address text DEFAULT NULL)
RETURNS TABLE (booking_id uuid, booking_no bigint)
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  IF p_channel = 'web' THEN
    RAISE EXCEPTION 'web bookings must go through hold + call-back' USING ERRCODE = 'FS024';
  END IF;
  SELECT * INTO r FROM booking_create_hold(p_shop_id, p_cast_id, p_starts_at, p_ends_at, p_channel,
           p_phone, p_customer_name, p_note, p_price_quote_id, p_guest_token_hash, NULL, p_dispatch_area_id,
           p_venue_kind, p_venue_name, p_venue_address);
  PERFORM booking_claim(r.booking_id, p_staff_id);
  PERFORM booking_confirm(r.booking_id, p_staff_id, true);
  RETURN QUERY SELECT r.booking_id, r.booking_no;
END $$;
