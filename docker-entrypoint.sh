#!/bin/sh
# Unraid creates the appdata folder as root (or nobody), so the app's own user could not write its
# database there. Take ownership of /data first, then drop root for good and start the app.
set -e
if [ "$(id -u)" = "0" ]; then
  if ! chown -R nextjs:nodejs /data; then
    echo "LedgerFlow: could not change the owner of /data. The database may not be writable." >&2
  fi
  exec su-exec nextjs:nodejs "$@"
fi
exec "$@"
