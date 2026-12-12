-- =====================================================================
-- 0006_cross_shop_dispatch.sql — 施工计划书 v1.2 §15 跨店派遣（応援出勤）
--
-- 模型修订（取代 0001 的「人 + 店内资料」两层结构）：
--   * 一人一身份：casts（原 cast_persons）一行 = 一个女孩的全连锁唯一身份与个人档案；
--     所属店（home_shop_id）只是属性。shop_casts（店内资料）删除。
--   * 班次带勤務店：shifts.shop_id = 勤務店，home_shop_id = 建班时所属店的快照；两者不同即応援。
--     応援班次须所属店店长与受入店店长双方确认才生效；取消走同一审批链（shift_cancel_requests）。
--   * 可用性全连锁一本账：班次与预约的排他约束都按 cast_id（不分店）；同日跨店的两段班次之间
--     须留移动缓冲（法人默认 60 分，可按店对覆盖），缓冲里没有班次，自然不可约。
--   * 请假/停工按人生效于全店：cast_absences 冻结所有店的未确认班次、为受影响订单生成店员待办。
--   * 价格跟勤務店走（报价快照仍按 bookings.shop_id = 勤務店的价格簿），特別指名料跟人走
--     （cast_special_fees，全连锁一个价，不随换店改变）。
--   * 营收记勤務店、バック按本人合同（cast_contracts）、店间分账数据留全（booking_settlements
--     记 勤務店 × 所属店快照，报表视图按矩阵出数）。
-- 异动（所属店变更）只改 casts.home_shop_id 并留历史；班次/订单/结算上的所属店快照不改写。
-- =====================================================================

SELECT fs_set_actor(NULL, 'system', 'system');  -- 本迁移会改 bookings（状态守卫要求声明操作者）

-- ───────────────────────── 1. 一人一身份 ─────────────────────────

ALTER TABLE cast_persons RENAME TO casts;
ALTER TABLE users    RENAME COLUMN cast_person_id TO cast_id;
ALTER TABLE shifts   RENAME COLUMN cast_person_id TO cast_id;
ALTER TABLE bookings RENAME COLUMN cast_person_id TO cast_id;

ALTER TABLE casts
  ADD COLUMN home_shop_id    uuid,
  ADD COLUMN stage_name      text,
  ADD COLUMN age             int,
  ADD COLUMN height_cm       int,
  ADD COLUMN catch_copy      text,
  ADD COLUMN profile_public  boolean NOT NULL DEFAULT false,
  ADD COLUMN status          text NOT NULL DEFAULT 'active',
  ADD COLUMN sort            int NOT NULL DEFAULT 0;

-- 既有数据：同一人的多份店内资料合并为一份，最早登记的那家店为所属店
UPDATE casts c
   SET home_shop_id = sc.shop_id, stage_name = sc.stage_name, age = sc.age, height_cm = sc.height_cm,
       catch_copy = sc.catch_copy, profile_public = sc.profile_public, status = sc.status, sort = sc.sort
  FROM (SELECT DISTINCT ON (cast_person_id) * FROM shop_casts ORDER BY cast_person_id, created_at, id) sc
 WHERE sc.cast_person_id = c.id;

ALTER TABLE casts
  ALTER COLUMN home_shop_id SET NOT NULL,
  ALTER COLUMN stage_name   SET NOT NULL,
  ALTER COLUMN age          SET NOT NULL,
  ADD CONSTRAINT casts_age_check        CHECK (age >= 18),
  ADD CONSTRAINT casts_height_check     CHECK (height_cm BETWEEN 120 AND 200),
  ADD CONSTRAINT casts_status_check     CHECK (status IN ('active', 'retired')),
  ADD CONSTRAINT casts_home_shop_fk     FOREIGN KEY (home_shop_id, corporation_id) REFERENCES shops(id, corporation_id),
  -- 个人页全连锁只有一个 → 艺名在法人内唯一
  ADD CONSTRAINT casts_stage_name_key   UNIQUE (corporation_id, stage_name);
CREATE INDEX casts_home_shop_idx ON casts (home_shop_id);

COMMENT ON COLUMN casts.legal_name   IS '实名：仅限授权角色，前台绝不输出';
COMMENT ON COLUMN casts.home_shop_id IS '所属店（ホーム）：属性，不是身份边界';

