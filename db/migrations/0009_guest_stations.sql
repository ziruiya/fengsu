-- =====================================================================
-- 0009_guest_stations.sql — 駅×業種着陆页（计划书 §14.2 长尾结构）
--   * stations：车站（地理数据，不属于某个法人）。试点期为虚构占位数据，客户提供后替换（改数据不改代码）。
--   * shop_stations：店与车站的关联。店舗型＝最寄り駅（walk_minutes 徒歩分）；無店舗型＝派遣可能な駅（walk_minutes 为空）。
--   只有关联了公开店铺的车站才生成页面（禁止空壳页）。
-- =====================================================================

CREATE TABLE stations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  name        text NOT NULL,
  prefecture  text NOT NULL,
  city        text NOT NULL,
  sort        int  NOT NULL DEFAULT 0
);

CREATE TABLE shop_stations (
  shop_id       uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  station_id    uuid NOT NULL REFERENCES stations(id),
  walk_minutes  int CHECK (walk_minutes BETWEEN 0 AND 60),
  sort          int NOT NULL DEFAULT 0,
  PRIMARY KEY (shop_id, station_id)
);
CREATE INDEX shop_stations_station_idx ON shop_stations (station_id);
