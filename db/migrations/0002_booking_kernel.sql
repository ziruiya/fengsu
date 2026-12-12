-- =====================================================================
-- 预约内核（施工计划书 §0.2/0.4/0.5、§6、§7.1）
--   * 占用区间 = [开始 − 准备缓冲, 结束 + 返程/整理缓冲)，按人（跨店同一人）排他
--   * 仮予約：同一事务内 重验空档 → 处理过期占位 → 建单 → 占枠 → 生成电话待办
--   * 到期以数据库时间判定；确认与到期竞速由行锁串行化，先提交者生效
--   * 状态迁移由触发器按白名单约束，每次迁移写审计（操作者、来源、前后状态、时间）
-- 依赖 0001：shops, shop_dispatch_areas, cast_persons, shop_casts, shifts, users
-- 计价：bookings.price_quote_id 指向计价引擎的不可变报价快照（外键与一致性校验见 0004）
-- =====================================================================
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------- 店铺级预约参数（一期默认值，上线前客户拍板；§12-2） ----------
CREATE TABLE booking_shop_settings (
  shop_id                      uuid PRIMARY KEY REFERENCES shops(id),
  hold_minutes                 int  NOT NULL DEFAULT 20 CHECK (hold_minutes > 0),
  first_call_minutes           int  NOT NULL DEFAULT 5  CHECK (first_call_minutes > 0),
  second_call_minutes          int  NOT NULL DEFAULT 10 CHECK (second_call_minutes >= first_call_minutes),
  min_prep_minutes             int  NOT NULL DEFAULT 30 CHECK (min_prep_minutes >= 0),
  -- 硬截止距现在不足此分钟数（留不出完整回拨窗口）则不开放网页预约
  min_callback_window_minutes  int  NOT NULL DEFAULT 10 CHECK (min_callback_window_minutes > 0),
  pre_buffer_minutes           int  NOT NULL DEFAULT 15 CHECK (pre_buffer_minutes >= 0),
  post_buffer_minutes          int  NOT NULL DEFAULT 15 CHECK (post_buffer_minutes >= 0),
  -- 店员接单值班时段（营业日 0:00 起分钟，30 小时制）；时段外不收会自动到期的网页仮予約。
  -- NULL = 与营业时间相同。网页接单总开关沿用 shops.accepting_reservations。
  staffed_from_minute          int CHECK (staffed_from_minute BETWEEN 0 AND 1800),
  staffed_to_minute            int CHECK (staffed_to_minute   BETWEEN 0 AND 1800)
);
INSERT INTO booking_shop_settings (shop_id) SELECT id FROM shops;
CREATE FUNCTION booking_shop_settings_autocreate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO booking_shop_settings (shop_id) VALUES (NEW.id) ON CONFLICT DO NOTHING; RETURN NULL; END $$;
CREATE TRIGGER shops_booking_settings AFTER INSERT ON shops
  FOR EACH ROW EXECUTE FUNCTION booking_shop_settings_autocreate();

-- ---------- 状态 ----------
CREATE TYPE booking_status AS ENUM (
  'hold_awaiting_call',      -- 仮予約・電話待ち
  'calling',                 -- 電話確認中
  'confirmed',               -- 予約確定
  'dispatched',              -- 派遣中
  'in_service',              -- 対応中（客人端显示「工作中」）
  'completed',               -- 対応完了（收款另记，不以完了冒充已收）
  'expired_no_contact',      -- 連絡不通で期限切れ（有拨打记录）
  'expired_store_unhandled', -- 店舗未対応で期限切れ（无拨打记录＝店员漏拨，提醒店长，不扣客人信用）
  'invalid_number',          -- 番号不備
  'cancelled_by_customer',   -- お客様取消
  'cancelled_by_store',      -- 店舗取消
  'rejected',                -- 受付不可
  'no_show'                  -- 無断キャンセル（仅限已确认单）
);

CREATE TYPE booking_channel AS ENUM ('web', 'phone', 'walk_in');
CREATE TYPE event_source    AS ENUM ('web', 'phone', 'walk_in', 'system');