-- 异动历史（所属店变更只改属性；历史订单与报酬记录不迁移、不改写）
CREATE TABLE cast_home_shop_history (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cast_id       uuid NOT NULL REFERENCES casts(id),
  from_shop_id  uuid NOT NULL REFERENCES shops(id),
  to_shop_id    uuid NOT NULL REFERENCES shops(id),
  changed_by    uuid REFERENCES users(id),
  changed_at    timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION casts_home_shop_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO cast_home_shop_history (cast_id, from_shop_id, to_shop_id, changed_by)
  VALUES (NEW.id, OLD.home_shop_id, NEW.home_shop_id, fs_actor_id());
  RETURN NULL;
END $$;
CREATE TRIGGER casts_home_shop_audit AFTER UPDATE OF home_shop_id ON casts
  FOR EACH ROW WHEN (OLD.home_shop_id IS DISTINCT FROM NEW.home_shop_id)
  EXECUTE FUNCTION casts_home_shop_audit();

-- ───────────────────────── 2. 连锁级设置 ─────────────────────────

-- 同日跨店移动缓冲：法人默认（计划书 §15.5，默认 60 分），可按店对覆盖
ALTER TABLE corporations
  ADD COLUMN cross_shop_travel_buffer_minutes int NOT NULL DEFAULT 60
    CHECK (cross_shop_travel_buffer_minutes BETWEEN 0 AND 600);

CREATE TABLE shop_travel_buffers (
  corporation_id  uuid NOT NULL,
  shop_a_id       uuid NOT NULL,
  shop_b_id       uuid NOT NULL,
  minutes         int NOT NULL CHECK (minutes BETWEEN 0 AND 600),
  PRIMARY KEY (shop_a_id, shop_b_id),
  CHECK (shop_a_id < shop_b_id),  -- 无向：一对店只存一行
  FOREIGN KEY (shop_a_id, corporation_id) REFERENCES shops(id, corporation_id),
  FOREIGN KEY (shop_b_id, corporation_id) REFERENCES shops(id, corporation_id)
);

-- 两店之间的移动缓冲（同店 = 0）
CREATE FUNCTION fs_travel_buffer(p_shop_1 uuid, p_shop_2 uuid) RETURNS interval
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p_shop_1 = p_shop_2 THEN interval '0' ELSE make_interval(mins => coalesce(
           (SELECT minutes FROM shop_travel_buffers
             WHERE shop_a_id = least(p_shop_1, p_shop_2) AND shop_b_id = greatest(p_shop_1, p_shop_2)),
           (SELECT c.cross_shop_travel_buffer_minutes FROM shops s JOIN corporations c ON c.id = s.corporation_id
             WHERE s.id = p_shop_1))) END
$$;

-- 受入店前台是否给応援女孩打「応援」标记（§15.3，默认显示）
ALTER TABLE shops ADD COLUMN show_ouen_badge boolean NOT NULL DEFAULT true;

-- 「某用户是否是某店店长」——双店长确认的唯一判定点
CREATE FUNCTION fs_is_shop_manager(p_user_id uuid, p_shop_id uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM user_roles r JOIN users u ON u.id = r.user_id
                  WHERE r.user_id = p_user_id AND r.role = 'manager' AND r.shop_id = p_shop_id AND u.active)
$$;

-- 同一人的占位/排班写入排队（取代 0005 的 fs_lock_cast_person；跨店同一人也排同一队）
DROP FUNCTION booking_check_bookable(uuid, uuid, timestamptz, timestamptz);
DROP FUNCTION fs_lock_cast_person(uuid);
CREATE FUNCTION fs_lock_cast(p_cast_id uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('fengsu.cast:' || p_cast_id::text, 0))
$$;

-- ───────────────────────── 3. 班次：女孩 × 时间带 × 勤務店 ─────────────────────────

ALTER TABLE shifts RENAME COLUMN confirmed_by TO host_approved_by;
ALTER TABLE shifts RENAME COLUMN confirmed_at TO host_approved_at;
ALTER TABLE shifts
  ADD COLUMN corporation_id      uuid,
  ADD COLUMN home_shop_id        uuid,
  ADD COLUMN home_approved_by    uuid REFERENCES users(id),
  ADD COLUMN home_approved_at    timestamptz,
  ADD COLUMN rejected_by         uuid REFERENCES users(id),
  ADD COLUMN rejected_at         timestamptz,
  ADD COLUMN rejected_note       text,
  -- 女孩本人对応援班次的回应（§15.2：可确认/提出异议）；非応援班次为 NULL
  ADD COLUMN cast_response       text CHECK (cast_response IN ('pending', 'acknowledged', 'objected')),
  ADD COLUMN cast_response_note  text,
  ADD COLUMN cast_responded_at   timestamptz;

UPDATE shifts sh SET corporation_id = c.corporation_id, home_shop_id = c.home_shop_id
  FROM casts c WHERE c.id = sh.cast_id;
-- 既有的已确认応援班次：迁移前没有所属店审批这一步，记为迁移时补认（approved_by 为空）
UPDATE shifts SET home_approved_at = coalesce(host_approved_at, created_at),
                  cast_response = 'acknowledged', cast_responded_at = coalesce(host_approved_at, created_at)
 WHERE shop_id <> home_shop_id AND status = 'confirmed';
UPDATE shifts SET cast_response = 'pending' WHERE shop_id <> home_shop_id AND cast_response IS NULL;
UPDATE shifts SET host_approved_at = coalesce(host_approved_at, created_at) WHERE status = 'confirmed';

ALTER TABLE shifts
  DROP COLUMN shop_cast_id,
  ALTER COLUMN corporation_id SET NOT NULL,
  ALTER COLUMN home_shop_id   SET NOT NULL,
  ADD COLUMN is_ouen boolean GENERATED ALWAYS AS (shop_id <> home_shop_id) STORED,
  ADD CONSTRAINT shifts_cast_fk      FOREIGN KEY (cast_id, corporation_id) REFERENCES casts(id, corporation_id),
  ADD CONSTRAINT shifts_shop_fk      FOREIGN KEY (shop_id, corporation_id) REFERENCES shops(id, corporation_id),
  ADD CONSTRAINT shifts_home_shop_fk FOREIGN KEY (home_shop_id, corporation_id) REFERENCES shops(id, corporation_id),
  DROP CONSTRAINT shifts_status_check,
  -- requested 申请中 / confirmed 生效 / rejected 驳回 / cancelled 取消 / frozen 请假停工冻结
  ADD CONSTRAINT shifts_status_check
    CHECK (status IN ('requested', 'confirmed', 'rejected', 'cancelled', 'frozen')),
  -- 生效条件：受入店（勤務店）店长确认；応援另需所属店店长确认
  ADD CONSTRAINT shifts_confirmed_needs_approvals
    CHECK (status <> 'confirmed' OR (host_approved_at IS NOT NULL AND (NOT is_ouen OR home_approved_at IS NOT NULL))),
  ADD CONSTRAINT shifts_rejected_has_actor
    CHECK ((status = 'rejected') = (rejected_at IS NOT NULL)),
  ADD CONSTRAINT shifts_cast_response_only_ouen
    CHECK (is_ouen = (cast_response IS NOT NULL));

-- 全连锁一本账：同一个人（不分店）的有效班次不得重叠（申请中的也占，避免两店同时排同一人）
ALTER TABLE shifts DROP CONSTRAINT shifts_no_overlap_per_person;
ALTER TABLE shifts ADD CONSTRAINT shifts_no_overlap_per_person
  EXCLUDE USING gist (cast_id WITH =, period WITH &&) WHERE (status IN ('requested', 'confirmed'));
CREATE INDEX shifts_home_shop_idx ON shifts (home_shop_id) WHERE is_ouen;
CREATE INDEX shifts_pending_idx ON shifts (shop_id) WHERE status = 'requested';

-- ───────────────────────── 4. 请假 / 临时停工（按人生效于全店） ─────────────────────────

CREATE TABLE cast_absences (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cast_id       uuid NOT NULL REFERENCES casts(id),
  kind          text NOT NULL CHECK (kind IN ('leave', 'suspension')),  -- 请假 / 临时停工
  period        tstzrange NOT NULL,
  reason        text,
  created_by    uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  lifted_by     uuid REFERENCES users(id),
  lifted_at     timestamptz,  -- 提前解除；已冻结的班次不自动解冻，须重新申请（frozen → requested）
  CHECK (NOT isempty(period) AND NOT lower_inf(period) AND NOT upper_inf(period)),
  CHECK (lower_inc(period) AND NOT upper_inc(period)),
  CHECK ((lifted_at IS NULL) = (lifted_by IS NULL))
);
CREATE INDEX cast_absences_cast_idx ON cast_absences USING gist (cast_id, period) WHERE lifted_at IS NULL;

CREATE FUNCTION fs_cast_absent(p_cast_id uuid, p_range tstzrange) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM cast_absences
                  WHERE cast_id = p_cast_id AND lifted_at IS NULL AND period && p_range)
$$;

-- ───────────────────────── 5. 受影响订单的店员待办 ─────────────────────────
-- 応援班次取消、班次取消、请假停工时，逐单生成（已约客人必须电话联系改期/改派）。
-- 待办挂在订单的勤務店（bookings.shop_id）上——受入店店员处理本店的单。

CREATE TABLE booking_followup_tasks (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  uuid NOT NULL REFERENCES bookings(id),
  shop_id     uuid NOT NULL REFERENCES shops(id),
  reason      text NOT NULL CHECK (reason IN ('ouen_shift_cancelled', 'shift_cancelled', 'cast_absence')),
  shift_id    uuid REFERENCES shifts(id),
  absence_id  uuid REFERENCES cast_absences(id),
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  closed_by   uuid REFERENCES users(id),
  closed_at   timestamptz,
  close_note  text,
  CHECK ((reason = 'cast_absence') = (absence_id IS NOT NULL)),
  CHECK ((reason = 'cast_absence') = (shift_id IS NULL)),
  CHECK ((closed_at IS NULL) = (closed_by IS NULL))
);
CREATE UNIQUE INDEX booking_followup_tasks_once_idx
  ON booking_followup_tasks (booking_id, reason, coalesce(shift_id, absence_id));
