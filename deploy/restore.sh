#!/usr/bin/env bash
# Restores a backup into an EMPTY database, never over an existing one.
#   DATABASE_URL=postgres://.../new_database MEDIA_DIR=new-media deploy/restore.sh backups/xevnox-20270101T120000Z
# Afterwards run `xevnox migrate` and `xevnox doctor` against the new database, and only then switch the server over.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a new, empty database}"
from="${1:?Name the backup folder}"
(cd "$from" && sha256sum --check --quiet SHA256SUMS)
tables=$(psql "$DATABASE_URL" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
if [ "$tables" != 0 ]; then
  echo "This database already has $tables tables. Create a new one, for example: createdb xevnox_restored" >&2
  exit 1
fi
if [ -f "$from/media.tar.gz" ]; then
  : "${MEDIA_DIR:?The backup has uploaded files. Set MEDIA_DIR to a new folder}"
  mkdir -p "$MEDIA_DIR"
  if [ -n "$(ls -A "$MEDIA_DIR")" ]; then echo "$MEDIA_DIR is not empty" >&2; exit 1; fi
fi
pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$DATABASE_URL" "$from/database.dump"
if [ -f "$from/media.tar.gz" ]; then tar -xzf "$from/media.tar.gz" -C "$MEDIA_DIR"; fi
echo "Restored. Now run: xevnox migrate && xevnox doctor"
