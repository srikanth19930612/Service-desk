# Deploying SVNT Service Desk

This guide runs the service desk on one Linux server with Docker Compose. The stack in
[`docker-compose.prod.yml`](../docker-compose.prod.yml) has five services:

| Service | What it does |
| --- | --- |
| `db` | PostgreSQL 17. Not reachable from outside the server. |
| `migrate` | Applies database migrations, then exits. `web` and `worker` wait for it. |
| `web` | The Next.js app on port 3000 inside the Docker network. |
| `worker` | Background jobs: email out and in, SLA timers, auto-close, scheduled reports, contract reminders, preventive maintenance. |
| `caddy` | Takes HTTPS on ports 80 and 443, gets a certificate automatically, forwards to `web`. |

One image (built from the [`Dockerfile`](../Dockerfile)) serves `web`, `worker` and
`migrate`; it runs as the unprivileged `node` user.

## 1. What you need
- A Linux server with Docker Engine and the Compose plugin (`docker compose version`).
  2 CPUs and 4 GB of memory are enough for a few hundred technicians.
- A DNS name (for example `servicedesk.example.com`) pointing at the server, with ports 80
  and 443 open to your users. Caddy uses port 80 to obtain the certificate.
- SMTP details for outgoing mail and, for email-to-request, an IMAP mailbox.

## 2. First installation
```bash
git clone <repository> /opt/servicedesk && cd /opt/servicedesk
cp .env.deploy.example .env.deploy
chmod 600 .env.deploy
```
(The file is deliberately not called `.env.production`: Next.js reads that name by itself in
any production build, so it would leak Docker-only settings into a local `npm start`.)

Edit `.env.deploy`:
- `DOMAIN` and `APP_URL`: the public name (`APP_URL` with `https://`).
- `POSTGRES_PASSWORD`: a long random value (`openssl rand -base64 32`), and the same value
  inside `DATABASE_URL`.
- `APP_TIME_ZONE` and `TZ`: your working time zone, the same in both.
- `SMTP_*` / `IMAP_*`: your mail settings (section 4).
- `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`: the first administrator.

Start the stack and create the first administrator:
```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml run --rm migrate npm run db:seed
```
Sign in at `https://<DOMAIN>` and change the administrator's password under Account. Then
remove `SEED_ADMIN_PASSWORD` from `.env.deploy`; the seed never changes an existing
administrator's password, so it is not needed again.

The web server and worker check their settings when they start and stop with a clear
message if something is wrong (for example a missing `DATABASE_URL` or an unknown time
zone). Look at `docker compose -f docker-compose.prod.yml logs web worker` if a service keeps
restarting.

## 3. Upgrading
Back up first (section 5), then:
```bash
git pull
docker compose -f docker-compose.prod.yml up -d --build
```
`migrate` applies new migrations before `web` and `worker` start again. Migrations only add
or change what a release needs; they are applied in order and recorded in the database.

## 4. Email
- **Outgoing:** set `SMTP_HOST`, `SMTP_PORT` (587 for STARTTLS, 465 for TLS), `SMTP_USER`,
  `SMTP_PASSWORD` and `SMTP_FROM`. Without `SMTP_HOST`, emails are written to the worker log
  instead of being sent.
- **Incoming:** set `IMAP_*` to a mailbox used only by the service desk. New mail becomes a
  request; replies are threaded onto their request. Turn new requests from email off in
  Admin → Request settings if you only want replies.
- **Check the settings** without sending anything:
  ```bash
  docker compose -f docker-compose.prod.yml run --rm migrate npm run mail:check
  ```
  Add `-- --send you@example.com` to also send one test email.
- **Email commands** (technicians setting fields by email) are off by default. Turn them on
  only if the mailbox rejects mail that fails sender checks (SPF, DKIM and DMARC); otherwise a
  forged sender address could change requests.

## 5. Backups and restores
[`scripts/backup.sh`](../scripts/backup.sh) writes two files into `./backups`: a database
dump (`db-<time>.dump`) and the attachments (`storage-<time>.tar.gz`). It checks the dump can
be read and keeps 14 days (`KEEP_DAYS`).
```bash
scripts/backup.sh
# nightly, from cron:
15 2 * * *  cd /opt/servicedesk && scripts/backup.sh >> backups/backup.log 2>&1
```
Copy `backups/` to another machine or to object storage as well. A backup on the same disk
does not survive the loss of that disk.