CREATE INDEX booking_followup_tasks_open_idx ON booking_followup_tasks (shop_id, created_at) WHERE closed_at IS NULL;

-- 需要店员联系客人的订单状态（还没结束、客人还在等）
CREATE FUNCTION booking_status_needs_followup(s booking_status) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT s IN ('hold_awaiting_call', 'calling', 'confirmed', 'dispatched')
$$;

-- ───────────────────────── 6. 応援取消审批 ─────────────────────────

CREATE TABLE shift_cancel_requests (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id          uuid NOT NULL REFERENCES shifts(id),
  requested_by      uuid NOT NULL REFERENCES users(id),
  reason            text,
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  host_approved_by  uuid REFERENCES users(id),
  host_approved_at  timestamptz,
  home_approved_by  uuid REFERENCES users(id),
  home_approved_at  timestamptz,
  rejected_by       uuid REFERENCES users(id),
  rejected_at       timestamptz,
  rejected_note     text,
  created_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((status = 'rejected') = (rejected_at IS NOT NULL)),
  CHECK (status <> 'approved' OR (host_approved_at IS NOT NULL AND home_approved_at IS NOT NULL))
);
CREATE UNIQUE INDEX shift_cancel_requests_one_pending_idx ON shift_cancel_requests (shift_id) WHERE status = 'pending';

-- ───────────────────────── 7. 班次守卫（不变量） ─────────────────────────

CREATE FUNCTION shifts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_active boolean := NEW.status IN ('requested', 'confirmed');
  v_host_changed boolean := true;
  v_home_changed boolean := true;
  v_conflict record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- 所属店快照与法人由系统取，调用方不能自填
    SELECT c.home_shop_id, c.corporation_id INTO NEW.home_shop_id, NEW.corporation_id
      FROM casts c WHERE c.id = NEW.cast_id AND c.status = 'active';
    IF NEW.home_shop_id IS NULL THEN
      RAISE EXCEPTION 'cast is not active' USING ERRCODE = 'FS063';
    END IF;
    NEW.cast_response := CASE WHEN NEW.shop_id <> NEW.home_shop_id THEN coalesce(NEW.cast_response, 'pending') END;
    IF NEW.status NOT IN ('requested', 'confirmed') THEN
      RAISE EXCEPTION 'shifts must start as requested or confirmed' USING ERRCODE = 'FS064';
    END IF;
  ELSE
    -- 时间带/店/人不可改：变更＝取消（走审批链、生成待办）+ 重新申请
    IF NEW.cast_id <> OLD.cast_id OR NEW.shop_id <> OLD.shop_id OR NEW.period <> OLD.period
       OR NEW.home_shop_id <> OLD.home_shop_id OR NEW.corporation_id <> OLD.corporation_id THEN
      RAISE EXCEPTION 'shift time/shop/cast cannot change; cancel and request a new shift' USING ERRCODE = 'FS061';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
         (OLD.status = 'requested' AND NEW.status IN ('confirmed', 'rejected', 'cancelled', 'frozen')) OR
         (OLD.status = 'frozen'    AND NEW.status IN ('requested', 'cancelled')) OR
         (OLD.status = 'confirmed' AND NEW.status = 'cancelled')) THEN
      RAISE EXCEPTION 'illegal shift transition % -> %', OLD.status, NEW.status USING ERRCODE = 'FS065';
    END IF;
    -- 已生效的応援班次只能经双店长批准的取消申请取消
    IF OLD.status = 'confirmed' AND NEW.status = 'cancelled' AND OLD.is_ouen
       AND NOT EXISTS (SELECT 1 FROM shift_cancel_requests WHERE shift_id = OLD.id AND status = 'approved') THEN
      RAISE EXCEPTION 'confirmed ouen shift needs an approved cancel request (both managers)' USING ERRCODE = 'FS066';
    END IF;
    v_active := v_active AND OLD.status NOT IN ('requested', 'confirmed');  -- 只有「新变为有效」才重查
    v_host_changed := NEW.host_approved_by IS DISTINCT FROM OLD.host_approved_by
                      OR NEW.host_approved_at IS DISTINCT FROM OLD.host_approved_at;
    v_home_changed := NEW.home_approved_by IS DISTINCT FROM OLD.home_approved_by
                      OR NEW.home_approved_at IS DISTINCT FROM OLD.home_approved_at;
  END IF;

  -- 审批人必须是对应店的店长（所属店侧＝home_shop_id，受入店侧＝shop_id）
  IF v_host_changed AND ((NEW.host_approved_at IS NULL) <> (NEW.host_approved_by IS NULL)
       OR (NEW.host_approved_by IS NOT NULL AND NOT fs_is_shop_manager(NEW.host_approved_by, NEW.shop_id))) THEN
    RAISE EXCEPTION 'host-side approval must be by a manager of the working shop' USING ERRCODE = 'FS067';
  END IF;
  IF v_home_changed AND ((NEW.home_approved_at IS NULL) <> (NEW.home_approved_by IS NULL)
       OR (NEW.home_approved_by IS NOT NULL AND NOT fs_is_shop_manager(NEW.home_approved_by, NEW.home_shop_id))) THEN
    RAISE EXCEPTION 'home-side approval must be by a manager of the home shop' USING ERRCODE = 'FS067';
  END IF;

  IF v_active THEN
    -- 同一人的排班/占位写入排队，下面的检查看到的是已提交的最新数据
    PERFORM fs_lock_cast(NEW.cast_id);
    IF fs_cast_absent(NEW.cast_id, NEW.period) THEN
      RAISE EXCEPTION 'cast is on leave/suspended in that period' USING ERRCODE = 'FS062';
    END IF;
    -- 同日跨店移动缓冲：与他店的有效班次之间至少隔「两店移动缓冲」。直接重叠交给排他约束（23P01）。
    SELECT o.id, s.name INTO v_conflict
      FROM shifts o JOIN shops s ON s.id = o.shop_id
     WHERE o.cast_id = NEW.cast_id AND o.id <> NEW.id AND o.shop_id <> NEW.shop_id
       AND o.status IN ('requested', 'confirmed')
       AND NOT (o.period && NEW.period)
       AND o.period && tstzrange(lower(NEW.period) - fs_travel_buffer(NEW.shop_id, o.shop_id),
                                 upper(NEW.period) + fs_travel_buffer(NEW.shop_id, o.shop_id), '[)')
     LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'cross-shop travel buffer violated (other shift at %)', v_conflict.name USING ERRCODE = 'FS060';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER shifts_guard BEFORE INSERT OR UPDATE ON shifts
  FOR EACH ROW EXECUTE FUNCTION shifts_guard();

