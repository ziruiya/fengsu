-- 视频复用现有投稿状态、审核权限与媒体作废事务。
ALTER TABLE content_submissions DROP CONSTRAINT content_submissions_kind_check;
-- 0020 已把跨列 CHECK 换成显式名（master_check / public_key_check）；此处按名直删
-- + 循环兜底删同定义残留（STRICT 单行查询在 0020 改定义后会命中多行，不可用）。
ALTER TABLE content_submissions DROP CONSTRAINT IF EXISTS content_submissions_master_check;
ALTER TABLE content_submissions DROP CONSTRAINT IF EXISTS content_submissions_public_key_check;
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT conname FROM pg_constraint
   WHERE conrelid = 'content_submissions'::regclass AND contype = 'c'
     AND (pg_get_constraintdef(oid) LIKE '%kind%photo%original_key%'
       OR pg_get_constraintdef(oid) LIKE '%public_key%kind%photo%approved%')
  LOOP
    EXECUTE format('ALTER TABLE content_submissions DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE content_submissions
  ADD CONSTRAINT content_submissions_kind_check CHECK (kind IN ('profile', 'photo', 'diary', 'video')),
  ADD CONSTRAINT content_submissions_original_key_check CHECK (
    kind = 'diary' OR ((kind IN ('photo', 'video')) = (original_key IS NOT NULL))
  ),
  ADD CONSTRAINT content_submissions_public_key_check CHECK (
    public_key IS NULL OR (kind IN ('photo', 'diary', 'video') AND status = 'approved'
      AND (kind = 'video' OR original_key IS NOT NULL))
  );

ALTER TABLE media_objects
  DROP CONSTRAINT media_objects_mime_check,
  ADD COLUMN had_metadata boolean,
  ADD COLUMN duration_ms int,
  ADD CONSTRAINT media_objects_video_check CHECK (
    (mime IN ('image/jpeg', 'image/webp') AND had_metadata IS NULL AND duration_ms IS NULL)
    OR (mime IN ('video/mp4', 'video/webm') AND role = 'original'
        AND had_metadata IS NOT NULL AND duration_ms IS NOT NULL AND duration_ms > 0)
  );

CREATE OR REPLACE FUNCTION media_objects_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  s record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'media objects are never deleted; set deleted_at' USING ERRCODE = 'FS110';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NULL
       OR (to_jsonb(NEW) - 'deleted_at' - 'deleted_reason') <> (to_jsonb(OLD) - 'deleted_at' - 'deleted_reason') THEN
      RAISE EXCEPTION 'media object is immutable except for a one-time delete mark' USING ERRCODE = 'FS110';
    END IF;
    RETURN NEW;
  END IF;
  SELECT kind, status, original_key INTO s FROM content_submissions WHERE id = NEW.submission_id FOR SHARE;
  IF NOT (s.kind IN ('photo', 'diary') AND NEW.mime IN ('image/jpeg', 'image/webp')
          OR s.kind = 'video' AND NEW.mime IN ('video/mp4', 'video/webm')) THEN
    RAISE EXCEPTION 'media MIME does not match submission kind' USING ERRCODE = 'FS111';
  END IF;
  IF NEW.role = 'original' AND (s.status <> 'pending' OR NEW.storage_key <> s.original_key) THEN
    RAISE EXCEPTION 'master must be the pending submission''s original_key' USING ERRCODE = 'FS111';
  END IF;
  IF NEW.role = 'derivative' AND s.status <> 'approved' THEN
    RAISE EXCEPTION 'derivatives only for approved photos (status %)', s.status USING ERRCODE = 'FS111';
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'cannot insert an already deleted media object' USING ERRCODE = 'FS110';
  END IF;
  RETURN NEW;
END $$;
