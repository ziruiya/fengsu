-- 0003_pricing.sql — 版本化计价引擎（计划书 §0-3 价格单一数据源、§7.2 计价维度、验收⑨）
--
-- 设计要点：
-- 1. 价格只在「价格簿」(price_books) 里维护：一店一串版本，草稿可改，发布后整本冻结（触发器兜底）。
--    某时刻生效的版本 = 该店已发布、effective_from <= 该时刻 中最新者。改价＝复制成新草稿→修改→发布，不改旧版。
-- 2. 所有明细表都带 shop_id，并用 (id, shop_id) 复合外键挂到价格簿与本店目录（コース/オプション/女孩/エリア），
--    数据库层面保证 A 店的价格簿不可能给 B 店的コース定价。
-- 3. 下单时把计价结果写成不可变快照 price_quotes（行明细 + 总额 + 版本号），之后改价不影响已下的单。
-- 4. 展示价与计价走同一段 TypeScript 计算（src/server/pricing/engine.ts），读同一个版本的价格簿。
--
-- 取代骨架阶段的最小价格表 price_versions / price_items（单一数据源：不保留两套）。

DROP TABLE price_items;
DROP TABLE price_versions;

-- 复合外键需要的唯一键（让明细表能声明「这个女孩/エリア属于本店」）
ALTER TABLE shop_casts ADD CONSTRAINT shop_casts_id_shop_key UNIQUE (id, shop_id);
ALTER TABLE shop_dispatch_areas ADD CONSTRAINT shop_dispatch_areas_id_shop_key UNIQUE (id, shop_id);

-- ───────────────────────── 价格簿（版本头） ─────────────────────────

CREATE TABLE price_books (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id            uuid NOT NULL REFERENCES shops(id),
  version            int NOT NULL CHECK (version > 0),
  effective_from     timestamptz NOT NULL,
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at       timestamptz,
  published_by       uuid REFERENCES users(id),
  note               text,
  -- 入会金：仅当客人申报初回利用时加算（一期无会员，凭申报）
  admission_fee_yen  int NOT NULL DEFAULT 0 CHECK (admission_fee_yen >= 0),
  -- ホテル代等「别途」费用的明示文案（不计入总额，只展示）
  extra_cost_note    text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, version),
  UNIQUE (id, shop_id),
  CHECK ((status = 'published') = (published_at IS NOT NULL))
);
CREATE INDEX price_books_effective_idx ON price_books (shop_id, effective_from DESC, version DESC)
  WHERE status = 'published';

-- コース料金（基本料金，税込円）
CREATE TABLE price_book_courses (
  price_book_id  uuid NOT NULL,
  shop_id        uuid NOT NULL,
  course_id      uuid NOT NULL,
  amount_yen     int NOT NULL CHECK (amount_yen >= 0),
  PRIMARY KEY (price_book_id, course_id),
  FOREIGN KEY (price_book_id, shop_id) REFERENCES price_books(id, shop_id) ON DELETE CASCADE,
  FOREIGN KEY (course_id, shop_id) REFERENCES courses(id, shop_id)
);

-- 指名料。分类按计划书 §7.2 默认四类（free/photo/net/main）施工；
-- §12-4「指名料分类与定价权」客户尚未拍板——此为默认值，定版后只改数据或追加分类，不改计价逻辑。
-- free（フリー）允许负数＝フリー割引。
CREATE TABLE price_book_nominations (
  price_book_id  uuid NOT NULL,
  shop_id        uuid NOT NULL,
  code           text NOT NULL CHECK (code IN ('free', 'photo', 'net', 'main')),
  amount_yen     int NOT NULL,
  PRIMARY KEY (price_book_id, code),
  FOREIGN KEY (price_book_id, shop_id) REFERENCES price_books(id, shop_id) ON DELETE CASCADE,
  CHECK (code = 'free' OR amount_yen >= 0)
);