-- 班次取消 → 受影响订单逐单生成待办（无论走哪条路径取消，都不会漏）
CREATE FUNCTION shifts_cancel_followups() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO booking_followup_tasks (booking_id, shop_id, reason, shift_id)
  SELECT b.id, b.shop_id, CASE WHEN NEW.is_ouen THEN 'ouen_shift_cancelled' ELSE 'shift_cancelled' END, NEW.id
    FROM bookings b
   WHERE b.cast_id = NEW.cast_id AND b.shop_id = NEW.shop_id
     AND booking_status_needs_followup(b.status)
     AND tstzrange(b.starts_at, b.ends_at, '[)') && NEW.period
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE TRIGGER shifts_cancel_followups AFTER UPDATE OF status ON shifts
  FOR EACH ROW WHEN (OLD.status = 'confirmed' AND NEW.status = 'cancelled')
  EXECUTE FUNCTION shifts_cancel_followups();

-- 请假/停工 → 全店未确认班次冻结 + 受影响订单待办
CREATE FUNCTION cast_absences_apply() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fs_lock_cast(NEW.cast_id);
  UPDATE shifts SET status = 'frozen'
   WHERE cast_id = NEW.cast_id AND status = 'requested' AND period && NEW.period;
  INSERT INTO booking_followup_tasks (booking_id, shop_id, reason, absence_id)
  SELECT b.id, b.shop_id, 'cast_absence', NEW.id
    FROM bookings b
   WHERE b.cast_id = NEW.cast_id AND booking_status_needs_followup(b.status)
     AND tstzrange(b.starts_at, b.ends_at, '[)') && NEW.period
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE TRIGGER cast_absences_apply AFTER INSERT ON cast_absences
  FOR EACH ROW EXECUTE FUNCTION cast_absences_apply();

CREATE FUNCTION cast_absences_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.cast_id <> OLD.cast_id OR NEW.period <> OLD.period OR NEW.kind <> OLD.kind
     OR OLD.lifted_at IS NOT NULL THEN
    RAISE EXCEPTION 'absences are append-only; lift instead of editing' USING ERRCODE = 'FS068';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cast_absences_guard BEFORE UPDATE OR DELETE ON cast_absences
  FOR EACH ROW EXECUTE FUNCTION cast_absences_guard();

-- ───────────────────────── 8. 班次审批函数 ─────────────────────────

-- 店长确认班次。按调用者身份自动判定所代表的一侧（勤務店店长＝受入店侧，所属店店长＝所属店侧）；
-- 所需各侧都确认后班次生效。返回班次的新状态。
CREATE FUNCTION shift_approve(p_shift_id uuid, p_user_id uuid) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  sh shifts%ROWTYPE;
  v_host boolean; v_home boolean;
BEGIN
  SELECT * INTO sh FROM shifts WHERE id = p_shift_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'shift not found' USING ERRCODE = 'FS069'; END IF;
  IF sh.status <> 'requested' THEN
    RAISE EXCEPTION 'shift in status % cannot be approved', sh.status USING ERRCODE = 'FS065';
  END IF;
  v_host := sh.host_approved_at IS NULL AND fs_is_shop_manager(p_user_id, sh.shop_id);
  v_home := sh.is_ouen AND sh.home_approved_at IS NULL AND fs_is_shop_manager(p_user_id, sh.home_shop_id);
  IF NOT (v_host OR v_home) THEN
    RAISE EXCEPTION 'not a manager of a shop whose approval is still pending' USING ERRCODE = 'FS067';
  END IF;
  UPDATE shifts
     SET host_approved_by = CASE WHEN v_host THEN p_user_id ELSE host_approved_by END,
         host_approved_at = CASE WHEN v_host THEN clock_timestamp() ELSE host_approved_at END,
         home_approved_by = CASE WHEN v_home THEN p_user_id ELSE home_approved_by END,
         home_approved_at = CASE WHEN v_home THEN clock_timestamp() ELSE home_approved_at END
   WHERE id = p_shift_id
  RETURNING * INTO sh;
  IF sh.host_approved_at IS NOT NULL AND (NOT sh.is_ouen OR sh.home_approved_at IS NOT NULL) THEN
    UPDATE shifts SET status = 'confirmed' WHERE id = p_shift_id;
    RETURN 'confirmed';
  END IF;
  RETURN 'requested';
END $$;

