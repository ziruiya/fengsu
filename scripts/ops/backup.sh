#!/usr/bin/env bash
# 数据库＋照片的加密备份（docs/operations.md §5）。建议每天一次（托管 PG 自带的 PITR 之外，再留一份自管的逻辑备份）。
#
# 必需：
#   DATABASE_URL          备份对象
#   BACKUP_DIR            备份落地目录（只放本脚本生成的文件）
#   加密方式二选一（绝不写明文；只有开发机可设 BACKUP_ALLOW_PLAINTEXT=1）：
#     BACKUP_AGE_RECIPIENTS  age 公钥文件（推荐：服务器上只有公钥，私钥离线保管，服务器被攻破也解不开旧备份）
#     BACKUP_PASSPHRASE_FILE openssl AES-256-CBC + PBKDF2 的口令文件（权限 600）
# 可选：
#   MEDIA_ROOT            照片根目录（默认 ./media）；存在就一并打包
#   BACKUP_KEEP_DAYS      本地保留天数（默认 14）
#   BACKUP_S3_URI         s3://bucket/prefix —— 装了 aws CLI 时把本次文件复制过去（异地保管）
#
# 产物（同一时间戳）：fengsu-<ts>.db.dump.<enc>、fengsu-<ts>.media.tar.gz.<enc>、fengsu-<ts>.manifest.json、*.sha256
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_DIR:?BACKUP_DIR is required}"
MEDIA_ROOT="${MEDIA_ROOT:-media}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
PREFIX="fengsu-${TS}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
umask 077

if [[ -n "${BACKUP_AGE_RECIPIENTS:-}" ]]; then
  command -v age >/dev/null || { echo "age not installed" >&2; exit 1; }
  ENC_EXT="age"
  encrypt() { age -R "$BACKUP_AGE_RECIPIENTS"; }
elif [[ -n "${BACKUP_PASSPHRASE_FILE:-}" ]]; then
  [[ -r "$BACKUP_PASSPHRASE_FILE" ]] || { echo "cannot read BACKUP_PASSPHRASE_FILE" >&2; exit 1; }
  ENC_EXT="enc"
  encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:${BACKUP_PASSPHRASE_FILE}"; }
elif [[ "${BACKUP_ALLOW_PLAINTEXT:-}" == "1" && "${APP_ENV:-development}" == "development" ]]; then
  ENC_EXT="plain"
  encrypt() { cat; }
else
  echo "refusing to write an unencrypted backup: set BACKUP_AGE_RECIPIENTS or BACKUP_PASSPHRASE_FILE" >&2
  exit 1
fi

DB_FILE="${BACKUP_DIR}/${PREFIX}.db.dump.${ENC_EXT}"
MEDIA_FILE="${BACKUP_DIR}/${PREFIX}.media.tar.gz.${ENC_EXT}"
MANIFEST="${BACKUP_DIR}/${PREFIX}.manifest.json"

# 1. 数据库（自定义格式，可选择性恢复；不带属主/权限，便于恢复到别的角色下）
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" | encrypt > "${DB_FILE}.partial"
mv "${DB_FILE}.partial" "$DB_FILE"

# 2. 照片（私有母版＋公开派生图）
MEDIA_INCLUDED=false
if [[ -d "$MEDIA_ROOT" ]]; then
  tar -C "$MEDIA_ROOT" -czf - . | encrypt > "${MEDIA_FILE}.partial"
  mv "${MEDIA_FILE}.partial" "$MEDIA_FILE"
  MEDIA_INCLUDED=true
fi

# 3. 清单：迁移版本与主要表的行数（恢复演练时对照；只有计数，不含任何内容）
COUNTS="$(psql "$DATABASE_URL" -AtX -v ON_ERROR_STOP=1 -c "
  SELECT json_build_object(
    'last_migration', (SELECT max(name) FROM schema_migrations),
    'migrations', (SELECT count(*) FROM schema_migrations),
    'counts', json_build_object(
      'shops', (SELECT count(*) FROM shops),
      'casts', (SELECT count(*) FROM casts),
      'users', (SELECT count(*) FROM users),
      'bookings', (SELECT count(*) FROM bookings),
      'booking_events', (SELECT count(*) FROM booking_events),
      'booking_settlements', (SELECT count(*) FROM booking_settlements),
      'content_submissions', (SELECT count(*) FROM content_submissions),
      'media_objects', (SELECT count(*) FROM media_objects WHERE deleted_at IS NULL)))")"

( cd "$BACKUP_DIR" && sha256sum "$(basename "$DB_FILE")" > "$(basename "$DB_FILE").sha256" )
if $MEDIA_INCLUDED; then ( cd "$BACKUP_DIR" && sha256sum "$(basename "$MEDIA_FILE")" > "$(basename "$MEDIA_FILE").sha256" ); fi

cat > "$MANIFEST" <<JSON
{"created_at":"${TS}","encryption":"${ENC_EXT}","db_file":"$(basename "$DB_FILE")","media_file":$($MEDIA_INCLUDED && echo "\"$(basename "$MEDIA_FILE")\"" || echo null),"db":${COUNTS}}
JSON

# 4. 异地复制（可选）
if [[ -n "${BACKUP_S3_URI:-}" ]]; then
  if command -v aws >/dev/null; then
    for f in "$DB_FILE" "$DB_FILE.sha256" "$MANIFEST" $($MEDIA_INCLUDED && echo "$MEDIA_FILE $MEDIA_FILE.sha256"); do
      aws s3 cp --only-show-errors "$f" "${BACKUP_S3_URI%/}/$(basename "$f")"
    done
  else
    # off-site copy is the only copy on ECS (BACKUP_DIR is ephemeral): never report success without it
    echo "BACKUP_S3_URI set but aws CLI not installed" >&2
    exit 1
  fi
fi

# 5. 本地只保留最近 KEEP_DAYS 天（只动本脚本命名规则的文件）
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'fengsu-*' -mtime "+${KEEP_DAYS}" -print -delete

echo "backup ok: $(basename "$DB_FILE")$($MEDIA_INCLUDED && echo ", $(basename "$MEDIA_FILE")")"
