# Production PostgreSQL Backup and Restore Drill

This directory contains the production scheduling examples and environment
contract for the backup scripts in `scripts/`:

- `scripts/production-postgres-backup.sh` creates a PostgreSQL custom-format
  dump from the Compose `postgres` service and uploads it to the dedicated
  private R2 backup bucket.
- `scripts/production-postgres-restore-drill.sh` downloads a backup, verifies
  its SHA-256 sidecar, and restores it into a disposable PostgreSQL container
  with networking disabled. It never connects to the active production
  database.
- `scripts/production-postgres-backup-common.sh` contains the shared guards,
  configuration validation, secure temporary-file handling, and R2 client
  wrapper.

No script in this repository creates, modifies, or deletes R2 lifecycle rules.
The backup bucket's 30-day retention lifecycle policy is managed separately as
documented by the production deployment owner. The default `R2_BACKUP_PREFIX`
is `postgres/`; configure the lifecycle rule to expire that prefix after 30
days. The scripts do not delete old backups themselves.

## Backup Contract

The backup script runs on the production host and:

1. Uses the fixed Compose project `b2c-medusa-production` with
   `docker compose --project-name b2c-medusa-production -f infra/production/compose.yaml --env-file infra/production/.env`
   with the `postgres` service. Database connection values are read from the
   container's `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD`; the
   password is never placed in host command-line arguments or printed.
2. Runs `pg_dump --format=custom --compress=6 --no-password` inside the
   `postgres` container and writes the dump to a mode `0700` temporary
   directory as a mode `0600` file.
3. Validates the custom-format `PGDMP` header, writes a SHA-256 sidecar, and
   uploads both objects with the AWS CLI against the R2 S3 endpoint:
   - `s3://$R2_BACKUP_BUCKET/${R2_BACKUP_PREFIX}medusa-postgres-<UTC>.dump`
   - `s3://$R2_BACKUP_BUCKET/${R2_BACKUP_PREFIX}medusa-postgres-<UTC>.dump.sha256`
4. Verifies each uploaded object's remote `ContentLength` before reporting
   success.
5. Removes the temporary directory on success, failure, or interruption. A
   nonzero exit means no complete backup was confirmed.

The R2 credential must belong to a dedicated private backup bucket and be
scoped to that bucket. Do not reuse the application's `R2_FILE_BUCKET`,
`R2_ACCESS_KEY_ID`, or `R2_SECRET_ACCESS_KEY`. The scripts reject those
overlaps when the application variables are present in the process
environment.

### Required Environment

Copy the single `backup.env.example` template to
`/etc/medusa/postgres-backup.env` and fill secrets locally. The systemd units
load it with `EnvironmentFile=`. Keep owner `medusa:medusa`, mode `0600`.
Validate it without printing values:

```bash
node infra/production/validate-config.mjs --backup-env /etc/medusa/postgres-backup.env \
  --app-env infra/production/.env
```

The canonical production backup template fixes bucket `medusa-backup`, endpoint
`https://5e2b979c9eb1ba6a6a1f33ab5ac2082c.r2.cloudflarestorage.com` and prefix
`postgres/`. Emily fills only the blank backup token ID and secret on the VPS.
Use the `medusa-backup-rw` token only for this private bucket with list/get/put
access; it is separate from the `medusa-media-rw` application token. The
`medusa-media` bucket is used by the Medusa S3 file provider for product images
and is served through the configured public `R2_FILE_URL`. The `medusa-store`
bucket appears in historical acceptance notes but has no active backup env or
script target. Configure the bucket lifecycle rule
outside these scripts to expire `postgres/` objects after 30 days; the backup
script does not create that rule or delete objects itself.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `R2_BACKUP_ENDPOINT` | yes | — | `https://<account>.r2.cloudflarestorage.com` |
| `R2_BACKUP_BUCKET` | yes | — | Dedicated private R2 bucket |
| `R2_BACKUP_ACCESS_KEY_ID` | yes | — | Backup-only R2 access key ID |
| `R2_BACKUP_SECRET_ACCESS_KEY` | yes | — | Backup-only R2 secret |
| `R2_BACKUP_REGION` | no | `auto` | R2 S3 region |
| `R2_BACKUP_PREFIX` | no | `postgres/` | Object key prefix matching the lifecycle rule |
| `PRODUCTION_COMPOSE_PROJECT` | no | `b2c-medusa-production` | Compose project containing the production PostgreSQL service |
| `PRODUCTION_COMPOSE_FILE` | no | `<repo>/infra/production/compose.yaml` | Compose file |
| `PRODUCTION_ENV_FILE` | no | `<repo>/infra/production/.env` | Compose env file |

