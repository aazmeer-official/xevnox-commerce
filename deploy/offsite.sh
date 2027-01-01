#!/usr/bin/env bash
# Copies the newest finished backup to another place and proves that what lies there is whole. Needs rclone: https://rclone.org
#   deploy/offsite.sh ./backups remote:bucket/folder
# "remote" is set up once with `rclone config`, or with variables such as RCLONE_CONFIG_REMOTE_TYPE=s3.
# Optional:
#   OFFSITE_KEEP_DAYS=90   Deletes backups over there that are older. Without it nothing is ever deleted.
# Back:  rclone copy remote:bucket/folder/xevnox-20270101T120000Z ./back && DATABASE_URL=... deploy/restore.sh ./back
set -euo pipefail
root="${1:?Name the folder with the backups}"
to="${2:?Name the place to copy to, for example remote:bucket/backups}"
to="${to%/}"
if [ -n "${OFFSITE_KEEP_DAYS:-}" ] && ! [[ "$OFFSITE_KEEP_DAYS" =~ ^[1-9][0-9]*$ ]]; then echo "OFFSITE_KEEP_DAYS must be a whole number" >&2; exit 1; fi
# Only finished backups, recognised by their exact name. The names sort by time.
[ -d "$root" ] || { echo "There is no finished backup in $root" >&2; exit 1; }
newest=$(find "$root" -mindepth 1 -maxdepth 1 -type d -regextype posix-extended -regex '.*/xevnox-[0-9]{8}T[0-9]{6}Z' | sort | tail -n 1)
[ -n "$newest" ] || { echo "There is no finished backup in $root" >&2; exit 1; }
name=$(basename "$newest")
if [ ! -f "$newest/database.dump.cms" ] && [ "${OFFSITE_UNENCRYPTED:-}" != 1 ]; then
  echo "$name is not encrypted, and it holds the data of your customers. Make backups with BACKUP_CERT, or set OFFSITE_UNENCRYPTED=1 when the other place is your own." >&2
  exit 1
fi
# A backup that is already damaged must not replace the trust in the good ones over there.
(cd "$newest" && sha256sum --check --quiet SHA256SUMS)
rclone copy --immutable "$newest" "$to/$name"
# Reads every byte back instead of believing the other side.
trial=$(mktemp -d)
trap 'rm -rf "$trial"' EXIT
rclone copy "$to/$name" "$trial"
(cd "$trial" && sha256sum --check --quiet SHA256SUMS)
if [ -n "${OFFSITE_KEEP_DAYS:-}" ]; then
  # By the date in the name, and only after the newest one is proven to be there.
  oldest=$(date -u -d "$OFFSITE_KEEP_DAYS days ago" +%Y%m%dT%H%M%SZ)
  rclone lsf --dirs-only "$to" | { grep -E '^xevnox-[0-9]{8}T[0-9]{6}Z/$' || true; } | while read -r old; do
    if [[ "${old%/}" < "xevnox-$oldest" && "${old%/}" != "$name" ]]; then rclone purge "$to/${old%/}"; fi
  done
fi
echo "$to/$name"
