-- 业务数据的中文版本（主人 2026-12-12：全站中日双语）。规则见 docs/i18n.md 第 6 节。
--   * 每个对客/对女孩显示的文本列旁加一个 <列>_zh。NULL＝没有中文，显示时回退日文。
--   * 空串一律不许（CHECK），避免「有中文但是空白」显示成空。
--   * 名字（艺名、法人实名）、电话、URL 片段不翻译。
--   * 价格快照（price_quotes.lines）由计价引擎在下单时同时写入 labelZh；旧快照没有则回退 label。

CREATE FUNCTION fs_zh_ok(v text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$ SELECT v IS NULL OR btrim(v) <> '' $$;

-- 显示用：按语言取文本，中文为空回退日文。SQL 里直接用：fs_l10n(s.name, s.name_zh, $lang)
CREATE FUNCTION fs_l10n(ja text, zh text, lang text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN lang = 'zh' THEN coalesce(zh, ja) ELSE ja END
$$;

ALTER TABLE corporations ADD COLUMN name_zh text CHECK (fs_zh_ok(name_zh));

ALTER TABLE shops
  ADD COLUMN name_zh           text CHECK (fs_zh_ok(name_zh)),
  ADD COLUMN genre_zh          text CHECK (fs_zh_ok(genre_zh)),
  ADD COLUMN prefecture_zh     text CHECK (fs_zh_ok(prefecture_zh)),
  ADD COLUMN city_zh           text CHECK (fs_zh_ok(city_zh)),
  ADD COLUMN area_label_zh     text CHECK (fs_zh_ok(area_label_zh)),
  ADD COLUMN public_address_zh text CHECK (fs_zh_ok(public_address_zh));

ALTER TABLE shop_dispatch_areas ADD COLUMN name_zh text CHECK (fs_zh_ok(name_zh));
ALTER TABLE courses             ADD COLUMN name_zh text CHECK (fs_zh_ok(name_zh));
ALTER TABLE options             ADD COLUMN name_zh text CHECK (fs_zh_ok(name_zh));
ALTER TABLE stations            ADD COLUMN name_zh text CHECK (fs_zh_ok(name_zh)),
                                ADD COLUMN prefecture_zh text CHECK (fs_zh_ok(prefecture_zh)),
                                ADD COLUMN city_zh text CHECK (fs_zh_ok(city_zh));
ALTER TABLE public_holidays     ADD COLUMN name_zh text CHECK (fs_zh_ok(name_zh));

ALTER TABLE casts
  ADD COLUMN catch_copy_zh     text CHECK (fs_zh_ok(catch_copy_zh)),
  ADD COLUMN shop_comment_zh   text CHECK (fs_zh_ok(shop_comment_zh)),
  ADD COLUMN appeal_comment_zh text CHECK (fs_zh_ok(appeal_comment_zh));

-- 价格簿：发布后整本冻结（0003 触发器）。新增的列同样受冻结保护——草稿里填，发布后不能改。
ALTER TABLE price_books                ADD COLUMN extra_cost_note_zh text CHECK (fs_zh_ok(extra_cost_note_zh));
ALTER TABLE price_book_time_surcharges ADD COLUMN label_zh text CHECK (fs_zh_ok(label_zh));

-- バック明细的行也带上中文名（从快照行的 labelZh 抄过来；旧快照没有则为 null）
CREATE OR REPLACE FUNCTION fs_compute_back(p_contract_id uuid, p_lines jsonb, OUT back_yen int, OUT back_lines jsonb)
LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(x.back), 0)::int,
         coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                    'kind', x.kind, 'label', x.label, 'labelZh', x.label_zh, 'amountYen', x.amt,
                    'rateBp', x.rate_bp, 'fixedYen', x.fixed_yen, 'backYen', x.back))
                  ORDER BY x.ord), '[]'::jsonb)
    FROM (SELECT l.ord, l.e->>'kind' AS kind, l.e->>'label' AS label, l.e->>'labelZh' AS label_zh,
                 (l.e->>'amountYen')::int AS amt,
                 coalesce(r.rate_bp, 0) AS rate_bp, coalesce(r.fixed_yen, 0) AS fixed_yen,
                 CASE WHEN r.contract_id IS NULL THEN 0
                      ELSE floor((l.e->>'amountYen')::numeric * r.rate_bp / 10000)::int + r.fixed_yen END AS back
            FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS l(e, ord)
            LEFT JOIN cast_contract_rules r ON r.contract_id = p_contract_id AND r.line_kind = l.e->>'kind') x
$$;
