# Nightly Postgres backup (Railway cron → Cloudflare R2)

This service runs once a night as a Railway cron job. Each run does the following:

1. It dumps the production database with `pg_dump` in custom format, compressed.
2. It checks that `pg_restore` can read the dump and that the dump contains tables. If either check fails, the run fails and nothing is uploaded.
3. It uploads the dump to an R2 bucket as `postgres/dublajlab-<UTC time>.dump`, then exits.

The service connects over Railway's private network, so the database stays unexposed. If any step fails, the script exits with a non-zero code and Railway shows the run as failed.

Old dumps are not deleted by the script. An R2 lifecycle rule deletes them (see step 1).

## Setup

### 1. Cloudflare R2

1. In Cloudflare, go to **R2 Object Storage** and click **Create bucket**. Name it `dublajlab-db-backups` and leave public access off.
2. In the bucket, open **Settings → Object lifecycle rules** and add a rule that deletes objects with the prefix `postgres/` after **30 days**.
3. In R2, open **Manage API tokens** and create a token with these settings:
   - Permission: **Object Read & Write**
   - Scope: this bucket only
4. Note the following values. The secret is shown only once.
   - Access Key ID
   - Secret Access Key
   - The S3 endpoint `https://<account-id>.r2.cloudflarestorage.com`

### 2. Railway service

1. In the project, click **+ Create → GitHub Repo** and select this repository. Rename the new service to `db-backup`.
2. Change these values under **Settings**:
   - **Build → Dockerfile Path**: `ops/db-backup/Dockerfile`
   - **Build → Watch Paths**: `/ops/db-backup/**`
   - **Deploy → Cron Schedule**: `0 1 * * *` (01:00 UTC, which is 04:00 in Türkiye)
   - **Deploy → Restart Policy**: Never, so that a failed run is not retried in a loop.
   - **Networking**: do not generate a public domain.
3. Add these values under **Variables**:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (reference variable, private network) |
   | `S3_BUCKET` | `dublajlab-db-backups` |
   | `S3_ENDPOINT_URL` | `https://<account-id>.r2.cloudflarestorage.com` |
   | `AWS_ACCESS_KEY_ID` | R2 token's Access Key ID |
   | `AWS_SECRET_ACCESS_KEY` | R2 token's Secret Access Key |
   | `S3_PREFIX` (optional) | defaults to `postgres` |

4. Deploy the service. The first deploy runs one backup right away. Check that its logs end with `Backup finished: postgres/dublajlab-....dump` and that the file shows up in the bucket.

## Restore

Restoring overwrites data, so restore into a fresh database first and check the result.

1. Download the dump you want from the R2 bucket.
2. Create a new Postgres service in Railway. Under its **Settings → Networking**, turn on **TCP Proxy** for the time being, then copy its public connection URL.
3. On a machine that has PostgreSQL 18 client tools, run:
   ```sh
   pg_restore --no-owner --no-acl --dbname="<public URL of the new database>" dublajlab-<time>.dump
   ```
4. Check the data. Then point the backend's `DATABASE_URL` at the new database, or restore into the original database with `--clean --if-exists`.
5. Turn the TCP proxy off again.

## Local test

Run the script against a local Postgres and MinIO bucket. The image's entrypoint is the script itself.

```sh
docker build -f ops/db-backup/Dockerfile -t dublaj-db-backup .
docker run --rm -e DATABASE_URL=... -e S3_BUCKET=... -e S3_ENDPOINT_URL=... \
  -e AWS_ACCESS_KEY_ID=... -e AWS_SECRET_ACCESS_KEY=... dublaj-db-backup
```