-- 特別指名料：逐女孩个别价（指名时在指名料之上加算；フリー不加）。以本表为唯一来源。
CREATE TABLE price_book_cast_fees (
  price_book_id  uuid NOT NULL,
  shop_id        uuid NOT NULL,
  shop_cast_id   uuid NOT NULL,
  amount_yen     int NOT NULL CHECK (amount_yen >= 0),
  PRIMARY KEY (price_book_id, shop_cast_id),
  FOREIGN KEY (price_book_id, shop_id) REFERENCES price_books(id, shop_id) ON DELETE CASCADE,
  FOREIGN KEY (shop_cast_id, shop_id) REFERENCES shop_casts(id, shop_id)
);

-- オプション：单项定价；included_from_course_minutes 非空时，コース分钟数 >= 该值则 0 円（コース连动包含）。
CREATE TABLE price_book_options (
  price_book_id                 uuid NOT NULL,
  shop_id                       uuid NOT NULL,
  option_id                     uuid NOT NULL,
  amount_yen                    int NOT NULL CHECK (amount_yen >= 0),
  included_from_course_minutes  int CHECK (included_from_course_minutes > 0),
  PRIMARY KEY (price_book_id, option_id),
  FOREIGN KEY (price_book_id, shop_id) REFERENCES price_books(id, shop_id) ON DELETE CASCADE,
  FOREIGN KEY (option_id, shop_id) REFERENCES options(id, shop_id)
);

-- 延長（预约时选择的延长档，如 15/30 分）
CREATE TABLE price_book_extensions (
  price_book_id  uuid NOT NULL,
  shop_id        uuid NOT NULL,
  minutes        int NOT NULL CHECK (minutes > 0),
  amount_yen     int NOT NULL CHECK (amount_yen >= 0),
  PRIMARY KEY (price_book_id, minutes),
  FOREIGN KEY (price_book_id, shop_id) REFERENCES price_books(id, shop_id) ON DELETE CASCADE
);

-- 时间带加价：按「开始时刻」所在营业日的营业分钟（30 小时制）判定，[from, to) 命中即加算；多条命中全部加算。
-- day_kind：all＝每天 / weekday＝平日 / weekend_holiday＝土日祝（祝日读 public_holidays）。
CREATE TABLE price_book_time_surcharges (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  price_book_id  uuid NOT NULL,
  shop_id        uuid NOT NULL,
  label          text NOT NULL,
  day_kind       text NOT NULL CHECK (day_kind IN ('all', 'weekday', 'weekend_holiday')),
  from_minute    int NOT NULL CHECK (from_minute >= 0),
  to_minute      int NOT NULL CHECK (to_minute <= 30 * 60),
  amount_yen     int NOT NULL CHECK (amount_yen >= 0),
  sort           int NOT NULL DEFAULT 0,
  FOREIGN KEY (price_book_id, shop_id) REFERENCES price_books(id, shop_id) ON DELETE CASCADE,
  CHECK (from_minute < to_minute)
);

-- 交通費・出張費：按派遣エリア的阶梯表（店舗型到店时不选エリア＝不加算）
CREATE TABLE price_book_area_fees (
  price_book_id     uuid NOT NULL,
  shop_id           uuid NOT NULL,
  dispatch_area_id  uuid NOT NULL,
  amount_yen        int NOT NULL CHECK (amount_yen >= 0),
  PRIMARY KEY (price_book_id, dispatch_area_id),
  FOREIGN KEY (price_book_id, shop_id) REFERENCES price_books(id, shop_id) ON DELETE CASCADE,
  FOREIGN KEY (dispatch_area_id, shop_id) REFERENCES shop_dispatch_areas(id, shop_id)
);

-- 祝日表（全国共通，由管理侧维护；营业日日期命中即视为「祝」）
CREATE TABLE public_holidays (
  date  date PRIMARY KEY,
  name  text NOT NULL
);

-- ───────────────────────── 发布后冻结 ─────────────────────────