-- 占用资源的状态（排他约束只看这些）
CREATE FUNCTION booking_status_occupies(s booking_status) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT s IN ('hold_awaiting_call','calling','confirmed','dispatched','in_service','completed')
$$;

-- 迁移白名单（服务端状态机；后台不许任意跳转）
CREATE TABLE booking_transitions (
  from_status booking_status NOT NULL,
  to_status   booking_status NOT NULL,
  PRIMARY KEY (from_status, to_status)
);
INSERT INTO booking_transitions VALUES
  ('hold_awaiting_call','calling'),
  ('hold_awaiting_call','expired_no_contact'),
  ('hold_awaiting_call','expired_store_unhandled'),
  ('hold_awaiting_call','invalid_number'),
  ('hold_awaiting_call','cancelled_by_customer'),
  ('hold_awaiting_call','cancelled_by_store'),
  ('hold_awaiting_call','rejected'),
  ('calling','hold_awaiting_call'),          -- 放弃认领
  ('calling','confirmed'),
  ('calling','expired_no_contact'),
  ('calling','expired_store_unhandled'),
  ('calling','invalid_number'),
  ('calling','cancelled_by_customer'),
  ('calling','cancelled_by_store'),
  ('calling','rejected'),
  ('confirmed','dispatched'),                -- 只有確定单可派遣
  ('confirmed','cancelled_by_customer'),
  ('confirmed','cancelled_by_store'),
  ('confirmed','no_show'),
  ('dispatched','in_service'),
  ('in_service','completed');

-- ---------- 预约（唯一台账：web/电话/现场共用） ----------
CREATE TABLE bookings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_no        bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  shop_id           uuid NOT NULL REFERENCES shops(id),
  shop_cast_id      uuid NOT NULL,
  cast_person_id    uuid NOT NULL REFERENCES cast_persons(id),
  dispatch_area_id  uuid REFERENCES shop_dispatch_areas(id),
  channel           booking_channel NOT NULL,
  status            booking_status  NOT NULL,
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  pre_buffer        interval NOT NULL,
  post_buffer       interval NOT NULL,
  occupied          tstzrange NOT NULL,
  hold_expires_at   timestamptz,                  -- 仮予約硬截止
  customer_phone    text NOT NULL,                -- 电话必填；展示一律遮盖（应用层）
  customer_phone_last4 text NOT NULL,
  customer_name     text,
  customer_note     text,
  guest_token_hash  bytea NOT NULL,               -- 免登录查询凭证（随机，不可猜；只存哈希）
  idempotency_key   text,                         -- 同一客人连点防重
  price_quote_id    uuid NOT NULL,                -- 计价引擎报价快照（含价格版本、明细、总额；单一数据源）
  claimed_by        uuid REFERENCES users(id),
  confirmed_by      uuid REFERENCES users(id),
  confirmed_at      timestamptz,
  dispatched_by     uuid REFERENCES users(id),
  dispatched_at     timestamptz,
  actual_end_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (shop_cast_id, shop_id, cast_person_id) REFERENCES shop_casts(id, shop_id, cast_person_id),
  CHECK (ends_at > starts_at),
  CHECK (customer_phone ~ '^[0-9+]{6,20}$'),
  CHECK (customer_phone_last4 = right(customer_phone, 4)),
  CHECK (occupied = tstzrange(starts_at - pre_buffer, coalesce(actual_end_at, ends_at) + post_buffer, '[)')),
  UNIQUE (shop_id, idempotency_key),
  -- 防双约兜底：同一人（跨店）占用区间不得重叠
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (cast_person_id WITH =, occupied WITH &&)
    WHERE (booking_status_occupies(status))
);
CREATE INDEX bookings_shop_status_idx ON bookings (shop_id, status);
CREATE INDEX bookings_hold_due_idx ON bookings (hold_expires_at)
  WHERE status IN ('hold_awaiting_call','calling');

