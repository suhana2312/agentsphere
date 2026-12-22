#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./backups}"
mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y%m%d_%H%M%S)
OUT_FILE="$BACKUP_DIR/agentsphere_${STAMP}.sql.gz"

echo "Creating PostgreSQL backup: $OUT_FILE"
pg_dump "${DATABASE_URL:?DATABASE_URL is required}" | gzip > "$OUT_FILE"
echo "Backup complete: $OUT_FILE"