-- 任一所需侧的店长驳回 → 班次 rejected
CREATE FUNCTION shift_reject(p_shift_id uuid, p_user_id uuid, p_note text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE sh shifts%ROWTYPE;
BEGIN
  SELECT * INTO sh FROM shifts WHERE id = p_shift_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'shift not found' USING ERRCODE = 'FS069'; END IF;
  IF sh.status <> 'requested' THEN
    RAISE EXCEPTION 'shift in status % cannot be rejected', sh.status USING ERRCODE = 'FS065';
  END IF;
  IF NOT (fs_is_shop_manager(p_user_id, sh.shop_id) OR (sh.is_ouen AND fs_is_shop_manager(p_user_id, sh.home_shop_id))) THEN
    RAISE EXCEPTION 'only a manager of the working or home shop can reject' USING ERRCODE = 'FS067';
  END IF;
  UPDATE shifts SET status = 'rejected', rejected_by = p_user_id, rejected_at = clock_timestamp(), rejected_note = p_note
   WHERE id = p_shift_id;
END $$;

-- 女孩本人对応援班次的回应（确认 / 异议）。异议不自动撤班，由两店店长处理。
CREATE FUNCTION shift_cast_respond(p_shift_id uuid, p_cast_id uuid, p_response text, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_response NOT IN ('acknowledged', 'objected') THEN
    RAISE EXCEPTION 'response must be acknowledged or objected' USING ERRCODE = 'FS070';
  END IF;
  UPDATE shifts SET cast_response = p_response, cast_response_note = p_note, cast_responded_at = clock_timestamp()
   WHERE id = p_shift_id AND cast_id = p_cast_id AND is_ouen AND status IN ('requested', 'confirmed');
  IF NOT FOUND THEN RAISE EXCEPTION 'no such ouen shift of this cast' USING ERRCODE = 'FS069'; END IF;
END $$;

-- 取消申请：応援班次需两店店长都批准；普通班次只需本店店长。申请人本身是某侧店长时，该侧视为已批准。
-- 全部批准即生效（班次 cancelled，受影响订单生成待办）。返回申请 id。
CREATE FUNCTION shift_request_cancel(p_shift_id uuid, p_user_id uuid, p_reason text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE sh shifts%ROWTYPE; v_id uuid;
BEGIN
  SELECT * INTO sh FROM shifts WHERE id = p_shift_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'shift not found' USING ERRCODE = 'FS069'; END IF;
  IF sh.status <> 'confirmed' THEN
    RAISE EXCEPTION 'only confirmed shifts go through cancel approval (status %)', sh.status USING ERRCODE = 'FS065';
  END IF;
  INSERT INTO shift_cancel_requests (shift_id, requested_by, reason, home_approved_at)
  VALUES (p_shift_id, p_user_id, p_reason,
          CASE WHEN NOT sh.is_ouen THEN clock_timestamp() END)  -- 普通班次没有所属店侧
  RETURNING id INTO v_id;
  IF fs_is_shop_manager(p_user_id, sh.shop_id) OR (sh.is_ouen AND fs_is_shop_manager(p_user_id, sh.home_shop_id)) THEN
    PERFORM shift_decide_cancel(v_id, p_user_id, true, NULL);
  END IF;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'a cancel request for this shift is already pending' USING ERRCODE = 'FS071';
END $$;

CREATE FUNCTION shift_decide_cancel(p_request_id uuid, p_user_id uuid, p_approve boolean, p_note text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  r shift_cancel_requests%ROWTYPE;
  sh shifts%ROWTYPE;
  v_host boolean; v_home boolean;
BEGIN
  SELECT * INTO r FROM shift_cancel_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR r.status <> 'pending' THEN
    RAISE EXCEPTION 'no pending cancel request' USING ERRCODE = 'FS069';
  END IF;
  SELECT * INTO sh FROM shifts WHERE id = r.shift_id FOR UPDATE;
  v_host := r.host_approved_at IS NULL AND fs_is_shop_manager(p_user_id, sh.shop_id);
  v_home := r.home_approved_at IS NULL AND sh.is_ouen AND fs_is_shop_manager(p_user_id, sh.home_shop_id);
  IF NOT (v_host OR v_home) THEN
    RAISE EXCEPTION 'not a manager of a shop whose decision is still pending' USING ERRCODE = 'FS067';
  END IF;
  IF NOT p_approve THEN
    UPDATE shift_cancel_requests SET status = 'rejected', rejected_by = p_user_id,
           rejected_at = clock_timestamp(), rejected_note = p_note WHERE id = p_request_id;
    RETURN 'rejected';
  END IF;
  UPDATE shift_cancel_requests
     SET host_approved_by = CASE WHEN v_host THEN p_user_id ELSE host_approved_by END,
         host_approved_at = CASE WHEN v_host THEN clock_timestamp() ELSE host_approved_at END,
         home_approved_by = CASE WHEN v_home THEN p_user_id ELSE home_approved_by END,
         home_approved_at = CASE WHEN v_home THEN clock_timestamp() ELSE home_approved_at END
   WHERE id = p_request_id
  RETURNING * INTO r;
  IF r.host_approved_at IS NOT NULL AND r.home_approved_at IS NOT NULL THEN
    UPDATE shift_cancel_requests SET status = 'approved' WHERE id = p_request_id;
    UPDATE shifts SET status = 'cancelled' WHERE id = r.shift_id;  -- 触发器生成受影响订单待办
    RETURN 'approved';
  END IF;
  RETURN 'pending';
END $$;

-- 「待我店确认」：某店店长要处理的班次确认与取消申请（勤務店侧 + 所属店侧）
CREATE VIEW shift_pending_approvals AS
  SELECT 'activate'::text AS action, sh.id AS shift_id, NULL::uuid AS cancel_request_id,
         sh.shop_id AS awaiting_shop_id, 'host'::text AS side, sh.cast_id, sh.shop_id, sh.home_shop_id,
         sh.is_ouen, sh.period, sh.created_at AS requested_at
    FROM shifts sh WHERE sh.status = 'requested' AND sh.host_approved_at IS NULL
  UNION ALL
  SELECT 'activate', sh.id, NULL, sh.home_shop_id, 'home', sh.cast_id, sh.shop_id, sh.home_shop_id,
         sh.is_ouen, sh.period, sh.created_at
    FROM shifts sh WHERE sh.status = 'requested' AND sh.is_ouen AND sh.home_approved_at IS NULL
  UNION ALL
  SELECT 'cancel', sh.id, r.id, sh.shop_id, 'host', sh.cast_id, sh.shop_id, sh.home_shop_id,
         sh.is_ouen, sh.period, r.created_at
    FROM shift_cancel_requests r JOIN shifts sh ON sh.id = r.shift_id
   WHERE r.status = 'pending' AND r.host_approved_at IS NULL
  UNION ALL
  SELECT 'cancel', sh.id, r.id, sh.home_shop_id, 'home', sh.cast_id, sh.shop_id, sh.home_shop_id,
         sh.is_ouen, sh.period, r.created_at
    FROM shift_cancel_requests r JOIN shifts sh ON sh.id = r.shift_id
   WHERE r.status = 'pending' AND r.home_approved_at IS NULL;

-- ───────────────────────── 9. 特別指名料跟人走 ─────────────────────────

CREATE TABLE cast_special_fees (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cast_id         uuid NOT NULL REFERENCES casts(id),
  amount_yen      int NOT NULL CHECK (amount_yen >= 0),
  effective_from  timestamptz NOT NULL,
  note            text,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cast_id, effective_from)
);
-- 改价＝追加一行（新的 effective_from），历史不改不删
CREATE FUNCTION cast_special_fees_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'cast_special_fees is append-only; add a row with a new effective_from' USING ERRCODE = 'P0001'; END $$;
CREATE TRIGGER cast_special_fees_append_only BEFORE UPDATE OR DELETE ON cast_special_fees
  FOR EACH ROW EXECUTE FUNCTION cast_special_fees_append_only();

-- 既有店别价迁为人级价：优先取所属店最新已发布价格簿里的值
INSERT INTO cast_special_fees (cast_id, amount_yen, effective_from, note)
SELECT DISTINCT ON (sc.cast_person_id) sc.cast_person_id, f.amount_yen, b.effective_from, 'migrated from price_book_cast_fees'
  FROM price_book_cast_fees f
  JOIN price_books b ON b.id = f.price_book_id AND b.status = 'published'
  JOIN shop_casts sc ON sc.id = f.shop_cast_id
  JOIN casts c ON c.id = sc.cast_person_id
 ORDER BY sc.cast_person_id, (f.shop_id = c.home_shop_id) DESC, b.effective_from DESC, b.version DESC;

DROP TABLE price_book_cast_fees;

-- 报价快照：指名女孩改为人；记下所用的特別指名料版本
ALTER TABLE price_quotes DISABLE TRIGGER price_quotes_immutable;
ALTER TABLE price_quotes ADD COLUMN cast_id uuid REFERENCES casts(id),
                         ADD COLUMN cast_special_fee_id uuid REFERENCES cast_special_fees(id);
UPDATE price_quotes q SET cast_id = sc.cast_person_id FROM shop_casts sc WHERE sc.id = q.shop_cast_id;
ALTER TABLE price_quotes DROP COLUMN shop_cast_id;  -- 连带删除 (shop_cast_id, shop_id) 外键与 CHECK
ALTER TABLE price_quotes ENABLE TRIGGER price_quotes_immutable;
ALTER TABLE price_quotes
  ADD CONSTRAINT price_quotes_nominated_needs_cast CHECK (nomination_code = 'free' OR cast_id IS NOT NULL),
  ADD CONSTRAINT price_quotes_fee_needs_cast CHECK (cast_special_fee_id IS NULL OR cast_id IS NOT NULL);

-- ───────────────────────── 10. 预约：人 + 勤務店 + 所属店快照 ─────────────────────────

DROP TRIGGER bookings_quote_matches ON bookings;
ALTER TABLE bookings
  ADD COLUMN home_shop_id uuid REFERENCES shops(id);
UPDATE bookings b SET home_shop_id = c.home_shop_id FROM casts c WHERE c.id = b.cast_id;
ALTER TABLE bookings
  DROP COLUMN shop_cast_id,  -- 连带删除指向 shop_casts 的复合外键
  ALTER COLUMN home_shop_id SET NOT NULL,
  ADD COLUMN is_ouen boolean GENERATED ALWAYS AS (shop_id <> home_shop_id) STORED;
COMMENT ON COLUMN bookings.shop_id      IS '勤務店：价格、营收、待办都归这家店';
COMMENT ON COLUMN bookings.home_shop_id IS '建单时女孩所属店的快照（店间分账用；异动后不改写）';
CREATE INDEX bookings_cast_idx ON bookings (cast_id, starts_at);

DROP TABLE shop_casts;

-- 0002/0005 的内核函数按新模型重建（参数名变化须先删）
DROP FUNCTION booking_create_confirmed(uuid, uuid, uuid, timestamptz, timestamptz, booking_channel, text, text, text, uuid, bytea, uuid);
DROP FUNCTION booking_create_hold(uuid, uuid, timestamptz, timestamptz, booking_channel, text, text, text, uuid, bytea, text, uuid);
DROP FUNCTION booking_reschedule(uuid, uuid, timestamptz, timestamptz, uuid, boolean);
DROP FUNCTION booking_expire_due(uuid, tstzrange);

CREATE FUNCTION booking_expire_due(p_cast_id uuid DEFAULT NULL, p_range tstzrange DEFAULT NULL)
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
     AND (p_cast_id IS NULL OR b.cast_id = p_cast_id)
     AND (p_range IS NULL OR b.occupied && p_range);
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('fengsu.actor_id',   coalesce(prev_id, ''),   true);
  PERFORM set_config('fengsu.actor_role', coalesce(prev_role, ''), true);
  PERFORM set_config('fengsu.source',     coalesce(prev_src, ''),  true);
  RETURN n;
END $$;

-- 空档重验（全连锁一本账）：女孩在职、同法人、未请假；服务时段完整落在「本店」已生效的班次内。
-- 她在别店的预约由排他约束挡（按人不分店），别店班次与本店班次之间的移动缓冲由班次守卫保证。
-- 返回建单时的所属店快照。
CREATE FUNCTION booking_check_bookable(p_shop_id uuid, p_cast_id uuid,
                                       p_starts_at timestamptz, p_ends_at timestamptz)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_home uuid;
BEGIN
  IF p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'end must be after start' USING ERRCODE = 'FS010';
  END IF;
  SELECT c.home_shop_id INTO v_home FROM casts c JOIN shops s ON s.corporation_id = c.corporation_id
   WHERE c.id = p_cast_id AND s.id = p_shop_id AND c.status = 'active';
  IF v_home IS NULL THEN
    RAISE EXCEPTION 'cast is not active in this chain' USING ERRCODE = 'FS011';
  END IF;
  PERFORM fs_lock_cast(p_cast_id);
  IF fs_cast_absent(p_cast_id, tstzrange(p_starts_at, p_ends_at, '[)')) THEN
    RAISE EXCEPTION 'cast is on leave/suspended' USING ERRCODE = 'FS019';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM shifts s
                  WHERE s.cast_id = p_cast_id AND s.shop_id = p_shop_id AND s.status = 'confirmed'
                    AND s.period @> tstzrange(p_starts_at, p_ends_at, '[)')) THEN
    RAISE EXCEPTION 'cast has no confirmed shift at this shop covering that time' USING ERRCODE = 'FS012';
  END IF;
  RETURN v_home;
END $$;

CREATE FUNCTION booking_create_hold(
  p_shop_id uuid, p_cast_id uuid, p_starts_at timestamptz, p_ends_at timestamptz,
  p_channel booking_channel, p_phone text, p_customer_name text, p_note text,
  p_price_quote_id uuid, p_guest_token_hash bytea,
  p_idempotency_key text DEFAULT NULL, p_dispatch_area_id uuid DEFAULT NULL)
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
                          guest_token_hash, idempotency_key, price_quote_id)
    VALUES (p_shop_id, p_cast_id, v_home, p_dispatch_area_id, p_channel, 'hold_awaiting_call',
            p_starts_at, p_ends_at, v_pre, v_post, v_occ, v_deadline,
            p_phone, right(p_phone, 4), p_customer_name, p_note,
            p_guest_token_hash, p_idempotency_key, p_price_quote_id)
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

CREATE FUNCTION booking_create_confirmed(
  p_staff_id uuid, p_shop_id uuid, p_cast_id uuid, p_starts_at timestamptz, p_ends_at timestamptz,
  p_channel booking_channel, p_phone text, p_customer_name text, p_note text,
  p_price_quote_id uuid, p_guest_token_hash bytea, p_dispatch_area_id uuid DEFAULT NULL)
RETURNS TABLE (booking_id uuid, booking_no bigint)
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  IF p_channel = 'web' THEN
    RAISE EXCEPTION 'web bookings must go through hold + call-back' USING ERRCODE = 'FS024';
  END IF;
  SELECT * INTO r FROM booking_create_hold(p_shop_id, p_cast_id, p_starts_at, p_ends_at, p_channel,
           p_phone, p_customer_name, p_note, p_price_quote_id, p_guest_token_hash, NULL, p_dispatch_area_id);
  PERFORM booking_claim(r.booking_id, p_staff_id);
  PERFORM booking_confirm(r.booking_id, p_staff_id, true);
  RETURN QUERY SELECT r.booking_id, r.booking_no;
END $$;

-- 改时间/改女孩/改价：同店内（勤務店不变；换店＝取消原单＋在新店建单）
CREATE FUNCTION booking_reschedule(
  p_booking_id uuid, p_new_cast_id uuid, p_new_starts_at timestamptz, p_new_ends_at timestamptz,
  p_new_price_quote_id uuid, p_customer_consented boolean)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  b bookings%ROWTYPE;
  st booking_shop_settings%ROWTYPE;
  v_home uuid; v_occ tstzrange; v_cast uuid;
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
  v_cast := coalesce(p_new_cast_id, b.cast_id);
  v_home := booking_check_bookable(b.shop_id, v_cast, p_new_starts_at, p_new_ends_at);
  IF p_new_starts_at < clock_timestamp() + make_interval(mins => st.min_prep_minutes) THEN
    RAISE EXCEPTION 'start is too soon' USING ERRCODE = 'FS015';
  END IF;
  v_occ := tstzrange(p_new_starts_at - b.pre_buffer, p_new_ends_at + b.post_buffer, '[)');
  PERFORM booking_expire_due(v_cast, v_occ);

  BEGIN
    UPDATE bookings
       SET cast_id = v_cast,
           home_shop_id = CASE WHEN v_cast = b.cast_id THEN b.home_shop_id ELSE v_home END,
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
            'from', jsonb_build_object('cast_id', b.cast_id, 'starts_at', b.starts_at,
                                       'ends_at', b.ends_at, 'price_quote_id', b.price_quote_id),
            'to',   jsonb_build_object('cast_id', v_cast, 'starts_at', p_new_starts_at,
                                       'ends_at', p_new_ends_at, 'price_quote_id', p_new_price_quote_id)));