-- ---------- 电话确认待办与拨打记录 ----------
CREATE TABLE booking_call_tasks (
  booking_id        uuid PRIMARY KEY REFERENCES bookings(id),
  shop_id           uuid NOT NULL REFERENCES shops(id),
  first_call_due_at  timestamptz NOT NULL,
  second_call_due_at timestamptz NOT NULL,
  deadline_at        timestamptz NOT NULL,
  closed_at          timestamptz
);
CREATE INDEX booking_call_tasks_open_idx ON booking_call_tasks (shop_id, deadline_at) WHERE closed_at IS NULL;

CREATE TYPE call_result AS ENUM ('connected', 'no_answer', 'wrong_number', 'customer_declined', 'wants_reschedule');
CREATE TABLE booking_call_attempts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  uuid NOT NULL REFERENCES bookings(id),
  staff_id    uuid NOT NULL REFERENCES users(id),
  called_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  result      call_result NOT NULL,
  next_contact_at timestamptz,
  note        text
);

-- ---------- 审计 ----------
CREATE TABLE booking_events (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  uuid NOT NULL REFERENCES bookings(id),
  kind        text NOT NULL,              -- status | reschedule
  from_status booking_status,
  to_status   booking_status,
  actor_id    uuid,                       -- users.id；客人/系统为 NULL
  actor_role  text NOT NULL,              -- guest | staff | system
  source      event_source NOT NULL,
  detail      jsonb NOT NULL DEFAULT '{}'::jsonb,
  at          timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX booking_events_booking_idx ON booking_events (booking_id, id);

-- 审计表只追加
CREATE FUNCTION booking_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'booking_events is append-only' USING ERRCODE = 'FS900'; END $$;
CREATE TRIGGER booking_events_no_update BEFORE UPDATE OR DELETE ON booking_events
  FOR EACH ROW EXECUTE FUNCTION booking_events_append_only();

-- ---------- 操作者上下文（每个事务必须声明） ----------
CREATE FUNCTION fs_set_actor(p_actor_id uuid, p_role text, p_source event_source) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_role NOT IN ('guest','staff','system') THEN
    RAISE EXCEPTION 'unknown actor role %', p_role USING ERRCODE = 'FS901';
  END IF;
  PERFORM set_config('fengsu.actor_id', coalesce(p_actor_id::text, ''), true);
  PERFORM set_config('fengsu.actor_role', p_role, true);
  PERFORM set_config('fengsu.source', p_source::text, true);
END $$;

CREATE FUNCTION fs_actor_role() RETURNS text LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('fengsu.actor_role', true), '') $$;
CREATE FUNCTION fs_actor_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('fengsu.actor_id', true), '')::uuid $$;
CREATE FUNCTION fs_source() RETURNS event_source LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('fengsu.source', true), '')::event_source $$;

-- 状态迁移守卫 + 审计
CREATE FUNCTION bookings_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF fs_actor_role() IS NULL OR fs_source() IS NULL THEN
    RAISE EXCEPTION 'booking change without declared actor/source (call fs_set_actor first)'
      USING ERRCODE = 'FS902';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status NOT IN ('hold_awaiting_call') THEN
      RAISE EXCEPTION 'bookings must start as hold_awaiting_call' USING ERRCODE = 'FS903';
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT EXISTS (SELECT 1 FROM booking_transitions
                    WHERE from_status = OLD.status AND to_status = NEW.status) THEN
      RAISE EXCEPTION 'illegal booking transition % -> %', OLD.status, NEW.status
        USING ERRCODE = 'FS904';
    END IF;
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER bookings_status_guard BEFORE INSERT OR UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_status_guard();

CREATE FUNCTION bookings_status_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO booking_events (booking_id, kind, from_status, to_status, actor_id, actor_role, source)
    VALUES (NEW.id, 'status', CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
            fs_actor_id(), fs_actor_role(), fs_source());
  END IF;
  -- 离开占位状态即关闭电话待办
  IF TG_OP = 'UPDATE' AND NEW.status NOT IN ('hold_awaiting_call','calling') THEN
    UPDATE booking_call_tasks SET closed_at = clock_timestamp()
     WHERE booking_id = NEW.id AND closed_at IS NULL;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER bookings_status_audit AFTER INSERT OR UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_status_audit();

