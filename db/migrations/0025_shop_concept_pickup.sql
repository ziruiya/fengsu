-- 店舗コンセプト文（店舗页コンセプト区、管理端可編集）と女孩のピックアップ（店長推薦枠）。
ALTER TABLE shops
  ADD COLUMN concept    text CHECK (concept IS NULL OR char_length(concept) <= 1000),
  ADD COLUMN concept_zh text CHECK (fs_zh_ok(concept_zh));

ALTER TABLE casts
  ADD COLUMN is_pickup   boolean NOT NULL DEFAULT false,
  ADD COLUMN pickup_sort int     NOT NULL DEFAULT 0;