END $$;

-- 报价快照必须与预约一致（快照的 shop_id = 预约的 shop_id = 勤務店 → 价格跟店走）
CREATE OR REPLACE FUNCTION bookings_quote_matches() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE q price_quotes%ROWTYPE;
BEGIN
  SELECT * INTO q FROM price_quotes WHERE id = NEW.price_quote_id AND shop_id = NEW.shop_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'price quote not found for this shop' USING ERRCODE = 'FS050';
  END IF;
  IF q.start_at <> NEW.starts_at
     OR NEW.ends_at - NEW.starts_at <> make_interval(mins => q.course_minutes + q.extension_minutes)
     OR (q.cast_id IS NOT NULL AND q.cast_id <> NEW.cast_id)
     OR q.dispatch_area_id IS DISTINCT FROM NEW.dispatch_area_id THEN
    RAISE EXCEPTION 'price quote does not match the booking (time/length/cast/area)' USING ERRCODE = 'FS050';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bookings_quote_matches
  BEFORE INSERT OR UPDATE OF price_quote_id, starts_at, ends_at, cast_id, dispatch_area_id ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_quote_matches();

-- ───────────────────────── 11. バック：按本人合同 ─────────────────────────

CREATE TABLE cast_contracts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cast_id         uuid NOT NULL REFERENCES casts(id),
  version         int NOT NULL CHECK (version > 0),
  effective_from  timestamptz NOT NULL,
  note            text,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cast_id, version),
  UNIQUE (cast_id, effective_from)
);