-- ---------- 到期释放 ----------
-- 以数据库时间（clock_timestamp）判定。与确认竞速时两者争同一行锁：
-- 后到者在 READ COMMITTED 下按新行版本重新求值 WHERE 而落空，因此只会产生一个结果。
-- 可限定到某人某区间（建单前先清该区间的过期占位），也可全量（定时清理任务）。
CREATE FUNCTION booking_expire_due(p_cast_person_id uuid DEFAULT NULL, p_range tstzrange DEFAULT NULL)
RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  prev_id   text := current_setting('fengsu.actor_id', true);
  prev_role text := current_setting('fengsu.actor_role', true);
  prev_src  text := current_setting('fengsu.source', true);
  n int;
BEGIN
  PERFORM fs_set_actor(NULL, 'system', 'system');
  UPDATE bookings b
     SET status = CASE WHEN EXISTS (SELECT 1 FROM booking_call_attempts a WHERE a.booking_id = b.id)
                       THEN 'expired_no_contact'::booking_status
                       ELSE 'expired_store_unhandled'::booking_status END
   WHERE b.status IN ('hold_awaiting_call','calling')
     AND b.hold_expires_at <= clock_timestamp()
     AND (p_cast_person_id IS NULL OR b.cast_person_id = p_cast_person_id)
     AND (p_range IS NULL OR b.occupied && p_range);
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('fengsu.actor_id',   coalesce(prev_id, ''),   true);
  PERFORM set_config('fengsu.actor_role', coalesce(prev_role, ''), true);
  PERFORM set_config('fengsu.source',     coalesce(prev_src, ''),  true);
  RETURN n;
END $$;

-- ---------- 营业日工具（Asia/Tokyo、30 小时制，与 src/lib/time/tokyo.ts 同口径） ----------
CREATE FUNCTION fs_business_day_start(p_at timestamptz, p_cutoff_hour int) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
  SELECT (((p_at AT TIME ZONE 'Asia/Tokyo') - make_interval(hours => p_cutoff_hour))::date)::timestamp
         AT TIME ZONE 'Asia/Tokyo'
$$;

-- ---------- 空档重验（店内女孩、已确认班表内） ----------
CREATE FUNCTION booking_check_bookable(p_shop_id uuid, p_shop_cast_id uuid,
                                       p_starts_at timestamptz, p_ends_at timestamptz)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_person uuid;
BEGIN
  IF p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'end must be after start' USING ERRCODE = 'FS010';
  END IF;
  SELECT cast_person_id INTO v_person FROM shop_casts
   WHERE id = p_shop_cast_id AND shop_id = p_shop_id AND status = 'active';
  IF v_person IS NULL THEN
    RAISE EXCEPTION 'cast does not belong to this shop' USING ERRCODE = 'FS011';
  END IF;
  -- 有出勤 ≠ 可预约；但服务时段必须完整落在本店已确认的出勤内
  IF NOT EXISTS (SELECT 1 FROM shifts s
                  WHERE s.shop_cast_id = p_shop_cast_id AND s.shop_id = p_shop_id
                    AND s.status = 'confirmed'
                    AND s.period @> tstzrange(p_starts_at, p_ends_at, '[)')) THEN
    RAISE EXCEPTION 'cast has no confirmed shift covering that time' USING ERRCODE = 'FS012';
  END IF;
  RETURN v_person;
END $$;

-- ---------- 提交仮予約 ----------
-- 同一事务内：重验空档 → 清该区间过期占位 → 建单 → 占枠（排他约束兜底）→ 生成店员待办。
-- 价格由调用方在同一事务内先调用计价引擎 createPriceQuote 生成快照，再把 quote id 传入。
-- 凭证令牌由应用生成，库里只存 SHA-256。
CREATE FUNCTION booking_create_hold(
  p_shop_id uuid, p_shop_cast_id uuid, p_starts_at timestamptz, p_ends_at timestamptz,
  p_channel booking_channel, p_phone text, p_customer_name text, p_note text,
  p_price_quote_id uuid, p_guest_token_hash bytea,
  p_idempotency_key text DEFAULT NULL, p_dispatch_area_id uuid DEFAULT NULL)
