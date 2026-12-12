-- 女孩端（计划书 §5.3、§8、§9）：暂停接单、拒绝任务（安全等理由）。
-- 班表、出勤申请、応援确认/异议、バック明细沿用 0006 的表与函数，这里只补女孩端独有的两件事。
--
-- 1. 暂停接单（受付一時停止）：女孩本人随时可开关，不必经后台（§9）。
--    暂停期间任何渠道都不能新建她的预约（数据库触发器保证）；已有预约不受影响。
--    可设自动恢复时刻；客人端时间表（cast_free_ranges）在暂停期间不出空档。
-- 2. 辞退任务：女孩对自己的某一单提出辞退（安全上の理由等）→ 给勤務店店员生成待办，
--    由店员联系客人改派/取消。辞退不直接改订单状态——订单状态机只归店员与内核。

-- ───────────────────────── 1. 暂停接单 ─────────────────────────

CREATE TABLE cast_booking_pauses (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cast_id     uuid NOT NULL REFERENCES casts(id),
  started_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  resume_at   timestamptz,                 -- 自动恢复时刻；NULL＝直到手动恢复
  ended_at    timestamptz,                 -- 实际结束时刻（手动恢复，或到点后被下一次操作收尾）
  ended_by    uuid REFERENCES users(id),   -- 手动恢复的人；自动到点为 NULL
  created_by  uuid NOT NULL REFERENCES users(id),
  reason      text,
  CHECK (resume_at IS NULL OR resume_at > started_at),
  CHECK (ended_by IS NULL OR ended_at IS NOT NULL)
);
-- 每人最多一条未收尾的暂停
CREATE UNIQUE INDEX cast_booking_pauses_one_open_idx ON cast_booking_pauses (cast_id) WHERE ended_at IS NULL;

CREATE FUNCTION fs_cast_paused(p_cast_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM cast_booking_pauses
                  WHERE cast_id = p_cast_id AND ended_at IS NULL AND (resume_at IS NULL OR resume_at > now()))
$$;

