#!/usr/bin/env bash
set -euo pipefail

BACKUP_FILE="${1:?Usage: restore.sh <path/to/backup.sql.gz>}"
echo "Restoring PostgreSQL from: $BACKUP_FILE"
gunzip -c "$BACKUP_FILE" | psql "${DATABASE_URL:?DATABASE_URL is required}" -v ON_ERROR_STOP=1
echo "Restore complete."
