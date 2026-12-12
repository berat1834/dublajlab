# Nightly Postgres backup for Railway: dump the database, check the dump, upload
# it to an S3-compatible bucket (Cloudflare R2) and exit. Runs as a Railway cron
# service; see README.md.
#
# pg_dump must not be older than the server (PostgreSQL 18 on Railway).
FROM public.ecr.aws/docker/library/postgres:18-alpine

RUN apk add --no-cache aws-cli

# R2 rejects the default CRC checksums newer AWS CLI versions send.
ENV AWS_REQUEST_CHECKSUM_CALCULATION=when_required \
    AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
    AWS_DEFAULT_REGION=auto

# Path-style URLs (endpoint/bucket/key) work with R2 and with any endpoint host.
RUN mkdir -p /root/.aws && printf '[default]\ns3 =\n    addressing_style = path\n' > /root/.aws/config

# Build context is the repository root, as on Railway (like backend/Dockerfile).
COPY ops/db-backup/backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh

# The postgres image's entrypoint would start a server; run the backup instead.
ENTRYPOINT ["/usr/local/bin/backup.sh"]