RETURNS TABLE (booking_id uuid, booking_no bigint, hold_expires_at timestamptz, created boolean)
LANGUAGE plpgsql AS $$
DECLARE
  st booking_shop_settings%ROWTYPE;
  sh shops%ROWTYPE;
  v_now timestamptz := clock_timestamp();
  v_person uuid;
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

  -- 同一客人连点：同一幂等键直接返回原单
  IF p_idempotency_key IS NOT NULL THEN
    RETURN QUERY SELECT b.id, b.booking_no, b.hold_expires_at, false
                   FROM bookings b WHERE b.shop_id = p_shop_id AND b.idempotency_key = p_idempotency_key;
    IF FOUND THEN RETURN; END IF;
  END IF;

  v_person := booking_check_bookable(p_shop_id, p_shop_cast_id, p_starts_at, p_ends_at);

  IF p_starts_at < v_now + make_interval(mins => st.min_prep_minutes) THEN
    RAISE EXCEPTION 'start is too soon' USING ERRCODE = 'FS015';
  END IF;

  -- 硬截止 = min(提交 + 占位分钟, 开始 − 最小准备时间)
  v_deadline := least(v_now + make_interval(mins => st.hold_minutes),
                      p_starts_at - make_interval(mins => st.min_prep_minutes));

  IF p_channel = 'web' THEN
    IF NOT sh.accepting_reservations THEN
      RAISE EXCEPTION 'web bookings are closed for this shop' USING ERRCODE = 'FS014';
    END IF;
    -- 店员不值班时段不收会自动到期的仮予約；值班结束前必须能完成回拨
    v_day0 := fs_business_day_start(v_now, sh.day_cutoff_hour);
    v_staffed_from := v_day0 + make_interval(mins => coalesce(st.staffed_from_minute, sh.open_minute));
    v_staffed_to   := v_day0 + make_interval(mins => coalesce(st.staffed_to_minute,   sh.close_minute));
    IF v_now < v_staffed_from OR v_now >= v_staffed_to THEN
      RAISE EXCEPTION 'no staff on duty to call back now' USING ERRCODE = 'FS017';
    END IF;
    v_deadline := least(v_deadline, v_staffed_to);
    -- 留不出完整回拨窗口的起始时间不开放预约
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

  -- 清理任务延迟时：先在本事务内处理该人该区间已过期的占位
  PERFORM booking_expire_due(v_person, v_occ);

  BEGIN
    INSERT INTO bookings (shop_id, shop_cast_id, cast_person_id, dispatch_area_id, channel, status,
                          starts_at, ends_at, pre_buffer, post_buffer, occupied, hold_expires_at,
                          customer_phone, customer_phone_last4, customer_name, customer_note,
                          guest_token_hash, idempotency_key, price_quote_id)
    VALUES (p_shop_id, p_shop_cast_id, v_person, p_dispatch_area_id, p_channel, 'hold_awaiting_call',
            p_starts_at, p_ends_at, v_pre, v_post, v_occ, v_deadline,
            p_phone, right(p_phone, 4), p_customer_name, p_note,
            p_guest_token_hash, p_idempotency_key, p_price_quote_id)
    RETURNING id, bookings.booking_no INTO v_id, v_no;
  EXCEPTION
    WHEN exclusion_violation THEN
      RAISE EXCEPTION 'slot already taken' USING ERRCODE = 'FS001';
    WHEN unique_violation THEN
      IF p_idempotency_key IS NOT NULL THEN  -- 并发连点：另一请求已先提交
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