-- 每种计价行（与 price_quotes.lines[].kind 同一套）的报酬口径：比例（万分比）＋每行固定额。
-- 没有规则的行种 = 不计バック。逐行向下取整到円。
CREATE TABLE cast_contract_rules (
  contract_id  uuid NOT NULL REFERENCES cast_contracts(id),
  line_kind    text NOT NULL CHECK (line_kind IN ('course', 'nomination', 'cast_fee', 'time_surcharge', 'option',
                                                  'extension', 'area_fee', 'admission_fee')),
  rate_bp      int NOT NULL DEFAULT 0 CHECK (rate_bp BETWEEN 0 AND 10000),
  fixed_yen    int NOT NULL DEFAULT 0,
  PRIMARY KEY (contract_id, line_kind)
);

-- 合同只追加：改口径＝新版本；已被结算引用的版本连规则也不能再补
CREATE FUNCTION cast_contracts_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only; create a new contract version', TG_TABLE_NAME USING ERRCODE = 'P0001'; END $$;
CREATE TRIGGER cast_contracts_append_only BEFORE UPDATE OR DELETE ON cast_contracts
  FOR EACH ROW EXECUTE FUNCTION cast_contracts_append_only();
CREATE TRIGGER cast_contract_rules_append_only BEFORE UPDATE OR DELETE ON cast_contract_rules
  FOR EACH ROW EXECUTE FUNCTION cast_contracts_append_only();

-- ───────────────────────── 12. 结算台账（营收记勤務店、所属店快照留全） ─────────────────────────

CREATE TABLE booking_settlements (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id       uuid NOT NULL REFERENCES bookings(id),
  entry_kind       text NOT NULL CHECK (entry_kind IN ('accrual', 'reversal')),
  reverses_id      bigint REFERENCES booking_settlements(id),
  business_date    date NOT NULL,          -- 勤務店营业日
  working_shop_id  uuid NOT NULL REFERENCES shops(id),
  home_shop_id     uuid NOT NULL REFERENCES shops(id),
  is_ouen          boolean GENERATED ALWAYS AS (working_shop_id <> home_shop_id) STORED,
  cast_id          uuid NOT NULL REFERENCES casts(id),
  price_quote_id   uuid NOT NULL REFERENCES price_quotes(id),
  revenue_yen      int NOT NULL,           -- 营收（报价快照总额），记勤務店
  contract_id      uuid REFERENCES cast_contracts(id),
  back_yen         int,                    -- NULL = 该女孩当时没有生效合同，待补登后冲正重算
  back_lines       jsonb NOT NULL DEFAULT '[]'::jsonb,
  note             text,
  created_by       uuid REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((entry_kind = 'reversal') = (reverses_id IS NOT NULL)),
  CHECK ((contract_id IS NULL) = (back_yen IS NULL))
);
CREATE UNIQUE INDEX booking_settlements_one_reversal_idx ON booking_settlements (reverses_id) WHERE entry_kind = 'reversal';
CREATE INDEX booking_settlements_working_idx ON booking_settlements (working_shop_id, business_date);
CREATE INDEX booking_settlements_home_idx ON booking_settlements (home_shop_id, business_date);
CREATE INDEX booking_settlements_cast_idx ON booking_settlements (cast_id, business_date);

CREATE TRIGGER booking_settlements_append_only BEFORE UPDATE OR DELETE ON booking_settlements
  FOR EACH ROW EXECUTE FUNCTION cast_contracts_append_only();

CREATE FUNCTION cast_contract_rules_unused() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM booking_settlements WHERE contract_id = NEW.contract_id) THEN
    RAISE EXCEPTION 'contract already used by settlements; create a new version' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cast_contract_rules_unused BEFORE INSERT ON cast_contract_rules
  FOR EACH ROW EXECUTE FUNCTION cast_contract_rules_unused();

-- 按合同对报价行算バック
CREATE FUNCTION fs_compute_back(p_contract_id uuid, p_lines jsonb, OUT back_yen int, OUT back_lines jsonb)
LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(x.back), 0)::int,
         coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'label', x.label, 'amountYen', x.amt,
                                               'rateBp', x.rate_bp, 'fixedYen', x.fixed_yen, 'backYen', x.back)
                            ORDER BY x.ord), '[]'::jsonb)
    FROM (SELECT l.ord, l.e->>'kind' AS kind, l.e->>'label' AS label, (l.e->>'amountYen')::int AS amt,
                 coalesce(r.rate_bp, 0) AS rate_bp, coalesce(r.fixed_yen, 0) AS fixed_yen,
                 CASE WHEN r.contract_id IS NULL THEN 0
                      ELSE floor((l.e->>'amountYen')::numeric * r.rate_bp / 10000)::int + r.fixed_yen END AS back
            FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS l(e, ord)
            LEFT JOIN cast_contract_rules r ON r.contract_id = p_contract_id AND r.line_kind = l.e->>'kind') x
$$;

-- 计提：完了时写一条 accrual（营收→勤務店，所属店取订单上的快照，バック按服务开始时生效的本人合同）。
-- 每单同时只有一条未冲正的计提；冲正后可再次调用重算（如事后补登合同）。只对已完了的单。
CREATE FUNCTION settlement_accrue(p_booking_id uuid) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  b bookings%ROWTYPE; q price_quotes%ROWTYPE; v_cutoff int; v_contract uuid;
  v_back int; v_lines jsonb; v_id bigint;
