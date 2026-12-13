CREATE TABLE play_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corporation_id uuid NOT NULL REFERENCES corporations(id) ON DELETE CASCADE,
  name           text NOT NULL CHECK (btrim(name) <> ''),
  name_zh        text CHECK (btrim(name_zh) <> ''),
  sort           int NOT NULL DEFAULT 0,
  active         boolean NOT NULL DEFAULT true,
  UNIQUE (corporation_id, name)
);

CREATE TABLE cast_play_items (
  cast_id      uuid NOT NULL REFERENCES casts(id) ON DELETE CASCADE,
  play_item_id uuid NOT NULL REFERENCES play_items(id) ON DELETE CASCADE,
  available    boolean NOT NULL DEFAULT false,
  price_yen    int CHECK (price_yen >= 0),
  PRIMARY KEY (cast_id, play_item_id)
);

ALTER TABLE options ADD COLUMN play_item_id uuid REFERENCES play_items(id);

INSERT INTO play_items (corporation_id, name, name_zh, sort)
SELECT c.id, seed.name, seed.name_zh, seed.sort
FROM corporations c CROSS JOIN (VALUES
  ('電マ', '电动按摩棒', 10),
  ('ウーマナイザー', '吸吮器', 20),
  ('コスプレ', '角色扮演', 30),
  ('オナニー鑑賞', '自慰观赏', 40),
  ('ローター', '跳蛋', 50),
  ('パンスト破り', '撕丝袜', 60),
  ('ノーパン強制', '强制不穿内裤', 70),
  ('バイブ', '振动棒', 80),
  ('撮影（身体のみ）', '拍摄（仅身体）', 90),
  ('飛びっ子', '遥控跳蛋', 100),
  ('聖水（鑑賞のみ）', '圣水（仅观赏）', 110),
  ('即ＡＶ監督（顔撮影ＯＫ動画撮影）', '即兴AV导演（可拍脸可录像）', 120),
  ('即プレイ', '即兴プレイ', 130),
  ('イラマチオ', '深喉', 140),
  ('アイマスク', '眼罩', 150),
  ('即尺', '即兴口交', 160),
  ('顔射', '颜射', 170),
  ('飲精（ごっくん）', '吞精', 180),
  ('ＡＦ（アナルファック）', '肛交', 190)
) AS seed(name, name_zh, sort)
ON CONFLICT (corporation_id, name) DO NOTHING;

UPDATE options o
SET play_item_id = p.id
FROM shops s JOIN play_items p ON p.corporation_id = s.corporation_id
WHERE o.shop_id = s.id AND o.name = p.name AND o.play_item_id IS NULL;
