-- 0012_price_admin.sql — 管理端价格维护画面所需的约束（计划书 §0-3 单一数据源、§7.2、admin-console.md §9）
--
-- 1. 每店同一时刻最多一份草稿：多人同时改价不会各改各的、最后互相覆盖。
-- 2. 「撤回预约发布」：已发布但尚未生效（effective_from 在未来）且没有任何报价引用的版本可以撤回，
--    用于纠正排期错误（否则一份写错的未来版本到点就会生效，且因为整本冻结无法修正）。
--    撤回后保留原行（status = 'withdrawn'），不删历史；撤回版本永不参与生效计算。
-- 3. 版本生效时刻单调：新发布版本的 effective_from 不得早于该店现存任何已发布版本的 effective_from。
--    这样「版本号越大越新」与「越晚生效」一致，不会出现旧排期到点覆盖掉新修正的情况。

CREATE UNIQUE INDEX price_books_one_draft_per_shop ON price_books (shop_id) WHERE status = 'draft';

ALTER TABLE price_books
  ADD COLUMN withdrawn_at timestamptz,
  ADD COLUMN withdrawn_by uuid REFERENCES users(id),
  DROP CONSTRAINT price_books_status_check,
  DROP CONSTRAINT price_books_check,
  ADD CONSTRAINT price_books_status_check CHECK (status IN ('draft', 'published', 'withdrawn')),
  ADD CONSTRAINT price_books_published_at_check CHECK ((status = 'draft') = (published_at IS NULL)),
  ADD CONSTRAINT price_books_withdrawn_at_check CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL));

CREATE OR REPLACE FUNCTION price_book_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'price book % (%) cannot be deleted', OLD.id, OLD.status USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.shop_id <> OLD.shop_id OR NEW.id <> OLD.id OR NEW.version <> OLD.version THEN
    RAISE EXCEPTION 'price book shop/id/version cannot change' USING ERRCODE = 'P0001';
  END IF;

  IF OLD.status = 'draft' THEN
    IF NEW.status = 'published' THEN
      IF EXISTS (SELECT 1 FROM price_books
                  WHERE shop_id = NEW.shop_id AND status = 'published' AND id <> NEW.id
                    AND effective_from > NEW.effective_from) THEN
        RAISE EXCEPTION 'effective_from must not be earlier than an existing published version'
          USING ERRCODE = 'P0002';
      END IF;
    ELSIF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'a draft can only be published' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'published' AND NEW.status = 'withdrawn' THEN
    -- 只改状态与撤回人/时刻，其余列必须原样
    IF (NEW.effective_from, NEW.published_at, NEW.published_by, NEW.note, NEW.admission_fee_yen, NEW.extra_cost_note)
       IS DISTINCT FROM
       (OLD.effective_from, OLD.published_at, OLD.published_by, OLD.note, OLD.admission_fee_yen, OLD.extra_cost_note) THEN
      RAISE EXCEPTION 'withdrawing must not change other columns' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.effective_from <= now() THEN
      RAISE EXCEPTION 'price book % is already in effect and cannot be withdrawn', OLD.id USING ERRCODE = 'P0003';
    END IF;
    IF EXISTS (SELECT 1 FROM price_quotes WHERE price_book_id = OLD.id) THEN
      RAISE EXCEPTION 'price book % is referenced by quotes', OLD.id USING ERRCODE = 'P0003';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'price book % (%) is immutable', OLD.id, OLD.status USING ERRCODE = 'P0001';
END $$;

-- 明细：只有草稿可增删改（已发布与已撤回都冻结）
CREATE OR REPLACE FUNCTION price_book_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF EXISTS (SELECT 1 FROM price_books WHERE id = ANY(book_ids) AND status <> 'draft') THEN
    RAISE EXCEPTION 'items of a non-draft price book are immutable (%)', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