The R2 credential needs list/get/put access for the backup bucket. Delete
access is not needed by these scripts because retention is handled by the R2
lifecycle policy. A private bucket must not have public access, a public
custom domain, or an `r2.dev` public URL enabled.

## Restore Drill Contract

`scripts/production-postgres-restore-drill.sh` is intentionally separate from
the backup script and has no Compose or production-database code path:

1. Lists backups under `R2_BACKUP_PREFIX` and selects the newest `.dump` by
   `LastModified`, or uses the key passed with `--object-key`.
2. Downloads the `.dump` and matching `.dump.sha256` into a mode `0700`
   temporary directory with mode `0600` files, then verifies the SHA-256
   digest and `PGDMP` header before starting Docker.
3. Starts a uniquely named disposable PostgreSQL container with
   `--network none`, no published ports, and a dedicated temporary volume.
4. Runs `pg_restore --list`, then restores with `--no-owner --no-privileges
   --exit-on-error` into the isolated `restore_drill` database.
5. Verifies the restored database by counting user tables and requires at
   least `RESTORE_DRILL_MIN_TABLES` (default `1`).
6. Removes the container, volume, and temporary files on success, failure, or
   interruption. The active production database is never contacted.

The isolated container uses trust authentication only inside the
`--network none` container; it has no network, published ports, or production
credentials. Set `RESTORE_DRILL_POSTGRES_IMAGE` to an image matching the
production PostgreSQL major version if it is not `postgres:16.8-bookworm`.

### Usage

With the systemd examples installed, use:

```bash
sudo systemctl start medusa-postgres-backup.service
sudo systemctl start medusa-postgres-restore-drill.service
```

For a manual run, load the protected environment into the shell (do not put
secrets on the command line) and invoke the scripts from the repository root:

```bash
set -a
. /etc/medusa/postgres-backup.env
set +a
scripts/production-postgres-backup.sh
scripts/production-postgres-restore-drill.sh
scripts/production-postgres-restore-drill.sh --object-key postgres/medusa-postgres-20261221T023000Z.dump
```

`--object-key` is useful for drilling a specific historical backup; without
it, the drill selects the newest `.dump` under `R2_BACKUP_PREFIX`.

## Systemd Installation Example

The units assume the checkout is at `/opt/medusa` and run as the `medusa`
service user with Docker access. They invoke the scripts through `/usr/bin/bash`
so execution does not depend on copied executable-bit metadata. Adjust paths
and the user/group if needed.

```bash
sudo install -d -m 0700 -o medusa -g medusa /etc/medusa
sudo install -m 0600 -o medusa -g medusa \
  infra/production/backup/backup.env.example \
  /etc/medusa/postgres-backup.env
sudoedit /etc/medusa/postgres-backup.env

sudo install -m 0644 \
  infra/production/backup/systemd/medusa-postgres-backup.service \
  infra/production/backup/systemd/medusa-postgres-backup.timer \
  infra/production/backup/systemd/medusa-postgres-restore-drill.service \
  infra/production/backup/systemd/medusa-postgres-restore-drill.timer \
  /etc/systemd/system/

sudo chown medusa:medusa /opt/medusa/infra/production/.env
sudo chmod 0600 /opt/medusa/infra/production/.env
sudo -u medusa test -r /opt/medusa/infra/production/.env
sudo -u medusa test -r /etc/medusa/postgres-backup.env
sudo -u medusa test -x /usr/bin/bash
sudo -u medusa test -r /opt/medusa/scripts/production-postgres-backup.sh
sudo -u medusa test -r /opt/medusa/scripts/production-postgres-restore-drill.sh

sudo systemctl daemon-reload
sudo systemctl enable --now medusa-postgres-backup.timer
# Optional: enable the quarterly restore drill after validating a manual run.
sudo systemctl enable --now medusa-postgres-restore-drill.timer
sudo systemctl list-timers --all 'medusa-postgres-*'
```

The backup timer runs daily at 02:30 UTC with a randomized delay and
`Persistent=true`. The optional restore-drill timer runs quarterly at 03:30
UTC. Both write to the systemd journal. The backup service user must be able to
read the production `.env` because the backup script passes it to
`docker compose --env-file`. The restore drill does not read that Compose env,
but it still needs `/etc/medusa/postgres-backup.env` and Docker access.

## Safe Tests

The test suite uses local mock `docker` and `aws` executables and a temporary
fake bucket directory. It performs no Docker operations, R2 requests, or
remote writes and needs no credentials:

```bash
bash scripts/production-postgres-backup.test.sh
```
