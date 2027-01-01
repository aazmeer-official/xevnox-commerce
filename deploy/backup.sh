#!/usr/bin/env bash
# Backs up the database and the uploaded files, and checks that the backup can be read.
#   DATABASE_URL=postgres://... MEDIA_DIR=.media deploy/backup.sh [folder, default ./backups]
# It never deletes anything. Let your storage delete old backups, for example with a lifecycle rule.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL}"
root="${1:-./backups}"
name="xevnox-$(date -u +%Y%m%dT%H%M%SZ)"
umask 077 # A backup holds customer data. Only its owner may read it.
part="$root/incomplete-$name"
mkdir -p "$part"

# One consistent snapshot, without locking the shop.
pg_dump --format=custom --no-owner --no-privileges --file="$part/database.dump" "$DATABASE_URL"
pg_restore --list "$part/database.dump" > "$part/contents.txt"
if ! grep -q "TABLE DATA public orders" "$part/contents.txt"; then
  echo "The dump has no orders table. Nothing was saved as a finished backup." >&2
  exit 1
fi
if [ -n "${MEDIA_DIR:-}" ] && [ -d "$MEDIA_DIR" ]; then
  tar -czf "$part/media.tar.gz" -C "$MEDIA_DIR" .
fi
(cd "$part" && sha256sum -- * > ../"$name.sums" && mv ../"$name.sums" SHA256SUMS)
# The final name appears only when everything above worked, so a half-written backup is never mistaken for a good one.
mv "$part" "$root/$name"
echo "$root/$name"