BEGIN
  SELECT * INTO b FROM bookings WHERE id = p_booking_id FOR UPDATE;  -- 同一单的计提串行
  IF NOT FOUND OR b.status <> 'completed' THEN
    RAISE EXCEPTION 'only completed bookings can be settled' USING ERRCODE = 'FS072';
  END IF;
  IF EXISTS (SELECT 1 FROM booking_settlements a
              WHERE a.booking_id = p_booking_id AND a.entry_kind = 'accrual'
                AND NOT EXISTS (SELECT 1 FROM booking_settlements r WHERE r.reverses_id = a.id)) THEN
    RETURN NULL;  -- 已有有效计提
  END IF;
  SELECT * INTO q FROM price_quotes WHERE id = b.price_quote_id;
  SELECT day_cutoff_hour INTO v_cutoff FROM shops WHERE id = b.shop_id;
  SELECT id INTO v_contract FROM cast_contracts
   WHERE cast_id = b.cast_id AND effective_from <= b.starts_at
   ORDER BY effective_from DESC, version DESC LIMIT 1;
  IF v_contract IS NOT NULL THEN
    SELECT f.back_yen, f.back_lines INTO v_back, v_lines FROM fs_compute_back(v_contract, q.lines) f;
  END IF;
  INSERT INTO booking_settlements (booking_id, entry_kind, business_date, working_shop_id, home_shop_id, cast_id,
                                   price_quote_id, revenue_yen, contract_id, back_yen, back_lines, created_by)
  VALUES (b.id, 'accrual', (fs_business_day_start(b.starts_at, v_cutoff) AT TIME ZONE 'Asia/Tokyo')::date,
          b.shop_id, b.home_shop_id, b.cast_id, q.id, q.total_yen, v_contract, v_back,
          coalesce(v_lines, '[]'::jsonb), fs_actor_id())
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION bookings_settle_on_complete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM settlement_accrue(NEW.id); RETURN NULL; END $$;
CREATE TRIGGER bookings_settle_on_complete AFTER UPDATE OF status ON bookings
  FOR EACH ROW WHEN (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed')
  EXECUTE FUNCTION bookings_settle_on_complete();

-- 冲正：已结算的单不改写，写一条反向分录（金额取负）；需要重算时冲正后再计提
CREATE FUNCTION settlement_reverse(p_settlement_id bigint, p_note text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE s booking_settlements%ROWTYPE; v_id bigint;
BEGIN
  SELECT * INTO s FROM booking_settlements WHERE id = p_settlement_id AND entry_kind = 'accrual';
  IF NOT FOUND THEN RAISE EXCEPTION 'accrual entry not found' USING ERRCODE = 'FS072'; END IF;
  INSERT INTO booking_settlements (booking_id, entry_kind, reverses_id, business_date, working_shop_id, home_shop_id,
                                   cast_id, price_quote_id, revenue_yen, contract_id, back_yen, back_lines, note, created_by)
  VALUES (s.booking_id, 'reversal', s.id, s.business_date, s.working_shop_id, s.home_shop_id, s.cast_id,
          s.price_quote_id, -s.revenue_yen, s.contract_id, -s.back_yen, s.back_lines, p_note, fs_actor_id())
  RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'settlement already reversed' USING ERRCODE = 'FS073';
END $$;

-- ───────────────────────── 13. 报表视图（数据先留全，二期出画面） ─────────────────────────

-- 勤務店日报：营收、バック、件数（冲正以负数抵消），其中応援件数
CREATE VIEW report_shop_daily AS
  SELECT working_shop_id AS shop_id, business_date,
         sum(CASE entry_kind WHEN 'accrual' THEN 1 ELSE -1 END)::int AS bookings,
         sum(CASE WHEN is_ouen THEN CASE entry_kind WHEN 'accrual' THEN 1 ELSE -1 END ELSE 0 END)::int AS ouen_bookings,
         sum(revenue_yen)::bigint AS revenue_yen,
         sum(back_yen)::bigint AS back_yen,
         count(*) FILTER (WHERE back_yen IS NULL)::int AS back_pending
    FROM booking_settlements GROUP BY working_shop_id, business_date;

-- 店间结算矩阵：所属店 × 勤務店（是否真分账由客户拍板，数据先留全）
CREATE VIEW report_inter_shop_matrix AS
  SELECT home_shop_id, working_shop_id, business_date,
         sum(CASE entry_kind WHEN 'accrual' THEN 1 ELSE -1 END)::int AS bookings,
         sum(revenue_yen)::bigint AS revenue_yen,
         sum(back_yen)::bigint AS back_yen
    FROM booking_settlements GROUP BY home_shop_id, working_shop_id, business_date;

-- 応援出勤人次：所属店能查到自己的女孩去了哪家店（按勤務店营业日）
CREATE VIEW report_ouen_attendance AS
  SELECT sh.home_shop_id, sh.shop_id AS working_shop_id,
         (fs_business_day_start(lower(sh.period), s.day_cutoff_hour) AT TIME ZONE 'Asia/Tokyo')::date AS business_date,
         count(*)::int AS shifts, count(DISTINCT sh.cast_id)::int AS casts
    FROM shifts sh JOIN shops s ON s.id = sh.shop_id
   WHERE sh.is_ouen AND sh.status = 'confirmed'
   GROUP BY 1, 2, 3;

-- ───────────────────────── 14. 可用性（全连锁一本账，给时间表用） ─────────────────────────
-- 某女孩在某店、某区间内「没被占用的出勤时间」：
--   本店已生效班次 − 她在全连锁所有店的占用区间（含前后缓冲） − 请假/停工。
-- 她在 A 店被约走的时段，B 店的空档里自动没有（§15.6 ②）。时间表判断某个开始时刻能否约时，
-- 还要把新单自己的前后缓冲算进去：[开始−准备缓冲, 结束＋整理缓冲) 须完全落在空档的并集里、
-- 且 [开始, 结束) 落在本店班次内——最终以 booking_create_hold 的事务内重验为准。
CREATE FUNCTION cast_free_ranges(p_cast_id uuid, p_shop_id uuid, p_range tstzrange) RETURNS tstzmultirange
LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT range_agg(sh.period * p_range) FROM shifts sh
                    WHERE sh.cast_id = p_cast_id AND sh.shop_id = p_shop_id AND sh.status = 'confirmed'
                      AND sh.period && p_range), '{}'::tstzmultirange)
       - coalesce((SELECT range_agg(b.occupied) FROM bookings b
                    WHERE b.cast_id = p_cast_id AND booking_status_occupies(b.status) AND b.occupied && p_range),
                  '{}'::tstzmultirange)
       - coalesce((SELECT range_agg(a.period) FROM cast_absences a
                    WHERE a.cast_id = p_cast_id AND a.lifted_at IS NULL AND a.period && p_range),
                  '{}'::tstzmultirange)
$$;
