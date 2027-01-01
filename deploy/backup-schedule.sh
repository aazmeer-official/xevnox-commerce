#!/usr/bin/env bash
# Makes a backup now and then every day at BACKUP_HOUR (UTC, default 2). Run by the service "backup-schedule" in docker-compose.yml.
# A failed backup is tried again after an hour. If none works, the server notices that the newest one is old and sends an email.
set -uo pipefail
hour="${BACKUP_HOUR:-2}"
if ! [[ "$hour" =~ ^([01]?[0-9]|2[0-3])$ ]]; then echo "BACKUP_HOUR must be 0 to 23" >&2; exit 1; fi
trap 'exit 0' TERM INT
while true; do
  if /deploy/backup.sh /backups; then
    now=$(date -u +%s)
    next=$(date -u -d "$(date -u +%F) $hour:00" +%s)
    [ "$next" -gt "$now" ] || next=$((next + 86400))
    wait=$((next - now))
  else
    echo "The backup failed. Next try in an hour." >&2
    wait=3600
  fi
  # In the background, so that a stop signal does not have to wait for the morning.
  sleep "$wait" & wait $!
done
