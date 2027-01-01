#!/usr/bin/env bash
# Backs up the database and the uploaded files, and checks that the backup can be read.
#   DATABASE_URL=postgres://... MEDIA_DIR=.media deploy/backup.sh [folder, default ./backups]
# Optional:
#   BACKUP_CERT=backup.crt   Encrypts for this certificate. Only the private key, which belongs somewhere else, can open the backup again.
#   BACKUP_VERIFY=1          Also restores the dump into a database of its own, compares it and removes it again. Needs the right CREATEDB.
#   BACKUP_KEEP=14           Deletes all but the newest 14 finished backups in the folder. Without it nothing is ever deleted.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL}"
root="${1:-./backups}"
name="xevnox-$(date -u +%Y%m%dT%H%M%SZ)"
if [ -n "${BACKUP_KEEP:-}" ] && ! [[ "$BACKUP_KEEP" =~ ^[1-9][0-9]*$ ]]; then echo "BACKUP_KEEP must be a whole number" >&2; exit 1; fi
if [ -n "${BACKUP_CERT:-}" ]; then
  # Before anything is written: a backup that should be secret must not appear in the open.
  command -v openssl > /dev/null || { echo "Encryption needs openssl" >&2; exit 1; }
  openssl x509 -in "$BACKUP_CERT" -noout || { echo "BACKUP_CERT is not a certificate" >&2; exit 1; }
fi
# A newer pg_dump writes settings that an older server does not know, so the backup could not be restored where it came from.
tool=$(pg_dump --version | grep -oE '[0-9]+' | head -1)
server=$(psql "$DATABASE_URL" -Atc "SELECT current_setting('server_version_num')::int / 10000")
if [ "$tool" != "$server" ]; then
  echo "pg_dump has version $tool and the database $server. Use the tools of version $server, for example PATH=/usr/lib/postgresql/$server/bin:\$PATH" >&2
  exit 1
fi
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
restored=false
if [ "${BACKUP_VERIFY:-}" = 1 ]; then
  trial="xevnox_verify_$$_$RANDOM"
  # The same address with another database name. Options after "?" stay.
  trial_url=$(printf '%s' "$DATABASE_URL" | sed -E "s#^(postgres(ql)?://[^/]+/)[^?]*#\1$trial#")
  psql "$DATABASE_URL" -qc "CREATE DATABASE $trial"
  trap 'psql "$DATABASE_URL" -qc "DROP DATABASE IF EXISTS $trial" || true' EXIT
  pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$trial_url" "$part/database.dump"
  # The shop goes on selling, so it may have more by now, but never fewer. Migrations must be the same, and money must add up.
  check="SELECT (SELECT count(*) FROM migrations) || ' ' || (SELECT count(*) FROM orders) || ' ' || (SELECT count(*) FROM payments)"
  read -r m1 o1 p1 < <(psql "$trial_url" -Atc "$check")
  read -r m2 o2 p2 < <(psql "$DATABASE_URL" -Atc "$check")
  # Cash on delivery is not paid yet. Read in a way that also works before migration 014, because that is when a backup matters most.
  wrong=$(psql "$trial_url" -Atc "SELECT count(*) FROM orders o WHERE o.total - COALESCE((to_jsonb(o)->>'amount_due')::bigint,0) - COALESCE((to_jsonb(o)->>'uncollected')::bigint,0) <> COALESCE((SELECT sum(amount) FROM payments p WHERE p.order_id=o.id AND p.status='succeeded'),0)")
  if [ "$m1" != "$m2" ] || [ "$o1" -gt "$o2" ] || [ "$p1" -gt "$p2" ] || [ "$wrong" != 0 ]; then
    echo "The restored trial differs from the database. Nothing was saved as a finished backup." >&2
    exit 1
  fi
  restored=true
fi
if [ -n "${MEDIA_DIR:-}" ] && [ -d "$MEDIA_DIR" ]; then
  tar -czf "$part/media.tar.gz" -C "$MEDIA_DIR" .
fi
encrypted=false
if [ -n "${BACKUP_CERT:-}" ]; then
  for file in database.dump media.tar.gz; do
    [ -f "$part/$file" ] || continue
    openssl cms -encrypt -binary -stream -aes-256-gcm -outform DER -in "$part/$file" -out "$part/$file.cms" "$BACKUP_CERT"
    rm "$part/$file"
  done
  encrypted=true
fi
(cd "$part" && sha256sum -- * > ../"$name.sums" && mv ../"$name.sums" SHA256SUMS)
# The final name appears only when everything above worked, so a half-written backup is never mistaken for a good one.
# -T: should a backup of the same second be there already, this is an error and not a folder inside the other one.
mv -T "$part" "$root/$name"
psql "$DATABASE_URL" -qc "INSERT INTO backup_runs (name,bytes,encrypted,restored) VALUES ('$name',$(du -sb "$root/$name" | cut -f1),$encrypted,$restored)" ||
  echo "The backup is fine, but it could not be noted in the database. Is the newest migration applied?" >&2
if [ -n "${BACKUP_KEEP:-}" ]; then
  # Only finished backups, recognised by their exact name. The names sort by time.
  find "$root" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/xevnox-[0-9]{8}T[0-9]{6}Z' | sort -r | tail -n "+$((BACKUP_KEEP + 1))" | while read -r old; do rm -r -- "$old"; done
fi
echo "$root/$name"
