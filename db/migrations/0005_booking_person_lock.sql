-- 0005_booking_person_lock.sql — 同一人的占位写入串行化，消除并发死锁
-- 背景：排他约束在两个事务同时插入互相冲突的行时，双方会互等对方提交，
-- PostgreSQL 判定死锁（40P01）后中止其一（CI 实测 20 并发时出现）。结果虽仍只成一单，
-- 但失败方拿到的是死锁错误而非 slot_taken，且每次死锁检测要等 deadlock_timeout。
-- 处理：建单/改期在重验空档时先取「该人」的事务级 advisory 锁（在清过期占位与写入之前），
-- 同一人的写入排队执行；后到者在先到者提交后再检查，干净地得到 slot_taken。
-- 不同的人互不影响；排他约束仍是最终兜底。

CREATE FUNCTION fs_lock_cast_person(p_cast_person_id uuid) RETURNS void
LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('fengsu.cast_person:' || p_cast_person_id::text, 0))
$$;

CREATE OR REPLACE FUNCTION booking_check_bookable(p_shop_id uuid, p_shop_cast_id uuid,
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
  -- 同一人的占位写入排队（跨店同一人也排同一队）
  PERFORM fs_lock_cast_person(v_person);
  -- 有出勤 ≠ 可预约；但服务时段必须完整落在本店已确认的出勤内
  IF NOT EXISTS (SELECT 1 FROM shifts s
                  WHERE s.shop_cast_id = p_shop_cast_id AND s.shop_id = p_shop_id
                    AND s.status = 'confirmed'
                    AND s.period @> tstzrange(p_starts_at, p_ends_at, '[)')) THEN
    RAISE EXCEPTION 'cast has no confirmed shift covering that time' USING ERRCODE = 'FS012';
  END IF;
  RETURN v_person;
END $$;
