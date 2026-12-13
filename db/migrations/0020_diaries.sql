-- 日记复用掲載審査与媒体失效触发器。review_shop_id 只用于审查权限。
-- 0007 的两条图片 CHECK 没有显式名称，按各自引用的列定位。
DO $$
DECLARE
  key_column text;
  constraint_name text;
BEGIN
  FOREACH key_column IN ARRAY ARRAY['original_key', 'public_key'] LOOP
    SELECT con.conname INTO STRICT constraint_name
      FROM pg_constraint con
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
     WHERE con.conrelid = 'content_submissions'::regclass AND con.contype = 'c'
       AND a.attname = key_column;
    EXECUTE format('ALTER TABLE content_submissions DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE content_submissions
  DROP CONSTRAINT content_submissions_kind_check,
  ADD CONSTRAINT content_submissions_kind_check CHECK (kind IN ('profile', 'photo', 'diary')),
  ADD CONSTRAINT content_submissions_master_check CHECK (
    kind = 'diary' OR ((kind = 'photo') = (original_key IS NOT NULL))
  ),
  ADD CONSTRAINT content_submissions_public_key_check CHECK (
    public_key IS NULL OR (kind IN ('photo', 'diary') AND status = 'approved' AND original_key IS NOT NULL)
  ),
  ADD CONSTRAINT content_submissions_diary_payload_check CHECK (
    kind <> 'diary' OR ((
      jsonb_typeof(payload -> 'title') = 'string' AND length(btrim(payload ->> 'title')) BETWEEN 1 AND 100
      AND jsonb_typeof(payload -> 'body') = 'string' AND length(btrim(payload ->> 'body')) BETWEEN 1 AND 5000
      AND payload ->> 'audience' IN ('public', 'favorites')
    ) IS TRUE)
  );

CREATE INDEX content_submissions_diary_recent_idx ON content_submissions (reviewed_at DESC, id DESC)
  WHERE kind = 'diary' AND status = 'approved';

CREATE OR REPLACE FUNCTION media_objects_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  s record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'media objects are never deleted; set deleted_at' USING ERRCODE = 'FS110';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- 只允许一次性写入删除标记
    IF OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NULL
       OR (to_jsonb(NEW) - 'deleted_at' - 'deleted_reason') <> (to_jsonb(OLD) - 'deleted_at' - 'deleted_reason') THEN
      RAISE EXCEPTION 'media object is immutable except for a one-time delete mark' USING ERRCODE = 'FS110';
    END IF;
    RETURN NEW;
  END IF;
  SELECT kind, status, original_key INTO s FROM content_submissions WHERE id = NEW.submission_id FOR SHARE;
  IF s.kind NOT IN ('photo', 'diary') THEN
    RAISE EXCEPTION 'media objects belong to photo or diary submissions' USING ERRCODE = 'FS111';
  END IF;
  IF NEW.role = 'original' AND (s.status <> 'pending' OR NEW.storage_key IS DISTINCT FROM s.original_key) THEN
    RAISE EXCEPTION 'master must be the pending submission''s original_key' USING ERRCODE = 'FS111';
  END IF;
  IF NEW.role = 'derivative' AND (s.status <> 'approved' OR s.original_key IS NULL) THEN
    RAISE EXCEPTION 'derivatives only for approved submissions with a master (status %)', s.status USING ERRCODE = 'FS111';
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'cannot insert an already deleted media object' USING ERRCODE = 'FS110';
  END IF;
  RETURN NEW;
END $$;
