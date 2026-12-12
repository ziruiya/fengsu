-- 0001_init.sql — 三端骨架的基础表
-- 正本原则：业务不变量尽量落在数据库约束上（区间不重叠、店铺隔离、业态开关一致性），
-- 应用层校验只是友好提示，不是兜底。

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ───────────────────────── 法人与店铺 ─────────────────────────

CREATE TABLE corporations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- 届出种别：store = 店舗型 / dispatch = 無店舗型（派遣型）
-- 这是逐店唯一的业态开关：前台显示地址还是派遣エリア，全部由它推导，改配置不改代码。
CREATE TYPE business_type AS ENUM ('store', 'dispatch');

CREATE TABLE shops (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corporation_id          uuid NOT NULL REFERENCES corporations(id),
  slug                    text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  name                    text NOT NULL,
  genre                   text NOT NULL,            -- 前台显示的業種文案
  prefecture              text NOT NULL,
  city                    text NOT NULL,
  area_label              text NOT NULL,            -- 前台显示的エリア文案
  phone                   text NOT NULL,
  business_type           business_type NOT NULL DEFAULT 'store',
  -- 店舗型时公开的到店地址。無店舗型时即使有值也绝不在前台输出（见 src/server/shops.ts）。
  public_address          text,
  -- 营业时间：以营业日 0:00 起算的分钟数，允许超过 24h（30 小时制，例：29:30 = 1770）
  open_minute             int NOT NULL,
  close_minute            int NOT NULL,
  -- 营业日切换时刻（JST 小时）。默认 6 → 翌 5:59 仍算前一营业日。
  day_cutoff_hour         int NOT NULL DEFAULT 6 CHECK (day_cutoff_hour BETWEEN 0 AND 12),
  slot_minutes            int NOT NULL DEFAULT 30 CHECK (slot_minutes IN (15, 30)),
  accepting_reservations  boolean NOT NULL DEFAULT true,  -- 接单开关
  is_public               boolean NOT NULL DEFAULT false, -- 前置门未确认前保持 false
  created_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, corporation_id),
  CHECK (open_minute >= 0 AND close_minute <= 30 * 60 AND open_minute < close_minute),
  CHECK (business_type <> 'store' OR public_address IS NOT NULL)
);

-- 派遣エリア：無店舗型时前台显示；店舗型时也可预先录入，切换业态即生效。
CREATE TABLE shop_dispatch_areas (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id                uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name                   text NOT NULL,
  travel_buffer_minutes  int NOT NULL DEFAULT 0 CHECK (travel_buffer_minutes >= 0),
  sort                   int NOT NULL DEFAULT 0,
  UNIQUE (shop_id, name)
);

-- ───────────────────────── 女孩（キャスト） ─────────────────────────
-- 人（实名、跨店唯一）与店内资料（艺名、按店隔离）分离存储。
-- 跨店出勤不重叠的约束挂在「人」上，店内资料各店独立。

CREATE TABLE cast_persons (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corporation_id  uuid NOT NULL REFERENCES corporations(id),
  legal_name      text NOT NULL,   -- 实名：仅限授权角色，前台绝不输出
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, corporation_id)
);

CREATE TABLE shop_casts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id         uuid NOT NULL,
  corporation_id  uuid NOT NULL,
  cast_person_id  uuid NOT NULL,
  stage_name      text NOT NULL,
  age             int NOT NULL CHECK (age >= 18),
  height_cm       int CHECK (height_cm BETWEEN 120 AND 200),
  catch_copy      text,
  profile_public  boolean NOT NULL DEFAULT false,  -- 审核通过才公开
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  sort            int NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- 店铺与人必须属于同一法人
  FOREIGN KEY (shop_id, corporation_id) REFERENCES shops(id, corporation_id),
  FOREIGN KEY (cast_person_id, corporation_id) REFERENCES cast_persons(id, corporation_id),
  UNIQUE (shop_id, cast_person_id),
  UNIQUE (shop_id, stage_name),
  UNIQUE (id, shop_id, cast_person_id)
);

-- 出勤（班表）。申请→管理确认双控；代打时 entered_by 记录代打人。
CREATE TABLE shifts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id         uuid NOT NULL,
  shop_cast_id    uuid NOT NULL,
  cast_person_id  uuid NOT NULL,
  period          tstzrange NOT NULL,
  status          text NOT NULL DEFAULT 'requested'
                    CHECK (status IN ('requested', 'confirmed', 'cancelled')),
  entered_by      uuid,           -- users.id；女孩本人申请或店员代打
  proxy_reason    text,           -- 代打原因
  confirmed_by    uuid,
  confirmed_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_cast_id, shop_id, cast_person_id)
    REFERENCES shop_casts(id, shop_id, cast_person_id),
  CHECK (NOT isempty(period) AND NOT lower_inf(period) AND NOT upper_inf(period)),
  CHECK (lower_inc(period) AND NOT upper_inc(period)),
  -- 同一个人（跨店）有效出勤区间不得重叠
  CONSTRAINT shifts_no_overlap_per_person
    EXCLUDE USING gist (cast_person_id WITH =, period WITH &&)
    WHERE (status <> 'cancelled')
);
CREATE INDEX shifts_shop_period_idx ON shifts USING gist (shop_id, period);

