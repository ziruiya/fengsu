-- 0007_admin_console.sql — 管理端（计划书 §5.2、§7.1 精算、§8 漏拨提醒、§9 审核后发布）
-- 设计稿：docs/admin-console.md
--   1. booking_payments：实收/退款流水，只追加，错了用反向 refund 冲正；精算状态由汇总推导，不另存
--   2. booking_alert_acks：店员漏拨（expired_store_unhandled）提醒店长，店长确认后关闭
--   3. content_submissions：女孩资料/照片的私有审核区；审核通过才公开，驳回必填理由，下架即失效

-- ───────────────────────── 1. 实收记录 ─────────────────────────

CREATE TABLE booking_payments (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id   uuid NOT NULL REFERENCES bookings(id),
  shop_id      uuid NOT NULL REFERENCES shops(id),        -- 勤務店（= bookings.shop_id），营收与收款同店
  kind         text NOT NULL CHECK (kind IN ('receive', 'refund')),
  -- §12-7 收款方式客户未定：一期先分三类
  method       text NOT NULL CHECK (method IN ('cash', 'card', 'other')),
  amount_yen   int  NOT NULL CHECK (amount_yen > 0),
  note         text,
  recorded_by  uuid NOT NULL REFERENCES users(id),
  recorded_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (kind <> 'refund' OR coalesce(btrim(note), '') <> '')
);
CREATE INDEX booking_payments_booking_idx ON booking_payments (booking_id, id);
CREATE INDEX booking_payments_shop_idx ON booking_payments (shop_id, recorded_at);

CREATE FUNCTION booking_payments_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  b record;
  net bigint;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'booking_payments is append-only; record a refund instead' USING ERRCODE = 'FS080';
  END IF;
  SELECT shop_id, status INTO b FROM bookings WHERE id = NEW.booking_id FOR UPDATE;
  IF b.shop_id IS DISTINCT FROM NEW.shop_id THEN
    RAISE EXCEPTION 'payment shop must equal booking shop' USING ERRCODE = 'FS081';
  END IF;
  -- 一期无事前支付：服务开始后（対応中/完了）才收款
  IF b.status NOT IN ('in_service', 'completed') THEN
    RAISE EXCEPTION 'payments only for bookings in service or completed (status %)', b.status USING ERRCODE = 'FS082';
  END IF;
  IF NEW.kind = 'refund' THEN
    SELECT coalesce(sum(CASE kind WHEN 'receive' THEN amount_yen ELSE -amount_yen END), 0) INTO net
      FROM booking_payments WHERE booking_id = NEW.booking_id;
    IF NEW.amount_yen > net THEN
      RAISE EXCEPTION 'refund % exceeds received net %', NEW.amount_yen, net USING ERRCODE = 'FS083';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER booking_payments_guard BEFORE INSERT OR UPDATE OR DELETE ON booking_payments
  FOR EACH ROW EXECUTE FUNCTION booking_payments_guard();

-- 精算状态（推导，不存）：unpaid 未收 / partial 部分收 / paid 已收 / over 过收 / refunded 全额退款
CREATE VIEW booking_payment_summary AS
  SELECT b.id AS booking_id, b.shop_id, q.total_yen,
         coalesce(sum(p.amount_yen) FILTER (WHERE p.kind = 'receive'), 0)::int AS received_yen,
         coalesce(sum(p.amount_yen) FILTER (WHERE p.kind = 'refund'), 0)::int  AS refunded_yen,
         (coalesce(sum(p.amount_yen) FILTER (WHERE p.kind = 'receive'), 0)
          - coalesce(sum(p.amount_yen) FILTER (WHERE p.kind = 'refund'), 0))::int AS net_yen,
         CASE
           WHEN count(p.id) = 0 THEN 'unpaid'
           WHEN coalesce(sum(p.amount_yen) FILTER (WHERE p.kind = 'refund'), 0) > 0
                AND coalesce(sum(CASE p.kind WHEN 'receive' THEN p.amount_yen ELSE -p.amount_yen END), 0) = 0 THEN 'refunded'
           WHEN sum(CASE p.kind WHEN 'receive' THEN p.amount_yen ELSE -p.amount_yen END) < q.total_yen THEN 'partial'
           WHEN sum(CASE p.kind WHEN 'receive' THEN p.amount_yen ELSE -p.amount_yen END) = q.total_yen THEN 'paid'
           ELSE 'over'
         END AS state
    FROM bookings b
    JOIN price_quotes q ON q.id = b.price_quote_id
    LEFT JOIN booking_payments p ON p.booking_id = b.id
   GROUP BY b.id, b.shop_id, q.total_yen;

