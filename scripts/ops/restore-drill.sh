#!/usr/bin/env bash
# 恢复演练（docs/operations.md §5.3）：把最新（或指定）的备份恢复到一次性的演练库，核对后删掉。
# 每月至少一次；结果写到 BACKUP_DIR/drill-<ts>.txt，异常时退出码非 0。
#
#   DRILL_ADMIN_URL=postgres://admin@host/postgres BACKUP_DIR=... [BACKUP_PASSPHRASE_FILE|BACKUP_AGE_IDENTITY] \
#     scripts/ops/restore-drill.sh [manifest.json]
#
# DRILL_ADMIN_URL 需要 CREATEDB 权限；演练库名固定 fengsu_restore_drill（每次重建），绝不碰业务库。
set -euo pipefail

: "${DRILL_ADMIN_URL:?DRILL_ADMIN_URL (a role with CREATEDB, connected to a maintenance db) is required}"
: "${BACKUP_DIR:?BACKUP_DIR is required}"
HERE="$(cd "$(dirname "$0")" && pwd)"
DRILL_DB="fengsu_restore_drill"
MANIFEST="${1:-$(ls -1t "$BACKUP_DIR"/fengsu-*.manifest.json 2>/dev/null | head -n1)}"
[[ -n "$MANIFEST" && -f "$MANIFEST" ]] || { echo "no backup manifest found in $BACKUP_DIR" >&2; exit 1; }

TS="$(date -u +%Y%m%dT%H%M%SZ)"
REPORT="$BACKUP_DIR/drill-${TS}.txt"
WORK="$(mktemp -d)"
cleanup() {
  psql "$DRILL_ADMIN_URL" -qAtX -c "DROP DATABASE IF EXISTS ${DRILL_DB} WITH (FORCE)" >/dev/null 2>&1 || true
  [[ -n "$WORK" && -d "$WORK" ]] && find "$WORK" -mindepth 1 -delete && rmdir "$WORK"
}
trap cleanup EXIT

DRILL_URL="$(node -e 'const u=new URL(process.argv[1]); u.pathname="/"+process.argv[2]; process.stdout.write(u.toString())' "$DRILL_ADMIN_URL" "$DRILL_DB")"
START=$(date +%s)
psql "$DRILL_ADMIN_URL" -qAtX -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ${DRILL_DB} WITH (FORCE)" -c "CREATE DATABASE ${DRILL_DB}"
CONFIRM_RESTORE="$DRILL_DB" "$HERE/restore.sh" "$MANIFEST" "$DRILL_URL" "$WORK/media" > "$WORK/restore.log"
ELAPSED=$(( $(date +%s) - START ))

# 核对：迁移版本、行数与备份时一致；关键约束/触发器还在；报表视图能查；照片文件与在用媒体行对得上
ACTUAL="$(psql "$DRILL_URL" -AtX -v ON_ERROR_STOP=1 -c "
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
      'media_objects', (SELECT count(*) FROM media_objects WHERE deleted_at IS NULL)),
    'exclusion_constraints', (SELECT count(*) FROM pg_constraint WHERE contype = 'x'),
    'triggers', (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal),
    'report_rows', (SELECT count(*) FROM report_inter_shop_matrix))")"
psql "$DRILL_URL" -AtX -c "SELECT storage_key FROM media_objects WHERE deleted_at IS NULL" > "$WORK/live-keys.txt"
MISSING=0
while IFS= read -r key; do
  [[ -z "$key" ]] && continue
  [[ -f "$WORK/media/$key" ]] || MISSING=$((MISSING + 1))
done < "$WORK/live-keys.txt"

VERDICT="$(node -e '
  const m = require(process.argv[1]).db, a = JSON.parse(process.argv[2]), missing = Number(process.argv[3]);
  const problems = [];
  if (a.last_migration !== m.last_migration || a.migrations !== m.migrations) problems.push(`migrations ${a.last_migration}/${a.migrations} != ${m.last_migration}/${m.migrations}`);
  for (const [k, v] of Object.entries(m.counts)) if (a.counts[k] !== v) problems.push(`${k}: restored ${a.counts[k]} vs backup ${v}`);
  if (a.exclusion_constraints < 1) problems.push("no exclusion constraints (double-booking guard missing)");
  if (a.triggers < 10) problems.push(`only ${a.triggers} triggers`);
  if (missing > 0) problems.push(`${missing} live media files missing`);
  process.stdout.write(problems.length ? "FAIL\n" + problems.join("\n") : "PASS");
' "$(cd "$(dirname "$MANIFEST")" && pwd)/$(basename "$MANIFEST")" "$ACTUAL" "$MISSING")"

{
  echo "restore drill ${TS}"
  echo "backup:   $(basename "$MANIFEST")"
  echo "duration: ${ELAPSED}s (restore incl. decrypt)"
  echo "restored: ${ACTUAL}"
  echo "missing media files: ${MISSING}"
  echo "verdict:  ${VERDICT}"
} | tee "$REPORT"

[[ "$VERDICT" == PASS ]]
