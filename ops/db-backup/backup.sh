#!/bin/sh
# Dump DATABASE_URL, verify the dump, upload it to S3/R2, exit non-zero on any
# failure so Railway marks the cron run as failed.
set -eu

: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${S3_BUCKET:?S3_BUCKET is not set}"
: "${S3_ENDPOINT_URL:?S3_ENDPOINT_URL is not set}"
: "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID is not set}"
: "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY is not set}"
PREFIX="${S3_PREFIX:-postgres}"

stamp="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
file="/tmp/dublajlab-${stamp}.dump"
trap 'rm -f "$file"' EXIT

echo "Dumping database..."
pg_dump --format=custom --compress=9 --no-owner --no-acl --dbname="$DATABASE_URL" --file="$file"

# A dump that pg_restore cannot list is useless; fail before uploading it.
tables="$(pg_restore --list "$file" | grep -c ' TABLE DATA ' || true)"
if [ "$tables" -eq 0 ]; then
  echo "Dump contains no tables; refusing to upload." >&2
  exit 1
fi
size="$(wc -c < "$file" | tr -d ' ')"
echo "Dump OK: ${tables} tables, ${size} bytes."

key="${PREFIX}/$(basename "$file")"
echo "Uploading to s3://${S3_BUCKET}/${key}..."
aws s3 cp "$file" "s3://${S3_BUCKET}/${key}" --endpoint-url "$S3_ENDPOINT_URL" --only-show-errors

# The server e-mails the owner when this time gets too old. The dump is already safe
# here, so a problem with this note must not mark the backup as failed.
psql "$DATABASE_URL" --quiet --no-psqlrc --set=ON_ERROR_STOP=1 --set=key="$key" <<'SQL' || echo "Warning: the backup time could not be saved; an alert may follow." >&2
INSERT INTO backup_status (id, last_success_at, last_key) VALUES (1, now(), :'key')
ON CONFLICT (id) DO UPDATE SET last_success_at = excluded.last_success_at, last_key = excluded.last_key, last_alert_at = NULL;
SQL
echo "Backup finished: ${key}"