-- ───────────────────────── 2. 漏拨提醒的确认 ─────────────────────────

CREATE TABLE booking_alert_acks (
  booking_id  uuid PRIMARY KEY REFERENCES bookings(id),
  acked_by    uuid NOT NULL REFERENCES users(id),
  acked_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  note        text
);

-- ───────────────────────── 3. 资料/照片审核区 ─────────────────────────

CREATE TABLE content_submissions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cast_id          uuid NOT NULL REFERENCES casts(id),
  -- 审核归属店：提交时女孩的所属店（快照）。资料归人、全连锁一份，由所属店店长审核
  review_shop_id   uuid NOT NULL REFERENCES shops(id),
  kind             text NOT NULL CHECK (kind IN ('profile', 'photo')),
  -- profile：要改的公开资料字段新值；photo：{caption?}
  payload          jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- photo：私有原图的存储键（绝不直出）；公开派生图（去 EXIF/GPS、压缩）只在通过时生成
  original_key     text,
  public_key       text UNIQUE,
  status           text NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn', 'taken_down')),
  submitted_by     uuid NOT NULL REFERENCES users(id),
  submitted_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- 发布同意（§9：记录发布同意、审核人、时间）
  consent_at       timestamptz NOT NULL,
  reviewed_by      uuid REFERENCES users(id),
  reviewed_at      timestamptz,
  reject_reason    text,
  taken_down_by    uuid REFERENCES users(id),
  taken_down_at    timestamptz,
  taken_down_reason text,
  sort             int NOT NULL DEFAULT 0,
  CHECK (jsonb_typeof(payload) = 'object'),
  CHECK ((kind = 'photo') = (original_key IS NOT NULL)),
  CHECK (status <> 'rejected' OR coalesce(btrim(reject_reason), '') <> ''),
  CHECK ((status IN ('approved', 'rejected', 'taken_down')) = (reviewed_at IS NOT NULL)),
  CHECK (status <> 'taken_down' OR coalesce(btrim(taken_down_reason), '') <> ''),
  CHECK (public_key IS NULL OR (kind = 'photo' AND status = 'approved'))
);
CREATE INDEX content_submissions_queue_idx ON content_submissions (review_shop_id, submitted_at) WHERE status = 'pending';
CREATE INDEX content_submissions_cast_idx ON content_submissions (cast_id, submitted_at DESC);
-- 同一女孩同时只留一份待审资料（新的覆盖旧的：旧的先撤回）
CREATE UNIQUE INDEX content_submissions_one_pending_profile_idx
  ON content_submissions (cast_id) WHERE kind = 'profile' AND status = 'pending';

-- 状态只能单向前进：pending → approved/rejected/withdrawn；approved → taken_down
CREATE FUNCTION content_submissions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'content submissions are never deleted' USING ERRCODE = 'FS090';
  END IF;
  IF NEW.id <> OLD.id OR NEW.cast_id <> OLD.cast_id OR NEW.kind <> OLD.kind OR NEW.payload <> OLD.payload
     OR NEW.original_key IS DISTINCT FROM OLD.original_key OR NEW.review_shop_id <> OLD.review_shop_id THEN
    RAISE EXCEPTION 'submission content is immutable' USING ERRCODE = 'FS090';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'pending'  AND NEW.status IN ('approved', 'rejected', 'withdrawn')) OR
       (OLD.status = 'approved' AND NEW.status = 'taken_down')) THEN
    RAISE EXCEPTION 'illegal submission transition % -> %', OLD.status, NEW.status USING ERRCODE = 'FS091';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER content_submissions_guard BEFORE UPDATE OR DELETE ON content_submissions
  FOR EACH ROW EXECUTE FUNCTION content_submissions_guard();
