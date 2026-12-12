-- 0015 数据治理（计划书 §10「个人信息留存与删除期限可配置」；docs/operations.md）
--   1. data_retention_policies：每个法人的保存期限（没有行就用默认值）
--   2. 客人个人信息匿名化：结束超过保存期限的订单，电话/姓名/备注抹掉、免登录凭证作废；
--      订单本身（时间、店、女孩、价格快照、状态、结算）保留，报表与账目不受影响
--   3. 过期的技术性记录清理：查询失败记录、限流记录、过期会话、超期审计日志
--   全部由 retention_run(now) 一次跑完（scripts/ops/retention.ts，建议每天一次），结果写一条审计。

CREATE TABLE data_retention_policies (
  corporation_id       uuid PRIMARY KEY REFERENCES corporations(id),
  -- 订单结束（实际结束或预定结束）后多少天抹掉客人电话/姓名/备注。默认 365 天〔待客户拍板，§12〕
  guest_pii_days       int NOT NULL DEFAULT 365 CHECK (guest_pii_days BETWEEN 30 AND 3650),
  -- 审计日志保存天数（含号码查看、导出、审核留痕）。默认 3 年
  audit_log_days       int NOT NULL DEFAULT 1095 CHECK (audit_log_days BETWEEN 365 AND 3650),
  -- 免登录查询失败记录（限流用）保存天数
  lookup_failure_days  int NOT NULL DEFAULT 30 CHECK (lookup_failure_days BETWEEN 1 AND 365),
  updated_by           uuid REFERENCES users(id),
  updated_at           timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- 法人没有自己的行时用这些值（与上面的列默认值一致）
CREATE VIEW effective_retention_policies AS
  SELECT c.id AS corporation_id,
         coalesce(p.guest_pii_days, 365)      AS guest_pii_days,
         coalesce(p.audit_log_days, 1095)     AS audit_log_days,
         coalesce(p.lookup_failure_days, 30)  AS lookup_failure_days,
         p.updated_by, p.updated_at
    FROM corporations c LEFT JOIN data_retention_policies p ON p.corporation_id = c.id;

ALTER TABLE bookings ADD COLUMN pii_anonymized_at timestamptz;
CREATE INDEX bookings_pii_pending_idx ON bookings (ends_at) WHERE pii_anonymized_at IS NULL;

-- 抹掉一批到期订单的客人信息。还在进行中的订单（仮予約〜対応中）永远不动。
-- 电话改成固定的 0000000000（保持 CHECK 成立），下 4 位随之变成 0000；免登录凭证与確認番号换成新的随机值，
-- 原来的予約番号＋下 4 位从此查不到。
CREATE FUNCTION retention_anonymize_bookings(p_now timestamptz, p_limit int) RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
  v_ids uuid[];
BEGIN
  SELECT array_agg(id) INTO v_ids FROM (
    SELECT b.id
      FROM bookings b
      JOIN shops s ON s.id = b.shop_id
      JOIN effective_retention_policies p ON p.corporation_id = s.corporation_id
     WHERE b.pii_anonymized_at IS NULL
       AND b.status NOT IN ('hold_awaiting_call', 'calling', 'confirmed', 'dispatched', 'in_service')
       AND coalesce(b.actual_end_at, b.ends_at) < p_now - make_interval(days => p.guest_pii_days)
     ORDER BY b.ends_at
     LIMIT p_limit
     FOR UPDATE OF b SKIP LOCKED
  ) due;
  IF v_ids IS NULL THEN
    RETURN 0;
  END IF;

  PERFORM fs_set_actor(NULL, 'system', 'system');
  UPDATE bookings
     SET customer_phone = '0000000000', customer_phone_last4 = '0000',
         customer_name = NULL, customer_note = NULL, idempotency_key = NULL,
         guest_token_hash = sha256(convert_to(gen_random_uuid()::text, 'UTF8')),
         guest_pin = fs_random_pin(),
         pii_anonymized_at = p_now
   WHERE id = ANY (v_ids);
  -- 店员/女孩写的自由备注可能提到客人：一并清空（结构化字段如结果、理由分类保留）
  UPDATE booking_call_attempts  SET note = NULL       WHERE booking_id = ANY (v_ids) AND note IS NOT NULL;
  UPDATE booking_alert_acks     SET note = NULL       WHERE booking_id = ANY (v_ids) AND note IS NOT NULL;
  UPDATE booking_followup_tasks SET close_note = NULL WHERE booking_id = ANY (v_ids) AND close_note IS NOT NULL;
  UPDATE cast_task_declines     SET note = NULL       WHERE booking_id = ANY (v_ids) AND note IS NOT NULL;
  UPDATE audit_logs SET detail = '{}'::jsonb
   WHERE target_type = 'booking' AND target_id = ANY (SELECT unnest(v_ids)::text) AND detail <> '{}'::jsonb;
  RETURN cardinality(v_ids);
END $$;

-- 一次完整的保存期限处理；返回各项件数并写一条审计（不含任何个人信息）
CREATE FUNCTION retention_run(p_now timestamptz DEFAULT clock_timestamp(), p_batch int DEFAULT 500) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_n int;
  v_bookings int := 0;
  v_lookups int;
  v_rate int;
  v_sessions int;
  v_audit int;
  v_result jsonb;
BEGIN
  LOOP
    v_n := retention_anonymize_bookings(p_now, p_batch);
    v_bookings := v_bookings + v_n;
    EXIT WHEN v_n < p_batch;
  END LOOP;

  -- 查询失败记录只有预约号与来源哈希，按最长的法人设置清理（单法人运营时就是该法人的设置）
  DELETE FROM guest_lookup_failures
   WHERE at < p_now - make_interval(days => (SELECT coalesce(max(lookup_failure_days), 30) FROM effective_retention_policies));
  GET DIAGNOSTICS v_lookups = ROW_COUNT;
  DELETE FROM rate_limit_hits WHERE at < p_now - interval '2 days';
  GET DIAGNOSTICS v_rate = ROW_COUNT;
  DELETE FROM sessions WHERE expires_at < p_now - interval '1 day';
  GET DIAGNOSTICS v_sessions = ROW_COUNT;
  -- 审计日志：按操作者所属法人的设置；系统写的（无操作者）按最长设置
  DELETE FROM audit_logs a
   WHERE a.at < p_now - make_interval(days => coalesce(
           (SELECT p.audit_log_days FROM users u JOIN effective_retention_policies p ON p.corporation_id = u.corporation_id
             WHERE u.id = a.actor_user_id),
           (SELECT max(audit_log_days) FROM effective_retention_policies), 1095));
  GET DIAGNOSTICS v_audit = ROW_COUNT;

  v_result := jsonb_build_object('bookings_anonymized', v_bookings, 'lookup_failures_deleted', v_lookups,
                                 'rate_limit_hits_deleted', v_rate, 'sessions_deleted', v_sessions,
                                 'audit_logs_deleted', v_audit, 'as_of', p_now);
  INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, detail)
  VALUES (NULL, 'retention.run', 'system', 'retention', v_result);
  RETURN v_result;
END $$;
