-- =====================================================================
-- 0007_guest_site.sql — 客人端（计划书 §5.1、§10、§14.1）
--   * 女孩公开资料：三围（未公开项客人端以「-」占位）、店長コメント、アピールコメント
--   * 店铺 SEO 用的稳定 URL 片段：エリア（area_slug）、業種（genre_slug，業種未定时为 NULL → 不生成组合页）
--   * 免登录查询凭证：预约号是连号（可猜），另配 4 位随机「確認番号」（bookings.guest_pin）。
--     客人凭「予約番号（booking_no-guest_pin）＋電話番号下4桁」查询/取消；失败次数按预约号与来源限流。
--   * 客人网页取消的截止（确定单开始前 N 分钟；之后只能电话）
-- =====================================================================

ALTER TABLE casts
  ADD COLUMN bust_cm        int  CHECK (bust_cm  BETWEEN 60 AND 130),
  ADD COLUMN cup            text CHECK (cup ~ '^[A-K]$'),
  ADD COLUMN waist_cm       int  CHECK (waist_cm BETWEEN 40 AND 100),
  ADD COLUMN hip_cm         int  CHECK (hip_cm   BETWEEN 60 AND 130),
  ADD COLUMN shop_comment   text,
  ADD COLUMN appeal_comment text;

ALTER TABLE shops
  ADD COLUMN area_slug  text CHECK (area_slug  ~ '^[a-z0-9-]+$'),
  ADD COLUMN genre_slug text CHECK (genre_slug ~ '^[a-z0-9-]+$');
COMMENT ON COLUMN shops.area_slug  IS 'エリア着陆页 /area/<area_slug>（同值的店聚合为一页）';
COMMENT ON COLUMN shops.genre_slug IS 'エリア×業種着陆页 /area/<area_slug>/<genre_slug>；業種未定为 NULL，不生成空壳页';

ALTER TABLE booking_shop_settings
  ADD COLUMN guest_cancel_cutoff_minutes int NOT NULL DEFAULT 60 CHECK (guest_cancel_cutoff_minutes >= 0);
COMMENT ON COLUMN booking_shop_settings.guest_cancel_cutoff_minutes
  IS '予約確定单：开始前多少分钟之前客人可在网页取消；之后请致电店铺。仮予約不受此限';

-- 4 位随机確認番号。gen_random_uuid() 取自强随机源（v4 的前 8 个十六进制位全随机）。
CREATE FUNCTION fs_random_pin() RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT lpad((((('x' || lpad(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8), 16, '0'))::bit(64)::bigint)
                % 10000))::text, 4, '0')
$$;
ALTER TABLE bookings
  ADD COLUMN guest_pin text NOT NULL DEFAULT fs_random_pin() CHECK (guest_pin ~ '^[0-9]{4}$');
COMMENT ON COLUMN bookings.guest_pin IS '確認番号：与 booking_no 组成客人看到的予約番号（如 1024-7391），防连号枚举';

-- 免登录查询失败记录（限流用；不存电话、不存原始 IP，只存来源的 SHA-256）
CREATE TABLE guest_lookup_failures (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_no  bigint,
  client_key  bytea,
  at          timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX guest_lookup_failures_booking_idx ON guest_lookup_failures (booking_no, at);
CREATE INDEX guest_lookup_failures_client_idx  ON guest_lookup_failures (client_key, at);
