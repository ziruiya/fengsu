-- 勤務店直接登记的班次由店员负责，保留实际审批字段的含义。
ALTER TABLE shifts
  ADD COLUMN direct_entry boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT shifts_confirmed_needs_approvals,
  ADD CONSTRAINT shifts_confirmed_needs_approvals
    CHECK (status <> 'confirmed' OR direct_entry
           OR (host_approved_at IS NOT NULL AND (NOT is_ouen OR home_approved_at IS NOT NULL)));

CREATE OR REPLACE FUNCTION shifts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_active boolean := NEW.status IN ('requested', 'confirmed');
  v_host_changed boolean := true;
  v_home_changed boolean := true;
  v_conflict record;
  v_direct boolean := coalesce(current_setting('fengsu.direct_shift_edit', true) = 'on', false)
    AND EXISTS (
      SELECT 1 FROM user_roles r JOIN users u ON u.id = r.user_id
       WHERE r.user_id = fs_actor_id() AND u.active AND r.shop_id = NEW.shop_id
         AND r.role IN ('staff', 'manager')
    );
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.direct_entry AND NOT (v_direct AND NEW.status = 'confirmed'
                                 AND NEW.entered_by IS NOT DISTINCT FROM fs_actor_id()) THEN
      RAISE EXCEPTION 'direct entry requires working shop staff' USING ERRCODE = 'FS064';
    END IF;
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
    -- 只有勤務店直接编辑可以更改已确定班次的时间。
    IF NEW.cast_id <> OLD.cast_id OR NEW.shop_id <> OLD.shop_id
       OR (NEW.period <> OLD.period AND NOT (v_direct AND OLD.status = 'confirmed' AND NEW.status = 'confirmed'))
       OR NEW.direct_entry <> OLD.direct_entry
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
    IF OLD.status = 'confirmed' AND NEW.status = 'cancelled' AND OLD.is_ouen AND NOT v_direct
       AND NOT EXISTS (SELECT 1 FROM shift_cancel_requests WHERE shift_id = OLD.id AND status = 'approved') THEN
      RAISE EXCEPTION 'confirmed ouen shift needs an approved cancel request (both managers)' USING ERRCODE = 'FS066';
    END IF;
    v_active := v_active AND (OLD.status NOT IN ('requested', 'confirmed') OR NEW.period <> OLD.period);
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
