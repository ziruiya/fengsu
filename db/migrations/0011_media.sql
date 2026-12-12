-- 0011 照片与媒体（计划书 §9；docs/media.md）
--   复用 0007 的 content_submissions（审核区），不改其约束语义；本迁移只加：
--   1. media_objects：每个存储文件一行（私有母版 / 公开派生图），只追加，删除只记 deleted_at
--   2. 审核结束（驳回/撤回/下架）时，同一事务把该投稿的文件全部标记为已删除——
--      媒体路由只给「未删除 + 投稿 approved」的派生图，所以标记即失效；物理文件随后由应用删除，sweep 兜底
--   错误码：FS110 媒体行不可改/删；FS111 派生图只能挂在已通过的照片投稿上

CREATE TABLE media_objects (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id  uuid NOT NULL REFERENCES content_submissions(id),
  -- original：上传后已转正（rotate）并去掉全部元数据的私有母版；原始上传字节从不落盘
  -- derivative：审核通过时由母版生成的公开 webp
  role           text NOT NULL CHECK (role IN ('original', 'derivative')),
  variant        text NOT NULL CHECK (variant IN ('master', 'w320', 'w640', 'w1280')),
  storage_key    text NOT NULL UNIQUE,
  visibility     text NOT NULL CHECK (visibility IN ('private', 'public')),
  mime           text NOT NULL CHECK (mime IN ('image/jpeg', 'image/webp')),
  bytes          int  NOT NULL CHECK (bytes > 0),
  width          int  NOT NULL CHECK (width > 0),
  height         int  NOT NULL CHECK (height > 0),
  sha256         text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- 上传原图里是否带过 EXIF / GPS（已去除；给审核人的风险提示：拍摄地点可能曾随图外流）
  had_exif       boolean,
  had_gps        boolean,
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at     timestamptz,
  deleted_reason text,
  CHECK ((role = 'original') = (variant = 'master')),
  CHECK ((role = 'original') = (visibility = 'private')),
  CHECK ((role = 'original') = (had_exif IS NOT NULL AND had_gps IS NOT NULL)),
  CHECK ((deleted_at IS NULL) = (deleted_reason IS NULL))
);
CREATE UNIQUE INDEX media_objects_live_variant_idx ON media_objects (submission_id, variant) WHERE deleted_at IS NULL;
CREATE INDEX media_objects_deleted_idx ON media_objects (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE FUNCTION media_objects_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF s.kind <> 'photo' THEN
    RAISE EXCEPTION 'media objects belong to photo submissions only' USING ERRCODE = 'FS111';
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
CREATE TRIGGER media_objects_guard BEFORE INSERT OR UPDATE OR DELETE ON media_objects
  FOR EACH ROW EXECUTE FUNCTION media_objects_guard();

-- 审核结束即失效：驳回/撤回 → 母版作废；下架 → 母版与派生图全部作废
CREATE FUNCTION content_submissions_retire_media() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE media_objects SET deleted_at = clock_timestamp(), deleted_reason = 'submission_' || NEW.status
   WHERE submission_id = NEW.id AND deleted_at IS NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER content_submissions_retire_media AFTER UPDATE OF status ON content_submissions
  FOR EACH ROW WHEN (NEW.status IN ('rejected', 'withdrawn', 'taken_down') AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION content_submissions_retire_media();

-- 公开照片（客人端个人页只读这个视图）：已通过、未下架、派生图未删除
CREATE VIEW public_cast_photos AS
  SELECT s.id AS submission_id, s.cast_id, s.public_key, s.sort, s.reviewed_at,
         s.payload ->> 'caption' AS caption,
         jsonb_object_agg(m.variant, jsonb_build_object('w', m.width, 'h', m.height)) AS variants
    FROM content_submissions s
    JOIN media_objects m ON m.submission_id = s.id AND m.role = 'derivative' AND m.deleted_at IS NULL
   WHERE s.kind = 'photo' AND s.status = 'approved' AND s.public_key IS NOT NULL
   GROUP BY s.id;
