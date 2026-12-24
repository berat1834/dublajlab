#!/bin/sh
# Starts as root, gives the media folder to the app's user, then runs the command
# as that user without any way back to root.
set -eu

APP_USER=dublajlab
MEDIA="${MEDIA_ROOT:-/app/media}"

if [ "$(id -u)" -eq 0 ]; then
  mkdir -p "$MEDIA"
  # Only what still belongs to someone else, so later starts stay fast.
  # A file deleted at this very moment must not stop the server from starting.
  find "$MEDIA" ! -user "$APP_USER" -exec chown -h "$APP_USER:$APP_USER" {} + \
    || echo "Warning: some files in $MEDIA could not be handed to $APP_USER" >&2
  export HOME="/home/$APP_USER"
  exec setpriv --reuid="$APP_USER" --regid="$APP_USER" --init-groups --no-new-privs "$@"
fi

exec "$@"