-- ---------- 店员操作 ----------
CREATE FUNCTION booking_claim(p_booking_id uuid, p_staff_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE bookings SET status = 'calling', claimed_by = p_staff_id
   WHERE id = p_booking_id AND status = 'hold_awaiting_call' AND hold_expires_at > clock_timestamp();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'booking cannot be claimed (expired or not waiting)' USING ERRCODE = 'FS020';
  END IF;
END $$;

CREATE FUNCTION booking_log_call(p_booking_id uuid, p_staff_id uuid, p_result call_result,
                                 p_next_contact_at timestamptz DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO booking_call_attempts (booking_id, staff_id, result, next_contact_at, note)
  VALUES (p_booking_id, p_staff_id, p_result, p_next_contact_at, p_note);
END $$;

-- 确认：接通并复述（时间・コース・总价・取消规则）后，占位转正式在同一事务完成。
CREATE FUNCTION booking_confirm(p_booking_id uuid, p_staff_id uuid, p_readback_done boolean)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_status booking_status;
BEGIN
  IF p_readback_done IS NOT TRUE THEN
    RAISE EXCEPTION 'read-back of time/course/total/cancel rules is required' USING ERRCODE = 'FS021';
  END IF;
  UPDATE bookings SET status = 'confirmed', confirmed_by = p_staff_id, confirmed_at = clock_timestamp()
   WHERE id = p_booking_id AND status = 'calling' AND hold_expires_at > clock_timestamp();
  IF NOT FOUND THEN
    SELECT status INTO v_status FROM bookings WHERE id = p_booking_id;
    IF v_status IN ('hold_awaiting_call','calling','expired_no_contact','expired_store_unhandled') THEN
      -- 过期单不可复活：回电只能按最新空档建新单
      RAISE EXCEPTION 'hold expired; create a new booking from current availability'
        USING ERRCODE = 'FS022';
    END IF;
    RAISE EXCEPTION 'booking cannot be confirmed from status %', v_status USING ERRCODE = 'FS023';
  END IF;
  INSERT INTO booking_call_attempts (booking_id, staff_id, result, note)
  VALUES (p_booking_id, p_staff_id, 'connected', 'confirmed with read-back');
END $$;

-- 电话/现场单：店员与客人当场确认。同一事务内 建单→认领→确认，共用同一台账与同一排他约束。
CREATE FUNCTION booking_create_confirmed(
  p_staff_id uuid, p_shop_id uuid, p_shop_cast_id uuid, p_starts_at timestamptz, p_ends_at timestamptz,
  p_channel booking_channel, p_phone text, p_customer_name text, p_note text,
  p_price_quote_id uuid, p_guest_token_hash bytea, p_dispatch_area_id uuid DEFAULT NULL)
RETURNS TABLE (booking_id uuid, booking_no bigint)
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  IF p_channel = 'web' THEN
    RAISE EXCEPTION 'web bookings must go through hold + call-back' USING ERRCODE = 'FS024';
  END IF;
  SELECT * INTO r FROM booking_create_hold(p_shop_id, p_shop_cast_id, p_starts_at, p_ends_at, p_channel,
           p_phone, p_customer_name, p_note, p_price_quote_id, p_guest_token_hash, NULL, p_dispatch_area_id);
  PERFORM booking_claim(r.booking_id, p_staff_id);
  PERFORM booking_confirm(r.booking_id, p_staff_id, true);
  RETURN QUERY SELECT r.booking_id, r.booking_no;
END $$;

-- 派遣：状态守卫保证只能从 confirmed 进入（未确认绝不允许派遣）
CREATE FUNCTION booking_dispatch(p_booking_id uuid, p_staff_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE bookings SET status = 'dispatched', dispatched_by = p_staff_id, dispatched_at = clock_timestamp()
   WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking not found' USING ERRCODE = 'FS030'; END IF;
END $$;

CREATE FUNCTION booking_start_service(p_booking_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE bookings SET status = 'in_service' WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking not found' USING ERRCODE = 'FS030'; END IF;
END $$;

-- 完成：须显式记录实际结束（预计结束≠已结束）；占用区间收缩为 实际结束 + 整理缓冲
CREATE FUNCTION booking_complete(p_booking_id uuid, p_actual_end_at timestamptz) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE bookings
     SET status = 'completed', actual_end_at = p_actual_end_at,
         occupied = tstzrange(starts_at - pre_buffer, p_actual_end_at + post_buffer, '[)')
   WHERE id = p_booking_id AND p_actual_end_at > starts_at;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking not found or bad end time' USING ERRCODE = 'FS031'; END IF;
END $$;

-- 人工终止（分开标记，禁止混用）
CREATE FUNCTION booking_terminate(p_booking_id uuid, p_to booking_status, p_reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_to NOT IN ('invalid_number','cancelled_by_customer','cancelled_by_store','rejected','no_show') THEN
    RAISE EXCEPTION 'not a manual terminal status: %', p_to USING ERRCODE = 'FS032';
  END IF;
  UPDATE bookings SET status = p_to WHERE id = p_booking_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking not found' USING ERRCODE = 'FS030'; END IF;
  IF p_reason IS NOT NULL THEN
    INSERT INTO booking_events (booking_id, kind, actor_id, actor_role, source, detail)
    VALUES (p_booking_id, 'note', fs_actor_id(), fs_actor_role(), fs_source(),
            jsonb_build_object('reason', p_reason));
  END IF;
END $$;

-- ---------- 改时间 / 改女孩 / 改价（须取得客人同意；换枠失败原单保留） ----------
-- 原地更新同一行：排他约束只与“其他”单比较，新区间与本单旧区间重叠也可。
-- 冲突时抛 FS001，整个调用回滚，原单的时段、状态、报价、审计均不变。
CREATE FUNCTION booking_reschedule(
  p_booking_id uuid, p_new_shop_cast_id uuid, p_new_starts_at timestamptz, p_new_ends_at timestamptz,
  p_new_price_quote_id uuid, p_customer_consented boolean)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  b bookings%ROWTYPE;
  st booking_shop_settings%ROWTYPE;
  v_person uuid; v_occ tstzrange; v_cast uuid;
BEGIN
  IF p_customer_consented IS NOT TRUE THEN
    RAISE EXCEPTION 'customer consent is required to change a booking' USING ERRCODE = 'FS040';
  END IF;
  SELECT * INTO b FROM bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'booking not found' USING ERRCODE = 'FS030'; END IF;
  IF b.status NOT IN ('hold_awaiting_call','calling','confirmed') THEN
    RAISE EXCEPTION 'booking in status % cannot be rescheduled', b.status USING ERRCODE = 'FS041';
  END IF;
  IF b.status <> 'confirmed' AND b.hold_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'hold expired; create a new booking' USING ERRCODE = 'FS022';
  END IF;
  SELECT * INTO st FROM booking_shop_settings WHERE shop_id = b.shop_id;
  v_cast := coalesce(p_new_shop_cast_id, b.shop_cast_id);
  v_person := booking_check_bookable(b.shop_id, v_cast, p_new_starts_at, p_new_ends_at);
  IF p_new_starts_at < clock_timestamp() + make_interval(mins => st.min_prep_minutes) THEN
    RAISE EXCEPTION 'start is too soon' USING ERRCODE = 'FS015';
  END IF;
  v_occ := tstzrange(p_new_starts_at - b.pre_buffer, p_new_ends_at + b.post_buffer, '[)');
  PERFORM booking_expire_due(v_person, v_occ);

  BEGIN
    UPDATE bookings
       SET shop_cast_id = v_cast, cast_person_id = v_person,
           starts_at = p_new_starts_at, ends_at = p_new_ends_at, occupied = v_occ,
           hold_expires_at = CASE WHEN b.status = 'confirmed' THEN b.hold_expires_at
                                  ELSE least(b.hold_expires_at,
                                             p_new_starts_at - make_interval(mins => st.min_prep_minutes)) END,
           price_quote_id = p_new_price_quote_id
     WHERE id = p_booking_id;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'slot already taken; original booking kept' USING ERRCODE = 'FS001';
  END;

  INSERT INTO booking_events (booking_id, kind, from_status, to_status, actor_id, actor_role, source, detail)
  VALUES (p_booking_id, 'reschedule', b.status, b.status, fs_actor_id(), fs_actor_role(), fs_source(),
          jsonb_build_object(
            'from', jsonb_build_object('shop_cast_id', b.shop_cast_id, 'starts_at', b.starts_at,
                                       'ends_at', b.ends_at, 'price_quote_id', b.price_quote_id),
            'to',   jsonb_build_object('shop_cast_id', v_cast, 'starts_at', p_new_starts_at,
                                       'ends_at', p_new_ends_at, 'price_quote_id', p_new_price_quote_id)));
END $$;