-- 开始暂停。已在暂停中则原样返回那一条（重复提交无害）。返回暂停 id。
CREATE FUNCTION cast_pause(p_cast_id uuid, p_user_id uuid, p_resume_at timestamptz, p_reason text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  -- 与同一人的建单串行：暂停提交后，排在后面的建单一定看得到它
  PERFORM fs_lock_cast(p_cast_id);
  UPDATE cast_booking_pauses SET ended_at = resume_at
   WHERE cast_id = p_cast_id AND ended_at IS NULL AND resume_at <= now();
  SELECT id INTO v_id FROM cast_booking_pauses WHERE cast_id = p_cast_id AND ended_at IS NULL;
  IF FOUND THEN RETURN v_id; END IF;
  IF p_resume_at IS NOT NULL AND p_resume_at <= now() THEN
    RAISE EXCEPTION 'resume time must be in the future' USING ERRCODE = 'FS104';
  END IF;
  INSERT INTO cast_booking_pauses (cast_id, started_at, resume_at, created_by, reason)
  VALUES (p_cast_id, now(), p_resume_at, p_user_id, p_reason)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- 手动恢复接单。没有生效中的暂停时什么也不做。
CREATE FUNCTION cast_resume(p_cast_id uuid, p_user_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fs_lock_cast(p_cast_id);
  UPDATE cast_booking_pauses
     SET ended_at = CASE WHEN resume_at IS NOT NULL AND resume_at <= now() THEN resume_at ELSE now() END,
         ended_by = CASE WHEN resume_at IS NOT NULL AND resume_at <= now() THEN NULL ELSE p_user_id END
   WHERE cast_id = p_cast_id AND ended_at IS NULL;
END $$;

-- 暂停中禁止新建预约（全渠道：网页、电话、现场）。改期（booking_reschedule）是既有客人的单，不受影响。
CREATE FUNCTION bookings_reject_when_paused() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF fs_cast_paused(NEW.cast_id) THEN
    RAISE EXCEPTION 'cast has paused accepting bookings' USING ERRCODE = 'FS100';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bookings_reject_when_paused BEFORE INSERT ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_reject_when_paused();

-- 时间表空档：暂停中整段为空（其余与 0006 相同）
CREATE OR REPLACE FUNCTION cast_free_ranges(p_cast_id uuid, p_shop_id uuid, p_range tstzrange) RETURNS tstzmultirange
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN fs_cast_paused(p_cast_id) THEN '{}'::tstzmultirange ELSE
         coalesce((SELECT range_agg(sh.period * p_range) FROM shifts sh
                    WHERE sh.cast_id = p_cast_id AND sh.shop_id = p_shop_id AND sh.status = 'confirmed'
                      AND sh.period && p_range), '{}'::tstzmultirange)
       - coalesce((SELECT range_agg(b.occupied) FROM bookings b
                    WHERE b.cast_id = p_cast_id AND booking_status_occupies(b.status) AND b.occupied && p_range),
                  '{}'::tstzmultirange)
       - coalesce((SELECT range_agg(a.period) FROM cast_absences a
                    WHERE a.cast_id = p_cast_id AND a.lifted_at IS NULL AND a.period && p_range),
                  '{}'::tstzmultirange)
         END
$$;

-- ───────────────────────── 2. 辞退任务 ─────────────────────────

CREATE TABLE cast_task_declines (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id   uuid NOT NULL UNIQUE REFERENCES bookings(id),  -- 一单只辞退一次
  cast_id      uuid NOT NULL REFERENCES casts(id),
  reason_kind  text NOT NULL CHECK (reason_kind IN ('safety', 'health', 'other')),
  note         text,
  declined_by  uuid NOT NULL REFERENCES users(id),
  declined_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE booking_followup_tasks
  ADD COLUMN decline_id bigint REFERENCES cast_task_declines(id),
  DROP CONSTRAINT booking_followup_tasks_reason_check,
  DROP CONSTRAINT booking_followup_tasks_check,
  DROP CONSTRAINT booking_followup_tasks_check1,
  ADD CONSTRAINT booking_followup_tasks_reason_check
    CHECK (reason IN ('ouen_shift_cancelled', 'shift_cancelled', 'cast_absence', 'cast_declined')),
  ADD CONSTRAINT booking_followup_tasks_absence_ref CHECK ((reason = 'cast_absence') = (absence_id IS NOT NULL)),
  ADD CONSTRAINT booking_followup_tasks_decline_ref CHECK ((reason = 'cast_declined') = (decline_id IS NOT NULL)),
  ADD CONSTRAINT booking_followup_tasks_shift_ref
    CHECK ((reason IN ('ouen_shift_cancelled', 'shift_cancelled')) = (shift_id IS NOT NULL));

-- 女孩辞退自己的一单：只限本人、只限客人还在等的单（仮予約〜派遣中）。返回辞退 id。
CREATE FUNCTION cast_decline_task(p_booking_id uuid, p_cast_id uuid, p_user_id uuid, p_reason_kind text, p_note text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE b bookings%ROWTYPE; v_id bigint;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_booking_id AND cast_id = p_cast_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'no such booking of this cast' USING ERRCODE = 'FS101'; END IF;
  IF NOT booking_status_needs_followup(b.status) THEN
    RAISE EXCEPTION 'booking in status % can no longer be declined', b.status USING ERRCODE = 'FS102';
  END IF;
  INSERT INTO cast_task_declines (booking_id, cast_id, reason_kind, note, declined_by)
  VALUES (p_booking_id, p_cast_id, p_reason_kind, p_note, p_user_id)
  RETURNING id INTO v_id;
  INSERT INTO booking_followup_tasks (booking_id, shop_id, reason, decline_id)
  VALUES (p_booking_id, b.shop_id, 'cast_declined', v_id);
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'booking already declined' USING ERRCODE = 'FS103';
END $$;