-- ───────────────────────── 商品目录（按店隔离） ─────────────────────────

CREATE TABLE courses (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id   uuid NOT NULL REFERENCES shops(id),
  name      text NOT NULL,
  minutes   int NOT NULL CHECK (minutes > 0),
  sort      int NOT NULL DEFAULT 0,
  active    boolean NOT NULL DEFAULT true,
  UNIQUE (shop_id, name),
  UNIQUE (id, shop_id)
);

CREATE TABLE options (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id   uuid NOT NULL REFERENCES shops(id),
  name      text NOT NULL,
  sort      int NOT NULL DEFAULT 0,
  active    boolean NOT NULL DEFAULT true,
  UNIQUE (shop_id, name),
  UNIQUE (id, shop_id)
);

-- 价格：最小版本化结构，仅够骨架展示与种子数据使用。
-- 「版本化计价引擎」讨论串会在此基础上扩展（时间带、指名、延长、券等），可重塑本表。
CREATE TABLE price_versions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id         uuid NOT NULL REFERENCES shops(id),
  version         int NOT NULL CHECK (version > 0),
  effective_from  timestamptz NOT NULL,
  note            text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, version),
  UNIQUE (id, shop_id)
);

CREATE TABLE price_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  price_version_id  uuid NOT NULL,
  shop_id           uuid NOT NULL,
  kind              text NOT NULL CHECK (kind IN ('course', 'option', 'nomination')),
  course_id         uuid,
  option_id         uuid,
  nomination_code   text CHECK (nomination_code IN ('free', 'photo', 'net', 'main')),
  amount_yen        int NOT NULL CHECK (amount_yen >= 0),
  FOREIGN KEY (price_version_id, shop_id) REFERENCES price_versions(id, shop_id),
  FOREIGN KEY (course_id, shop_id) REFERENCES courses(id, shop_id),
  FOREIGN KEY (option_id, shop_id) REFERENCES options(id, shop_id),
  CHECK (
    (kind = 'course'     AND course_id IS NOT NULL AND option_id IS NULL AND nomination_code IS NULL) OR
    (kind = 'option'     AND option_id IS NOT NULL AND course_id IS NULL AND nomination_code IS NULL) OR
    (kind = 'nomination' AND nomination_code IS NOT NULL AND course_id IS NULL AND option_id IS NULL)
  )
);
CREATE UNIQUE INDEX price_items_unique_idx
  ON price_items (price_version_id, kind, coalesce(course_id, option_id), coalesce(nomination_code, ''));

-- ───────────────────────── 账号、角色、会话 ─────────────────────────

CREATE TYPE app_role AS ENUM ('cast', 'staff', 'manager', 'hq', 'finance');

CREATE TABLE users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  corporation_id  uuid NOT NULL REFERENCES corporations(id),
  login_id        text NOT NULL UNIQUE,
  password_hash   text NOT NULL,
  display_name    text NOT NULL,
  cast_person_id  uuid UNIQUE,
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (cast_person_id, corporation_id) REFERENCES cast_persons(id, corporation_id)
);

-- staff/manager 绑定到具体店铺；hq/finance 作用于本法人全部店铺；cast 通过 users.cast_person_id 只看自己。
CREATE TABLE user_roles (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      app_role NOT NULL,
  shop_id   uuid REFERENCES shops(id),
  CHECK ((role IN ('staff', 'manager')) = (shop_id IS NOT NULL))
);
CREATE UNIQUE INDEX user_roles_unique_idx
  ON user_roles (user_id, role, coalesce(shop_id, '00000000-0000-0000-0000-000000000000'));

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash  bytea NOT NULL UNIQUE,   -- 只存 SHA-256，原始令牌只在 cookie 里
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- 操作留痕（查看完整电话、导出、代打、状态变更等都写这里）
CREATE TABLE audit_logs (
  id             bigserial PRIMARY KEY,
  at             timestamptz NOT NULL DEFAULT now(),
  actor_user_id  uuid REFERENCES users(id),
  shop_id        uuid REFERENCES shops(id),
  action         text NOT NULL,
  target_type    text,
  target_id      text,
  detail         jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_logs_shop_at_idx ON audit_logs (shop_id, at DESC);
