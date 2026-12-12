-- 通用限流记录（安全审查 2026-12-12）：登录失败、客人端网上预约提交。
--   * key 一律存哈希（登录名、IP 都不落明文），bucket 区分用途。
--   * 只用于计数窗口内的次数；超过 2 天的记录由应用在写入时顺手清理。
CREATE TABLE rate_limit_hits (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bucket  text   NOT NULL CHECK (bucket ~ '^[a-z_]{1,40}$'),
  key     bytea  NOT NULL,
  at      timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX rate_limit_hits_lookup_idx ON rate_limit_hits (bucket, key, at);
CREATE INDEX rate_limit_hits_at_idx ON rate_limit_hits (at);