To restore (this replaces the current data, so it needs `--yes`):
```bash
scripts/restore.sh backups/db-<time>.dump backups/storage-<time>.tar.gz --yes
```
What happens:
1. The backup is restored into a new, empty database (`servicedesk_restore`). If that
   fails, nothing has changed and the app keeps running.
2. The web server and worker stop, and the databases are swapped by renaming. The previous
   database is kept as `servicedesk_old_<time>` in case you need it; the script prints the
   command to drop it once you are satisfied.
3. The attachments are replaced with the backup's.
4. The stack starts with migrations first. Because the restored database holds exactly what
   the backup holds, a backup from an older version is brought up to date.

The job queue (schema `pgboss`) is not backed up: the worker recreates its schedules on
start. Practise a restore now and then on a spare server so you know it works.

## 6. Reverse proxy and TLS
The bundled Caddy service gets and renews certificates for `DOMAIN` by itself and sets the
headers the app needs. If you already run nginx or a load balancer instead:
- Forward `Host` and **`X-Forwarded-Host`** with the public name. Without it, every form is
  rejected (the browser's origin no longer matches the host the app sees).
- Forward `X-Forwarded-Proto` and set `X-Forwarded-For` to the client address.
- Set `TRUSTED_PROXY_COUNT` to the number of proxies in front of the app (1 for one nginx
  or Caddy). Sign-in throttling uses it to find the real client address.
- Allow request bodies of at least 30 MB (attachments are up to 25 MB per request).

[`deploy/nginx.conf.example`](../deploy/nginx.conf.example) shows a working nginx server
block. Remove the `caddy` service from the compose file and publish `web` on
`127.0.0.1:3000` in that case.

## 7. Security in place
- HTTPS with HSTS when `APP_URL` starts with `https://`; a Content Security Policy with a
  per-request nonce; frames, MIME sniffing and referrers restricted.
- Sessions in the database (only a hash of the token is stored), httpOnly, SameSite=Lax and
  Secure cookies; 12 hours idle and 7 days at most.
- Passwords hashed with bcrypt. Five wrong passwords lock an account for 15 minutes, 30
  failed sign-ins from one address in 15 minutes pause sign-ins from it, and one address can
  ask for at most 10 password reset emails an hour (3 per account per 15 minutes).
- Every server action and file download checks the user's permissions and record scope;
  sign-in redirects only go to pages on this site.
- The database has no published port; attachments live in a Docker volume and are only
  served through permission checks, always as downloads.

Keep `.env.deploy` readable by root only, keep the server patched, and allow only ports
22, 80 and 443 through the firewall.

## 8. Monitoring and logs
- `https://<DOMAIN>/api/health` answers `{"status":"ok"}` when the app can reach the
  database; point your uptime monitor at it. Docker also uses it as the container health
  check.
- Logs: `docker compose -f docker-compose.prod.yml logs -f web worker caddy`. The worker logs
  one line per job run.
- Admin → Audit log records sign-ins, failed sign-ins and administrative changes.

## 9. Time zone
`APP_TIME_ZONE` is the default zone for dates where no site applies; `TZ` is the zone of the
server processes, in which date-and-time form fields are read. Keep them equal. Sites,
freeze windows and maintenance schedules carry their own zones on top of this.

## 10. Troubleshooting
| Symptom | Cause |
| --- | --- |
| Forms fail and the web log mentions server actions or origins | The proxy does not send `X-Forwarded-Host` (section 6). |
| Everyone is told to wait after failed sign-ins | `TRUSTED_PROXY_COUNT` is wrong, so all users look like one address. |
| `web` or `worker` restarts at once | A configuration error; the first log lines say which setting. |
| Emails are not sent | `SMTP_HOST` is empty or wrong; run `npm run mail:check` (section 4). |
| Times are an hour or more off | `TZ` / `APP_TIME_ZONE` differ or are unset (section 9). |