CREATE FUNCTION price_book_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'published' THEN
      RAISE EXCEPTION 'published price book % cannot be deleted', OLD.id USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  -- UPDATE：已发布的版本头完全冻结；草稿只能原样发布或继续修改，不能改店
  IF OLD.status = 'published' THEN
    RAISE EXCEPTION 'published price book % is immutable', OLD.id USING ERRCODE = 'P0001';
  END IF;
  IF NEW.shop_id <> OLD.shop_id OR NEW.id <> OLD.id THEN
    RAISE EXCEPTION 'price book shop/id cannot change' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER price_books_guard BEFORE UPDATE OR DELETE ON price_books
  FOR EACH ROW EXECUTE FUNCTION price_book_guard();

CREATE FUNCTION price_book_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  book_ids uuid[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    book_ids := ARRAY[NEW.price_book_id];
  ELSIF TG_OP = 'DELETE' THEN
    book_ids := ARRAY[OLD.price_book_id];
  ELSE
    book_ids := ARRAY[OLD.price_book_id, NEW.price_book_id];
  END IF;
  IF EXISTS (SELECT 1 FROM price_books WHERE id = ANY(book_ids) AND status = 'published') THEN
    RAISE EXCEPTION 'items of a published price book are immutable (%)', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['price_book_courses', 'price_book_nominations', 'price_book_cast_fees',
                           'price_book_options', 'price_book_extensions', 'price_book_time_surcharges',
                           'price_book_area_fees']
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION price_book_item_guard()', t || '_guard', t);
  END LOOP;
END $$;

-- ───────────────────────── 价格快照（下单时写入，不可变） ─────────────────────────

CREATE TABLE price_quotes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id             uuid NOT NULL,
  price_book_id       uuid NOT NULL,
  price_book_version  int NOT NULL,
  engine_version      text NOT NULL,
  start_at            timestamptz NOT NULL,   -- 计价用的预约开始时刻（决定生效版本与时间带）
  course_id           uuid NOT NULL,
  course_minutes      int NOT NULL,
  nomination_code     text NOT NULL CHECK (nomination_code IN ('free', 'photo', 'net', 'main')),
  shop_cast_id        uuid,
  option_ids          uuid[] NOT NULL DEFAULT '{}',
  extension_minutes   int NOT NULL DEFAULT 0 CHECK (extension_minutes >= 0),
  dispatch_area_id    uuid,
  first_visit         boolean NOT NULL DEFAULT false,
  lines               jsonb NOT NULL,          -- [{kind, label, refId, amountYen}]，与总额一起冻结
  total_yen           int NOT NULL CHECK (total_yen >= 0),
  created_by          uuid REFERENCES users(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (price_book_id, shop_id) REFERENCES price_books(id, shop_id),
  FOREIGN KEY (shop_id, price_book_version) REFERENCES price_books(shop_id, version),
  FOREIGN KEY (course_id, shop_id) REFERENCES courses(id, shop_id),
  FOREIGN KEY (shop_cast_id, shop_id) REFERENCES shop_casts(id, shop_id),
  FOREIGN KEY (dispatch_area_id, shop_id) REFERENCES shop_dispatch_areas(id, shop_id),
  CHECK (jsonb_typeof(lines) = 'array'),
  CHECK (nomination_code = 'free' OR shop_cast_id IS NOT NULL)
);
CREATE INDEX price_quotes_shop_idx ON price_quotes (shop_id, created_at DESC);

CREATE FUNCTION price_quote_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'price quotes are immutable snapshots' USING ERRCODE = 'P0001';
END $$;

CREATE TRIGGER price_quotes_immutable BEFORE UPDATE OR DELETE ON price_quotes
  FOR EACH ROW EXECUTE FUNCTION price_quote_guard();

-- 快照只能引用已发布的价格簿
CREATE FUNCTION price_quote_book_published() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM price_books WHERE id = NEW.price_book_id AND status = 'published') THEN
    RAISE EXCEPTION 'price quote must reference a published price book' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER price_quotes_book_published BEFORE INSERT ON price_quotes
  FOR EACH ROW EXECUTE FUNCTION price_quote_book_published();
