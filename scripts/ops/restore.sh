#!/usr/bin/env bash
# 从 backup.sh 的产物恢复（docs/operations.md §5）。
#
#   scripts/ops/restore.sh <manifest.json> <target_database_url> [media_root]
#
#   - 先校验 sha256，再解密、pg_restore（--clean --if-exists：目标库里同名对象先删再建）
#   - 目标库名必须写进 CONFIRM_RESTORE（防止手滑恢复到生产库上）：CONFIRM_RESTORE=fengsu_restore_drill
#   - 给了 media_root 就把照片解包到那里（目录必须是空的或不存在）
#   - 解密：BACKUP_AGE_IDENTITY（age 私钥文件）或 BACKUP_PASSPHRASE_FILE，对应备份时的方式
set -euo pipefail

MANIFEST="${1:?usage: restore.sh <manifest.json> <target_database_url> [media_root]}"
TARGET_URL="${2:?target database url required}"
MEDIA_TARGET="${3:-}"
DIR="$(cd "$(dirname "$MANIFEST")" && pwd)"

TARGET_DB="$(psql "$TARGET_URL" -AtX -c 'SELECT current_database()')"
if [[ "${CONFIRM_RESTORE:-}" != "$TARGET_DB" ]]; then
  echo "refusing: set CONFIRM_RESTORE=${TARGET_DB} to restore into database '${TARGET_DB}'" >&2
  exit 1
fi

field() { node -e 'const m=require(process.argv[1]); const v=process.argv[2].split(".").reduce((o,k)=>o==null?o:o[k],m); process.stdout.write(v==null?"":String(v))' "$(cd "$DIR" && pwd)/$(basename "$MANIFEST")" "$1"; }
ENC="$(field encryption)"
DB_FILE="$DIR/$(field db_file)"
MEDIA_FILE_NAME="$(field media_file)"

case "$ENC" in
  age)   : "${BACKUP_AGE_IDENTITY:?BACKUP_AGE_IDENTITY required for age backups}"; decrypt() { age -d -i "$BACKUP_AGE_IDENTITY"; } ;;
  enc)   : "${BACKUP_PASSPHRASE_FILE:?BACKUP_PASSPHRASE_FILE required}"; decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:${BACKUP_PASSPHRASE_FILE}"; } ;;
  plain) decrypt() { cat; } ;;
  *)     echo "unknown encryption '$ENC'" >&2; exit 1 ;;
esac

( cd "$DIR" && sha256sum --quiet -c "$(basename "$DB_FILE").sha256" )
decrypt < "$DB_FILE" | pg_restore --clean --if-exists --no-owner --no-privileges --exit-on-error --dbname="$TARGET_URL"
echo "database restored into ${TARGET_DB}"

if [[ -n "$MEDIA_TARGET" && -n "$MEDIA_FILE_NAME" ]]; then
  if [[ -d "$MEDIA_TARGET" && -n "$(ls -A "$MEDIA_TARGET")" ]]; then
    echo "refusing: media target $MEDIA_TARGET is not empty" >&2
    exit 1
  fi
  ( cd "$DIR" && sha256sum --quiet -c "${MEDIA_FILE_NAME}.sha256" )
  mkdir -p "$MEDIA_TARGET"
  decrypt < "$DIR/$MEDIA_FILE_NAME" | tar -C "$MEDIA_TARGET" -xzf -
  echo "media restored into ${MEDIA_TARGET}"
fi
