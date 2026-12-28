# Deploying SVNT Service Desk

This guide runs the service desk on one Linux server with Docker Compose. The stack in
[`docker-compose.prod.yml`](../docker-compose.prod.yml) has six services:

| Service | What it does |
| --- | --- |
| `db` | PostgreSQL 17. Not reachable from outside the server. |
| `db-role` | Makes the database role the app signs in as and hands it the database, then exits. `migrate` waits for it. |
| `migrate` | Applies database migrations, then exits. `web` and `worker` wait for it. |
| `web` | The Next.js app on port 3000 inside the Docker network. |
| `worker` | Background jobs: email out and in, SLA timers, auto-close, scheduled reports, contract reminders, preventive maintenance. |
| `caddy` | Takes HTTPS on ports 80 and 443, gets a certificate automatically, forwards to `web`. |

One image (built from the [`Dockerfile`](../Dockerfile)) serves `web`, `worker` and
`migrate`; it runs as the unprivileged `node` user.

Every command below passes the settings file with `--env-file .env.deploy`. Compose stops with
a message without it. The database receives only its own password from that file and Caddy
only `DOMAIN`; `web`, `worker` and `migrate` receive the rest.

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
- `DOMAIN` and `APP_URL`: the public name. `APP_URL` must start with `https://`: the app
  refuses to start with `http://`, except on the server itself (`*.localhost`).
- `POSTGRES_PASSWORD`: a long random value (`openssl rand -hex 32`). It is the password of the
  database superuser, which the app never uses.
- `DATABASE_URL`: put a second, different value (`openssl rand -hex 32`) in place of `CHANGE_ME`.
  It is the password of `servicedesk_app`, the app's own database role. The `db-role` step makes
  that role at the first start.
- `APP_TIME_ZONE` and `TZ`: your working time zone, the same in both.
- `SMTP_*` / `IMAP_*`: your mail settings (section 4).
- `SETTINGS_SECRET_KEY`: required. 32 random bytes as base64
  (`openssl rand -base64 32`). It seals the mail server passwords, Microsoft secrets and
  two-factor sign-in secrets kept in the database. Keep a copy with your backups, away from the
  server: if it is lost, those have to be entered or set up again.
- `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`: the first administrator.

Check that the lock file installs on Linux, then start the stack and create the first
administrator:
```bash
scripts/check-lockfile.sh
docker compose --env-file .env.deploy -f docker-compose.prod.yml up -d --build
docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm migrate npm run db:seed
```
Sign in at `https://<DOMAIN>` and change the administrator's password under My account (the menu behind your initials). Then
remove `SEED_ADMIN_PASSWORD` from `.env.deploy`; the seed never changes an existing
administrator's password, so it is not needed again. The app warns at every start while it is
still there.

**A forgotten password, or no administrator at all.** `scripts/reset-password.ts` sets a new
password for one account from the server, at a hidden prompt (nothing on screen, in shell history
or in a file). It clears lockouts, signs the account out everywhere and writes an audit entry, like
the emailed reset link. When the account does not exist it offers to create it as an
Administrator, which needs the seed's roles: run the seed first on a new database. The image does
not contain `scripts/`, so mount the file:
```bash
docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm \
  -v "$PWD/scripts/reset-password.ts:/app/reset-password.ts:ro" \
  migrate node_modules/.bin/tsx reset-password.ts admin@example.com
```

**Loading request choices from a file.** `scripts/load-request-choices.ts` adds categories, sub
categories, items and makes from a CSV file, and with `--form` the additional fields and the portal
form of the two default templates. Without `--apply` it only lists what it would do. It can be run
again: what is there stays as it is, switched off or renamed values included. Take a backup first,
and keep the file out of the code folder:
```bash
docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm \
  -v "$PWD/scripts/load-request-choices.ts:/app/load-request-choices.ts:ro" -v "/path/to/choices.csv:/tmp/choices.csv:ro" \
  migrate node_modules/.bin/tsx load-request-choices.ts /tmp/choices.csv --form
```
The options and the file's columns are described at the top of the script and in
`src/lib/requests/category-load.ts`.

The web server and worker check their settings when they start and stop with a clear
message if something is wrong (for example a missing `DATABASE_URL` or an unknown time
zone). Look at `docker compose --env-file .env.deploy -f docker-compose.prod.yml logs web worker` if a service keeps
restarting.

## 3. Upgrading
[`scripts/upgrade.sh`](../scripts/upgrade.sh) does the whole upgrade and checks the desk
afterwards. Run it in the installation's folder, as the user who owns it:
```bash
scripts/upgrade.sh /tmp/servicedesk-<date>.bundle   # from a release bundle
scripts/upgrade.sh                                  # from the repository the folder was cloned from
```
What it does, in order. A step that fails ends the upgrade, and what was done so far is undone:

1. Reads the new version, and checks that the desk is well now. Nothing changes yet.
2. Backs up with `scripts/backup.sh` (section 5). Without a backup it does not go on.
3. Keeps what going back needs in `backups/upgrade`: the version, `.env.deploy` and the image
   (`servicedesk:before-upgrade`).
4. Moves the code to the new version and builds its image. The desk stays up.
5. Tries the new image on a copy of that backup (`scripts/restore-drill.sh`), so its migrations
   run there first and not on the live data.
6. Starts the new version. The desk is away for some seconds.
7. Checks the desk: every service runs and none keeps restarting, `db-role` and `migrate` ended
   well, `web` reports the new version, and the sign-in page and the health check answer at
   `APP_URL`, the way people reach them, with the certificate checked.

When a check in step 7 fails, the script starts the version from before again and checks that one
the same way. It ends with one of these lines, and with this exit code:

| Last line | Exit code | The desk |
| --- | --- | --- |
| `UPGRADED from ... to ...` | 0 | Runs the new version. |
| `NOT UPGRADED` | 1 | Was never restarted. The build or the copy of the backup failed. |
| `WENT BACK` | 1 | Runs the version from before again, and answers. |
| `THE DESK DOES NOT ANSWER`, or `GOING BACK DID NOT FINISH` | 2 | Needs you now. |

Everything is written to `backups/upgrade/upgrade-<time>.log`, also what the build and the
services said. A dropped SSH session does not stop the upgrade.

**Going back does not change the database.** Migrations the new version applied stay, and the
version from before then runs on them. That brings the desk back, but that version was not made
for them. The script says how many there are. Upgrade again once the fault is fixed. If the old
version misbehaves meanwhile, restore the backup from step 2 (section 5); the script names it. A
restore loses what was entered since, so the script leaves it to you.

Two more commands:
```bash
scripts/upgrade.sh --check   # only the checks of step 7; changes nothing
scripts/upgrade.sh --back    # back to the version before the last upgrade, by hand
```
Use `--check` after any change on the server. Use `--back` when the upgrade passed its checks
but people find a fault later; the same holds for the database as above.

Settings, as environment variables: `UPGRADE_WAIT` (seconds the checks may take, default 300),
`UPGRADE_DRILL=0` (leave out step 5), `UPGRADE_MIN_FREE_GB` (free disk needed, default 5).
`scripts/upgrade.sh --force <bundle>` goes on although the desk does not pass its checks now,
or builds and starts the version that is already here.

When a release asks for a change in `.env.deploy`, keep a copy of the file, make the change, then
run the script. Going back puts the file back as it was when the script started.

An installation from before 21 December 2026 does not have the script yet. Copy it to the server
beside the bundle and run it from there that once, in the installation's folder:
`bash /tmp/upgrade.sh /tmp/servicedesk-<date>.bundle`. It does not matter where the script is.

**By hand, without the script.** Back up first (section 5), then:
```bash
git pull
scripts/check-lockfile.sh
APP_VERSION=$(git describe --always --dirty) docker compose --env-file .env.deploy -f docker-compose.prod.yml up -d --build
scripts/upgrade.sh --check
```
Do not set a stricter `umask` for these commands: the proxy has no extra rights and must be able
to read `deploy/Caddyfile` as anybody would. Caddy reads that file only when it starts, so after a
release that changes it, run `... restart caddy` as well. The script does both.

`APP_VERSION` is the version Setup > System status shows; without it, it shows the version in
`package.json`. `scripts/check-lockfile.sh` runs `npm ci --dry-run` in the Linux node image with only
`package.json` and `package-lock.json`. It fails when the lock file lacks packages Linux needs
(npm on Windows can drop them), before the image build would; the script says how to repair it.
`migrate` applies new migrations before `web` and `worker` start again. Migrations only add
or change what a release needs; they are applied in order and recorded in the database.

**Once, on a desk installed before 18 December 2026: give the app its own database role.** Until
then the app signed in as the database superuser, so a flaw in it, or a backup someone had changed,
could have run commands in the database container. After `git pull` and before `up`, point
`DATABASE_URL` at the new role with a new password; leave `POSTGRES_PASSWORD` as it is:
```bash
sed -i "s#^DATABASE_URL=.*#DATABASE_URL=\"postgresql://servicedesk_app:$(openssl rand -hex 32)@db:5432/servicedesk?schema=public\"#" .env.deploy
```
Then start the stack as above, and save the changed `.env.deploy` where you keep its copy. The
`db-role` step makes the role and hands it the database before the migrations run, all or nothing;
it tries again if the desk is busy. Do not leave the change out: if `DATABASE_URL` still names the
superuser, that step stops with a message saying so (`... logs db-role`). The database is untouched,
but `web` and `worker` stay down until you make the change and run `up` again. Databases kept by an
earlier restore (`servicedesk_old_<time>`) stay the superuser's.

## 4. Email
- **Outgoing:** set `SMTP_HOST`, `SMTP_PORT` (587 for STARTTLS, 465 for TLS), `SMTP_USER`,
  `SMTP_PASSWORD` and `SMTP_FROM`, or set the server in Setup > Mail server settings. With no
  outgoing server, mail waits in the queue, unsent, and goes out once one is set; Setup and
  the worker log say so.
- **Incoming:** set `IMAP_*` to a mailbox used only by the service desk. New mail becomes a
  request; replies are threaded onto their request. Turn new requests from email off in
  Setup > Helpdesk > Request settings if you only want replies.
- **Check the settings** without sending anything:
  ```bash
  docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm migrate npm run mail:check
  ```
  Add `-- --send you@example.com` to also send one test email.
- **Email commands** (technicians setting fields by email) are off by default. Turn them on
  only if the mailbox rejects mail that fails sender checks (SPF, DKIM and DMARC); otherwise a
  forged sender address could change requests.

## 5. Backups and restores
[`scripts/backup.sh`](../scripts/backup.sh) writes three files into `./backups`: a database
dump (`db-<time>.dump`), the attachments (`storage-<time>.tar.gz`) and the SHA-256 of both
(`sha256-<time>.txt`). It checks the dump can be read and the attachments hold only files and
folders, records the backup in the database (Setup > System status lists the newest, and
warns when it is more than 2 days old; with a schedule in Setup > Backups, when it is older than the
longest gap between two scheduled backups plus a day), and keeps 14 days (`KEEP_DAYS`).
It never deletes the two newest backups, nor any file it did not write.

**Backups on the schedule set in Setup > Backups (recommended).** An administrator chooses
there when backups run (every day or on chosen days, at a time in the desk's zone), how many days
they are kept, and the folder they go into; "Back up now" asks for one at once. The app cannot
make a backup itself: the server's backup timer does, so install it once, from cron:
```bash
*/5 * * * *  cd /opt/servicedesk && scripts/backup.sh --queue >> backups/backup.log 2>&1
```
Every five minutes it checks in (Setup > Backups shows when it last did; System status calls it a
problem when backups are scheduled and it stops), and makes any backup the schedule or "Back up
now" asked for. A backup it cannot make is marked failed on Setup > Backups with the reason.

The folder is the installation's own `backups` unless the server's owner allows others: list
them in `.env.deploy`, separated by `:`, and restart the stack (`up -d`):
```bash
BACKUP_FOLDERS=/mnt/backups:/srv/servicedesk-backups
```
The server's owner also sets the fewest days backups may be kept, so that Setup rights are not
enough to have older ones deleted: `BACKUP_MIN_KEEP_DAYS` in `.env.deploy`, 7 when it is empty. The
timer applies it where it deletes, whatever the database says. `KEEP_DAYS` given to `scripts/backup.sh`
by hand or in cron is the owner's own choice and is not limited.

An administrator can then choose any folder inside one of these. Temporary and system folders
(`/tmp`, `/etc`, `/usr` and the like) are never allowed, and the timer checks the folder again,
links resolved, before it writes. Mount a second disk or a network share there to keep backups
off the system disk.

Each backup records its folder, so `scripts/restore-drill.sh` and `scripts/backup-offsite.sh`, run
without `BACKUP_DIR`, use the folder of the newest backup. They check it as the timer does, and stop
with a message when it is neither the installation's own `backups` nor inside `BACKUP_FOLDERS`: list it
there, or give `BACKUP_DIR` yourself. After the folder is changed, the
backups left in the old one are no longer deleted after their days: remove them by hand once the
new folder holds enough.

The off-site copy can be part of the schedule (Phase 382): list the Azure storage accounts that may be
used in `BACKUP_OFFSITE_ACCOUNTS` in `.env.deploy` (separated by ":"), restart the stack, and switch the
copy on in Setup > Backups. The timer then runs `scripts/backup-offsite.sh` right after each backup and the
page shows each copy's outcome. It needs the Azure CLI on the server and the VM's managed identity with the
role Storage Blob Data Contributor on the container (docs/SERVER-SETUP-AZURE.md, step 8). Without it, run
the copy from cron on its own line, an hour after the scheduled time (for backups at 02:15:
`15 3 * * *  cd /opt/servicedesk && BACKUP_STORAGE_ACCOUNT=<account> scripts/backup-offsite.sh >> backups/backup.log 2>&1`).

**Without the schedule**, run the script nightly from cron instead (do not use both):
```bash
scripts/backup.sh
# nightly, from cron:
15 2 * * *  cd /opt/servicedesk && scripts/backup.sh >> backups/backup.log 2>&1
```
Copy `backups/` to another machine or to object storage as well. A backup on the same disk
does not survive the loss of that disk. On Azure, `scripts/backup-offsite.sh` uploads them to a
storage container with the VM's own identity (docs/SERVER-SETUP-AZURE.md, step 8).

**A copy on a shared folder or NAS (Phase 396).** Mount the share on the server with an account of
its own that can write only there, and name the folder in `.env.deploy`:
```bash
BACKUP_COPY_DIR="/mnt/backups/servicedesk"
BACKUP_COPY_KEEP_DAYS="90"      # empty: 90; 0: for ever
```
For a Windows share, install `cifs-utils`, keep the account's name and password in a file only root can
read (`/root/.servicedesk-share`, lines `username=` and `password=`, mode 600), and add this line to
`/etc/fstab` (one line; put the server, the share and the user that runs cron in place of the names):
```
//nas/backups  /mnt/backups  cifs  credentials=/root/.servicedesk-share,uid=sdadmin,gid=sdadmin,file_mode=0600,dir_mode=0700,seal,_netdev,nofail  0  0
```
Then `sudo mkdir -p /mnt/backups && sudo mount /mnt/backups && mkdir -p /mnt/backups/servicedesk`, and try it:
`scripts/backup-copy.sh`. No restart is needed.
- The backup timer copies after each backup it makes, and Setup > Backups shows each copy's outcome.
- Each file is read back and compared before it gets its name, and nothing there is overwritten.
- A folder on the server's own disk is refused: that is what a share that is not mounted looks like.
- The backups hold every request and password hash. Give nobody else rights to the folder. Keep
  `SETTINGS_SECRET_KEY` somewhere else: with it, the saved mail and Microsoft passwords can be opened.

**Encrypted backups (Phase 413, off until you turn it on).** A backup holds every request, every
address and every password hash, in files anyone who gets hold of them can read. With a passphrase
the two files are encrypted (GnuPG, AES-256, with a check that the file was not changed) and named
`db-<time>.dump.gpg` and `storage-<time>.tar.gz.gpg`: in the backup folder, on the shared folder,
in Azure storage, and the copies of the database's archive on the share. Make the passphrase once,
in a file only the account that runs the backups can read, outside every backup folder:
```bash
sudo install -d -m 700 -o "$USER" /etc/servicedesk
( umask 077; head -c 48 /dev/urandom | base64 > /etc/servicedesk/backup-passphrase )
```
and name the file in `.env.deploy` (no restart is needed; the next backup is encrypted):
```bash
BACKUP_PASSPHRASE_FILE="/etc/servicedesk/backup-passphrase"
```
- **Keep a copy of the passphrase off the server**, where you keep `SETTINGS_SECRET_KEY`: a password
  manager, or paper in a safe. Without it nobody can open the backups, you included, and the day
  the server is lost is the day you need them. Never keep it on the share beside the copies.
- The script refuses a passphrase file that is missing, shorter than 24 characters, readable by
  others (`chmod 600`), a link, or inside the backup folder, and then makes no backup at all rather
  than a plain one. Setup > System status shows "Backup encryption", and Setup > Backups says it too.
- Backups made before stay as they are, readable, until their days are over. Delete them sooner if
  you must (`db-*.dump`, `storage-*.tar.gz`), once an encrypted backup has passed the restore drill.
- `scripts/restore.sh`, the restore drill and `scripts/recover-to.sh` open an encrypted backup with
  the same setting. They write the opened copies to `/tmp` (set `BACKUP_TMP` for a folder with more
  room) and remove them when they end. On a new server: install `gnupg`, put your copy of the
  passphrase in a file as above, name it in `.env.deploy`, then restore as usual.
- By hand, anywhere, with nothing of this desk: `gpg --decrypt --output db.dump db-<time>.dump.gpg`.
- Run the restore drill after turning this on: it proves that the passphrase on the server opens the
  backup. To change the passphrase, replace the file: later backups use the new one, so keep the old
  one until the backups made with it are gone.

**Recovery to the minute (Phase 396, off until you turn it on).** A nightly backup loses up to a day.
With `DB_ARCHIVE="on"` in `.env.deploy` the database also keeps its log of changes, in pieces of at most
five minutes, and any minute of the last 7 days (`DB_ARCHIVE_DAYS`) can be brought back. Turning it
on restarts the database at the next `up -d`, so do it at a quiet hour. It needs the backup timer, which makes a
full copy a day and copies everything to `BACKUP_COPY_DIR/wal` when that is set.
```bash
scripts/recover-to.sh "2026-12-21 14:30"     # in the desk's time zone; or "latest"
scripts/recover-to.sh latest --from /mnt/backups/servicedesk/wal     # the server itself was lost
```
The live desk is not touched: the database is rebuilt beside it and written as an ordinary backup in
`backups/recovered`. The last lines give the `scripts/restore.sh` command that puts it in place.
- Everything entered after the chosen minute is lost when it is put in place. For a few deleted
  records, look them up in the recovered copy instead.
- The archive is on the server's disk until it is copied. System status warns when the database can no
  longer write to it: the log then piles up and would fill the disk in the end.
- From a lost server at most the last ten minutes are missing: five until the log is written out and five until it is copied.

To restore (this replaces the current data, so it needs `--yes`):
```bash
scripts/restore.sh backups/db-<time>.dump backups/storage-<time>.tar.gz --yes
```
What happens:
1. The files are compared with the SHA-256 recorded in the live desk's database and in
   `sha256-<time>.txt` beside them; keep that file with the other two. If one differs, or the
   attachments hold anything but files and folders, the restore stops and nothing has changed. A
   backup made before checksums were recorded restores with a note. `SKIP_CHECKSUM=1` in front of
   the command restores a file that differs: only when you know why it does.
2. The backup is restored into a new, empty database (`servicedesk_restore`), as the app's own
   database role: a backup someone has changed can do no more than the app itself. If that
   fails, nothing has changed and the app keeps running.
3. The web server and worker stop, and the databases are swapped by renaming. The previous
   database is kept as `servicedesk_old_<time>` in case you need it; the script prints the
   command to drop it once you are satisfied.
4. The attachments are replaced with the backup's.
5. The stack starts with migrations first. Because the restored database holds exactly what
   the backup holds, a backup from an older version is brought up to date.

The job queue (schema `pgboss`) is not backed up: the worker recreates its schedules on
start.

**Restore drill.** Prove a backup restores without touching the live desk:
```bash
scripts/restore-drill.sh                       # the newest backup, in the folder it was written to
DRILL_KEY_FILE=/safe/place/settings-key.env scripts/restore-drill.sh   # with the key copy you keep
```
- It restores the backup into a throwaway copy (`docker-compose.drill.yml`, project
  `servicedesk-drill`): its own database and volumes, a web server on 127.0.0.1:3400, no
  worker. The copy holds the live desk's mail servers and webhooks, and nothing in it may
  send, poll or call out.
- The checks:
  - the files are the ones that were backed up (SHA-256), with no links among the attachments;
  - the database restores in one transaction, stopping at the first error;
  - migrations bring it to this version;
  - every attachment row has its file, and the archive's files all came back;
  - the settings key opens the saved passwords and keys;
  - the copy's health check and sign-in page answer.
- It times the restore, writes `backups/drill-<backup>-<time>.md`, records the result on
  Setup > System status, and removes the copy. It ends with 0 when the drill passed, 1 when not.
- `DRILL_KEY_FILE` says where `SETTINGS_SECRET_KEY` is read from (default `.env.deploy`), never
  printed. Point it at the copy you keep with the backups to prove that copy works.
- `DRILL_IMAGE=<tag>` tries a newly built image on a backup before you upgrade.
  `DRILL_RECORD=0` leaves no record.

Run it before launch, now and then after that, and after every upgrade.

## 6. Reverse proxy and TLS
The bundled Caddy service gets and renews certificates for `DOMAIN` by itself and sets the
headers the app needs. It serves HTTPS only and redirects `http://` to `https://`. If you
already run nginx or a load balancer instead:
- Forward `Host` and **`X-Forwarded-Host`** with the public name. Without it, every form is
  rejected (the browser's origin no longer matches the host the app sees).
- Forward `X-Forwarded-Proto` and set `X-Forwarded-For` to the client address.
- Set `TRUSTED_PROXY_COUNT` to the number of proxies in front of the app (1 for one nginx
  or Caddy). Sign-in throttling, the request limit and `SETUP_ALLOWED_ADDRESSES` (section 7) use it
  to find the real client address. Too high a number lets a visitor choose their own address.
- Allow request bodies of at least 30 MB (attachments are up to 25 MB per request).

[`deploy/nginx.conf.example`](../deploy/nginx.conf.example) shows a working nginx server
block. Remove the `caddy` service from the compose file and publish `web` on
`127.0.0.1:3000` in that case.

## 7. Security in place
- HTTPS only, with HSTS (`APP_URL` must start with `https://`); a Content Security Policy
  with a per-request nonce; frames, MIME sniffing and referrers restricted.
- Sessions in the database (only a hash of the token is stored), httpOnly, SameSite=Lax and
  Secure cookies; 12 hours idle and 7 days at most.
- Passwords hashed with bcrypt. Five wrong passwords from one address hold that address back
  from the account for 15 minutes; twenty from anywhere lock the account for 15 minutes and
  mail its owner. Thirty failed sign-ins from one address in 15 minutes pause sign-ins from
  it, and one address can ask for at most 10 password reset emails an hour (3 per account per
  15 minutes). Every failed sign-in gets the same answer.
- Two-factor sign-in with an authenticator app, which Setup can require of administrators,
  technicians or everyone (docs/TWO-FACTOR-SIGN-IN.md).
- Every server action and file download checks the user's permissions and record scope;
  sign-in redirects only go to pages on this site.
- **Setup from the office only (optional).** `SETUP_ALLOWED_ADDRESSES` in `.env.deploy` lists the
  addresses and ranges Setup rights count from, such as `"203.0.113.7, 198.51.100.0/24"`. From
  anywhere else an administrator can still use the desk, but not Setup, nor what Setup rights allow
  outside it (licence keys, removing announcement comments, the exports). Empty: from anywhere.
  - Use the public address of the office or its VPN. An administrator who is refused sees the
    address the server saw on the page that refuses them.
  - Include both the IPv4 and the IPv6 address if the office has both.
  - A wrong list shuts everyone out of Setup, never out of the server: correct it in `.env.deploy`
    and run `up -d` again. The app does not start with an entry it cannot read.
  - Two-factor sign-in is still required of administrators who are elsewhere.
- **A limit on requests.** One address may make 600 requests a minute, and each signed-in person 3000
  of their own, so a whole office behind one address is not held back. More are answered with
  "Too many requests" (429) until the minute is over, and the web log names the address once a
  minute. `RATE_LIMIT_PER_MINUTE` changes the 600, and the other with it; 0 turns both off. This
  stops a script, not a large attack from many addresses: for that, put Azure Front Door or a
  similar service in front.
- **The API** (`/api/v1`, see `docs/API.md`) is closed until someone makes a key in Setup > API
  keys. One key may make 120 calls a minute (`API_RATE_PER_MINUTE`; 0 turns that off) and its
  alarms may open 30 requests an hour (`API_ALARM_REQUESTS_PER_HOUR`). Calls without a valid key
  are held to 20 a minute from one address. A key is not asked for a second factor: give each key
  a technician account of its own with only the rights it needs, an end date, and revoke it when
  the other system is retired.
- The containers run without root rights to gain (`no-new-privileges`), without the kernel's
  privileges they do not need (`cap_drop`), and with a read-only file system, except the database's.
- The database has no published port, and receives none of the app's secrets; attachments
  live in a Docker volume and are only served through permission checks, always as
  downloads.
- **A sign-in from a new browser is told to the person.** The desk keeps the browser and system
  each person signs in from (not their versions). A sign-in from another one puts a notice under
  the bell, with the address it came from, and mails a technician; a requester gets the notice
  only. The first browser an account is seen on is kept without a word, so nobody hears of this
  the day it starts. Each one is in Setup > Audit log as "login.new_device".
- **A privacy notice (optional).** Setup > Privacy settings holds a notice in your own words: what
  the desk keeps about people, why, for how long and whom to ask. While it is on, each person who
  is asked reads it and ticks a box before they go on, once per version, and the audit log keeps
  who did and when. Anyone can read it at `/privacy-notice`. Requesters are customers: switch it
  on for them when you are ready for them to see it.
- **An access review every 90 days.** Setup > Access review lists everyone who can do more than a
  requester, with their roles, Setup rights, way of signing in and last sign-in, and flags the
  accounts to look at. Below them it lists the API keys that still work, and flags a key with no
  end date, one no system has used for 90 days, and one whose person is no longer an active
  technician. Turn off or trim what is no longer needed, then press "Record this review":
  the date, your name and the counts are kept as proof for an audit. System status shows when the
  next one is due.
- **A security contact (optional).** `SECURITY_CONTACT` in `.env.deploy` is an email address or
  an https page. When set, `/.well-known/security.txt` names it, so that someone who finds a
  weakness knows whom to tell. Use a mailbox that is read, not a person's own address.
- Nothing is sent in clear text: webhooks call https only (a host in `WEBHOOK_ALLOWED_HOSTS` may
  be called over plain http), and Setup > Mail server refuses to sign in to a server with
  Security "None".
- Webhooks never call the server itself or the internal network (unless
  `WEBHOOK_ALLOWED_HOSTS` allows it), and mail servers set in Setup cannot be the server itself
  or an address where a cloud answers its machines (link-local, 168.63.129.16). The address is
  checked at every connection, not only when the server is saved, so a name that later leads there
  is refused too: the mail waits, with the reason. Servers set with `SMTP_*` and `IMAP_*` in
  `.env.deploy` are yours to choose and are not checked.

Keep `.env.deploy` readable by root only, keep the server patched, and allow only ports
22, 80 and 443 through the firewall.

## 8. Monitoring and logs
- **Setup > Data > System status** shows each check, every scheduled job's last run and last
  error, the version, pending migrations and the newest backups. The worker runs the checks
  every 5 minutes:
  - the worker itself (a job started in the last 10 minutes);
  - outgoing mail (mail waiting more than 30 minutes, or given up on in the last 24 hours);
  - the incoming mailbox (3 failed reads in a row, or settings that cannot be used);
  - the Microsoft Entra sync (the last run failed, or the nightly run is 2 days late);
  - backups (the newest older than 2 days, or with a schedule in Setup > Backups older than the longest gap
    between two scheduled backups plus a day; none recorded 2 days after this check started; in
    production, the backup timer not checked in for 15 minutes while a schedule is on);
  - the attachment storage disk (85% full or more);
  - scheduled jobs that keep failing, and unexpected errors in the desk (Phase 396);
  - the copy of the backups off the server, and the log for recovery to the minute;
  - the site certificate, and the dates written down under "Dates to watch".
- **Alerts.** A problem seen on two checks in a row is announced once to everyone whose role
  may manage Setup > Data: in the bell and by mail. Outgoing mail problems go to the bell
  only, since that mail would wait in the same queue. One more notice says when it is
  resolved. The System log keeps both.
- **Alerts in Teams (Phase 396).** In the Teams channel, open Workflows, choose "Send webhook alerts to
  a channel" and copy the address it gives. Paste it in Setup > Data > System status, "Alert channel",
  switch it on and press "Send a test". The address is kept sealed and is never shown again: whoever has
  it can post to the channel. A post says what the notice in the bell says. Mail for the
  same alert goes out as before, so one of them failing does not silence the other.
- **The server's own watch (Phase 396).** The alerts above come from the desk itself, so they stop when
  the desk stops. `scripts/watchdog.sh` runs beside it, from cron, and posts to a Teams webhook when the
  desk does not answer or the server's disk is 90% full, and once more when it is well again:
  ```bash
  */5 * * * *  cd /opt/servicedesk && scripts/watchdog.sh >> backups/watchdog.log 2>&1
  ```
  Put the webhook address in `WATCHDOG_URL` in `.env.deploy` and try it with `scripts/watchdog.sh --test`.
- **Dates to watch (Phase 396).** Write down there what ends on a day the desk cannot see, first of all the
  client secrets made in Microsoft Entra ID: when one ends, sign-in or mail stops. The desk warns 21 days before.
- **Errors in the desk (Phase 396).** Setup > Data > System status lists the unexpected errors of the web
  server and the worker: where, what, how often, and the reference the error page showed the person. They are kept in
  the desk's own database, without what people typed, searched or looked at, and with mail addresses taken out.
- **From outside.** Nothing on the server can warn anyone when the whole server is down. Point
  an outside uptime monitor at `https://<DOMAIN>/api/health?worker=required`: it answers 200
  while the database answers and the worker ran a job in the last 10 minutes, and 503
  otherwise. Plain `/api/health` answers 200 whenever the database answers (Docker's container
  health check uses it) and says `"worker": "ok"`, `"late"` or `"unknown"`; neither tells
  anything else.
- Logs: `docker compose --env-file .env.deploy -f docker-compose.prod.yml logs -f web worker caddy`. The worker logs
  one line per job run.
- **The access log (Phase 414).** Every request the proxy served (time, address, method, path,
  answer) is written to the volume `caddy_logs` and kept 180 days, in files of 50 MB at most.
  Read the newest with
  `docker compose --env-file .env.deploy -f docker-compose.prod.yml exec caddy tail -n 100 /var/log/caddy/access.log`,
  and copy them all out with `docker compose ... cp caddy:/var/log/caddy ./access-logs`. They hold
  addresses of people, so treat a copy as you treat a backup.
- Admin → Audit log records sign-ins, failed sign-ins and administrative changes. Nothing in it can
  be deleted. Setup > System log keeps its entries 180 days at least (Setup > Data retention sets a
  longer period, never a shorter one), and nobody deletes one by hand (Phase 414).
- **Load test before launch.** `npm run load` starts a separate copy of this setup
  (`docker-compose.load.yml`, its own database and ports on 127.0.0.1) and tests it with many
  people at once; docs/LOAD-TEST.md has the steps. It never touches the production stack, and
  it refuses a database it did not seed itself, so never restore a production backup into it.

## 9. Time zone
`APP_TIME_ZONE` is the default zone for dates where no site applies; `TZ` is the zone of the
server processes, in which date-and-time form fields are read. Keep them equal. Sites,
freeze windows and maintenance schedules carry their own zones on top of this.

## 10. Troubleshooting
| Symptom | Cause |
| --- | --- |
| Forms fail and the web log mentions server actions or origins | The proxy does not send `X-Forwarded-Host` (section 6). |
| Everyone is told to wait after failed sign-ins | `TRUSTED_PROXY_COUNT` is wrong, so all users look like one address. |
| `web` or `worker` restarts at once | A configuration error, for example an `http://` `APP_URL` or no `SETTINGS_SECRET_KEY`; the first log lines say which setting. |
| Compose says to run with `--env-file .env.deploy` | The settings file was not passed; add `--env-file .env.deploy` to the command. |
| The image build fails at `npm ci` | The lock file lacks packages Linux needs; run `scripts/check-lockfile.sh` and follow its repair line. |
| After an upgrade nobody reaches the desk, and `caddy` restarts with "permission denied" for its Caddyfile | The file was written for its owner only (a strict `umask` during `git pull`). `chmod 644 deploy/Caddyfile`, then `... restart caddy`. `scripts/upgrade.sh` prevents it (section 3). |
| A change in `deploy/Caddyfile` has no effect | Caddy reads the file only when it starts: `... restart caddy`. |
| System status says the worker is late | The `worker` container stopped or is stuck: `docker compose --env-file .env.deploy -f docker-compose.prod.yml logs worker`, then `restart worker`. |
| System status says no backup is recorded | `scripts/backup.sh` is not in cron, or it cannot reach the database to record the backup (its log says so). |
| Emails stay queued | No outgoing server is set: set `SMTP_HOST` or Setup > Mail server settings; run `npm run mail:check` (section 4). |
| Times are an hour or more off | `TZ` / `APP_TIME_ZONE` differ or are unset (section 9). |

## 11. Passwords (the vault)
The desk can keep the logins of customers' systems (Passwords in the menu). It is **off until you
give it a key of its own**, `VAULT_KEY`, and the rest of the desk runs the same either way.

To switch it on, on the server, in the desk's folder. Copy one block at a time and read its answer
before the next one. **Setup > Password manager** in the desk shows the same commands while it is
off, to administrators of the whole desk.

**1. Make the key.** It is written into the settings file. A desk that has a key already is left alone:
a second key would close every password kept so far.

```sh
if grep -q '^VAULT_KEY="\?[^"[:space:]]' .env.deploy; then
  echo "STOP: this desk already has a vault key. Nothing was changed."
else
  sed -i '/^VAULT_KEY=/d' .env.deploy
  printf '\nVAULT_KEY="%s"\n' "$(openssl rand -base64 32)" >> .env.deploy
  grep -Ecx 'VAULT_KEY="[A-Za-z0-9+/]{43}="' .env.deploy
fi
```

It must answer `1`. With any other answer stop: nothing is switched on, and the desk runs as before.

**2. Keep a copy of the key.** This shows it:

```sh
grep '^VAULT_KEY=' .env.deploy
```

Save the 44 characters between the quotes in two places that are not this server and not where its
backups go (a password manager, a sealed envelope in the safe). To be sure that a saved copy is right,
paste this one line alone, then paste the copy; nothing is shown while you paste, and it answers
`SAME` or `DIFFERENT`:

```sh
read -rsp "Paste your saved copy of the key: " k; echo; [ "VAULT_KEY=\"$k\"" = "$(grep '^VAULT_KEY=' .env.deploy)" ] && echo "SAME" || echo "DIFFERENT"; unset k
```

Then type `clear` and close the window: the key stays in its scroll-back until then. It is in no shell
history and no log, as no command above holds it.

**3. Restart the two app containers** and look at the result:

```sh
docker compose --env-file .env.deploy -f docker-compose.prod.yml up -d web worker
scripts/vault-key.sh status
```

It answers with a line that begins `key=` and eight letters or digits: the key's short name, not the key.
Passwords is then in the menu of administrators. `The password vault is off` means the key did not arrive.

- **What the restart does.** On a desk that was installed before the vault existed, the first start
  with a key adds the role *Password keeper* and gives administrators the vault's rights (the web
  log says so once). From then on *Passwords* is in the menu of those who hold the right.
- **It must not be the same as `SETTINGS_SECRET_KEY`.** The app refuses to start if it is, or if the
  key is not 32 bytes.
- **Keep the key apart from the backups.** A backup holds the sealed passwords; the key opens them.
  Someone who gets a backup but not the key reads nothing. Someone who loses the key reads nothing
  either: there is no recovery, the logins would have to be entered again. `scripts/backup-copy.sh`
  and `scripts/backup-offsite.sh` do not carry the key. **A copy of the whole `backups` folder made by
  hand does**, from the next upgrade on: `backups/upgrade` holds the settings file. Leave it out.
- **After `scripts/upgrade.sh --back` look for the key.** It puts back the settings file as it was before
  the last upgrade. A key that was first set after that upgrade is then gone and Passwords is off. The
  logins are still there: put your saved copy back. **Do not make a new key**, it would open none of them.
  Setup > Password manager says the same when a desk keeps logins and has no key. Paste these lines, press
  Enter, then paste the saved copy (nothing is shown) and press Enter. They must answer `DONE`:

```sh
if grep -q '^VAULT_KEY="\?[^"[:space:]]' .env.deploy; then
  echo "STOP: the settings file has a key already. Nothing was changed."
else
  read -rsp "Paste your saved copy of the key: " k; echo
  if [[ "$k" =~ ^[A-Za-z0-9+/]{43}=$ ]]; then
    sed -i '/^VAULT_KEY=/d' .env.deploy
    printf '\nVAULT_KEY="%s"\n' "$k" >> .env.deploy
    echo "DONE"
  else
    echo "That is not a whole key of 44 characters. Nothing was changed."
  fi
  unset k
fi
```

  Then restart as in step 3. The line that begins `key=` must end with `unreadable=0`.
- **Changing the key.** Change it when someone who had it leaves, when it may have been seen, or
  once a year. Never overwrite the key line by hand: the kept passwords would stop opening. It
  is done in three steps, two on the server with `scripts/vault-key.sh` and one in the desk, and
  the desk stays in use throughout.

  ```sh
  # 0. Take a backup first, and keep the PRESENT key with it (not on this server).
  scripts/backup.sh
  # 1. A new key in VAULT_KEY, the present one kept beside it as VAULT_KEY_PREVIOUS, the desk
  #    restarted. The new key is shown ONCE: write it down as you did the first.
  scripts/vault-key.sh change
  ```

  2. In the desk: **Setup > Password manager**, "For the person who looks after the server", **Vault key**. Unlock the vault and press "Seal everything with
     the key in use". The page counts what each key sealed. It changes no password and shows
     none, and can be run again.

  ```sh
  # 3. Removes VAULT_KEY_PREVIOUS and restarts. It asks the desk first, and refuses while any
  #    kept value still needs the previous key.
  scripts/vault-key.sh finish
  ```

  `scripts/vault-key.sh status` says at any time which key sealed how much (short names of the
  keys and counts, never a key). Between steps 1 and 3 everything opens: the new key seals what
  is written, the previous key still opens what it sealed. The script stops before writing
  anything when it cannot read the key line exactly, when a change is already under way, or when
  the desk does not answer; it keeps the settings file as it was in `.env.deploy.before-vault-key`
  until step 3.
  - **Old backups need the old key.** A backup made before the change holds passwords sealed
    with the old key. Keep that key with those backups for as long as they are kept. After a
    restore from one of them, put its key in `VAULT_KEY_PREVIOUS`, restart, and do step 2 again.
  - **Going back to an earlier version.** `scripts/upgrade.sh --back` puts back the settings
    file as it was before the last upgrade: if the key was changed since then, set the key
    lines again afterwards. And a version from before the key could be changed (before Phase
    431) cannot open what a later version sealed: passwords added or changed since stay
    unreadable there, and open again once the newer version is back.
  - **After the upgrade that brings this in**, System status shows "Password vault key" as not
    known on a desk that already keeps passwords: they were stored before values named their
    key, so nothing shows which key sealed them. Do step 2 once (no change of key is needed): it
    writes the key's name into them, and from then on a wrong key is noticed and told at once.
  - **If the wrong key is ever in place** (after a restore, or a key line overwritten), nothing
    is lost as long as the right key exists. System status shows "Password vault key" as a
    problem and the Vault key page says what cannot be opened. Put the right key in
    `VAULT_KEY_PREVIOUS`, restart, and do step 2. Do not change such a password in the desk
    before then: a change replaces what could not be read.
- **The safety copy.** Until an administrator presses "It is saved in two places" (Setup > Password
  manager), the desk reminds them that the key must be kept off the server too. After a change of key it asks again.
- **Who may use it:** Setup > Password manager > **Who has access**, for administrators whose own role opens every
  password. Give a technician one of two levels (see and copy; change too) and all sites, whole customers or
  single sites. It counts at once, and ends at once. The role *Password keeper* and other roles with the rights of Passwords (vault) still work,
  and are listed there. Each person needs an authenticator app (My account): Passwords open only with a
  code from it, for 12 hours in the browser it was typed in, so once a working day. Giving someone access asks for a
  new code each time, unless one was typed in the last 10 minutes. Someone who signs in with Microsoft only signs out
  and in again once after setting up the app.
- **When someone leaves:** switch their sign-in off. *Who has access* then lists the passwords they opened or
  set and nobody has changed since: the ones to change.
- **Bringing a spreadsheet in:** Passwords > **Upload Excel** > **Download the format**. Only that workbook is
  taken: one line for each password, with the site and the type chosen from lists. Its cells are Text, so that
  Excel drops no leading zero and rewrites no long number. The person who owns the old spreadsheet copies it
  over and uploads it themself; it is read once and not stored. Every line is shown first, without its
  password, and nothing is kept until *Add* is pressed. Open two or three passwords and compare them.
  Afterwards, delete both spreadsheets and every copy of them (mail attachments, shared folders, the recycle bin).
- **What is recorded:** every show, copy, change and import, and every access given or taken away, with the
  person, the site, the time and the address, in Setup > Data > **Audit log** (record type *Password*). No password
  is written there or in the application log.

## 12. Malware scan
The desk can show every file that is sent to it to a malware scanner (ClamAV) before the file is
stored: attachments in the console, the portal and chat, files of incoming mail, pasted pictures,
the logo and profile pictures. A file the scanner names is refused, written to the Audit log and
the System log, and told under the bell to everyone who can open System status. It is **off until
the scanner runs and Setup > Malware scan switches it on**; file types that run as programs are
refused either way.

The scanner is a container of its own beside the desk ([`docker-compose.clamav.yml`](../docker-compose.clamav.yml)).
It is not part of the desk's stack, so upgrades of the desk leave it running, and it opens no port
on the server: only the desk's own containers reach it, as `clamav`.

**Before you start:** it needs about 1.2 GB of memory all the time, and for a minute or two
whenever new signatures arrive about twice that, because the new set is tried out before the old
one is let go (3 GB is its limit). On a server with 4 GB, give the server at least 6 GB first; 8 GB
leaves room. It fetches its signatures from
`database.clamav.net` over HTTPS, about 300 MB at the first start and small updates every two
hours, so the server must be allowed to reach that.

On the server, in the desk's folder:

```sh
# 1. Start the scanner. The first start takes a few minutes: it fetches the signatures.
docker compose -f docker-compose.clamav.yml up -d
# 2. Wait until it says "healthy".
docker compose -f docker-compose.clamav.yml ps
```

3. In the desk: **Setup > Malware scan**. Press "Test the scanner" (it sends the harmless test
   file every scanner knows, and a clean one), then tick "Scan every file sent to the desk" and
   save. Saving is refused while the scanner does not answer, so it cannot be switched on by
   mistake against nothing.

- **While the scanner does not answer** the page offers two ways. *Refuse* (the default):
  uploads are refused with a plain message, and incoming mails that carry files stay unread in the
  mailbox and are taken whole once the scanner is back. Mails without files come in as ever, also
  those that arrived after a waiting one, and mail already taken becomes requests as ever.
  *Store without a scan*: nothing waits, and the System log says files went in unscanned.
- **A file the scanner cannot look at while it is there** (it answers, but fails on this one file
  twice): an upload is refused with "try again"; in a mail the file is left out, the mail is kept,
  and the System log has a line "Not scanned" with the scanner's own words. One odd file never
  holds up the mailbox.
- **A file over the scanner's limits** (larger than it reads, or archives packed inside archives
  beyond its depth) is refused and logged as "Not scanned", not as malware: the scanner is set to
  report such a file rather than pass what it did not look through.
- **System status** has a row "Malware scan": a problem, told by bell and mail, when the scanner
  does not answer or its signatures are more than 7 days old (its updates have stopped: look at
  `docker compose -f docker-compose.clamav.yml logs --tail 50 clamav`).
- **A newer scanner:** `docker compose -f docker-compose.clamav.yml pull`, then `up -d` again.
  Signatures update themselves; this is only for the program.
- **Stopping it:** switch the scan off in Setup first, then
  `docker compose -f docker-compose.clamav.yml down`. Stopped while the scan is on, the desk
  refuses files (or stores them unscanned, as set) and System status says so.
- **What it does not do:** files stored before it was switched on are not scanned afterwards; a
  scanner finds what its signatures know, not everything; and password-protected archives cannot
  be looked into. It is one layer, beside the refused file types and downloads that never open in
  the browser. A request made from a mail does not yet say that a file was left out: the System
  log does.
- **Where it sits:** the scanner reads files from outside, so treat it as the part most likely to
  be attacked. It runs without extra privileges and opens no port, but it shares the desk's
  network, where the database and the desk's other containers listen. The database asks for its
  password there as everywhere. Keep the scanner's image current (the line above).
- The network the scanner joins is the desk's own (`servicedesk-prod_default`). With another
  project name, start it with `DESK_NETWORK=<that network>` in front of the command.

## 13. Evidence for an audit
**Setup > Evidence pack** makes one ZIP for an auditor or a customer's security review, for a
period you choose (at most 400 days): the desk's version and sign-in rules, the System status
checks, every account that can do more than a requester with its roles and two-factor state, what
each role allows, the API keys that work, and for the period the access reviews, sign-ins and
security events, changes to accounts, roles, API keys and settings, backups with their SHA-256,
restore drills, errors and announced problems, the personal-data log, data exports and counts of
password vault use. A note in the ZIP says what each file shows, and a list gives each file's
SHA-256.

- **Who can make one:** someone who holds both Setup rights it draws on, Data and Users.
- **The desk keeps no copy.** It writes one entry to the Audit log with the SHA-256 of the ZIP;
  the page lists these. A pack someone shows you later is this desk's if its SHA-256 is in that
  list (`sha256sum evidence-….zip`, or `Get-FileHash` on Windows).
- **Never in it:** a password or its hash, a two-factor secret or recovery code, a session or
  reset token, an API key, a server secret, anything from the password vault but counts, or the
  value of any setting (settings appear by the names of what was saved).
- **It does hold personal data:** names, mail addresses, the addresses people signed in from, and
  error texts as the desk logged them (mail addresses are taken out of those; the subject of a
  mail may still be quoted). A saved account shows what it says about access (roles, type, whether
  it may sign in); its other fields, such as a phone number, appear by name only. Hand the pack
  only to someone who may see those, over a channel you trust, and delete your own copy afterwards.
- **Changes to accounts:** every audit entry about an account is in the pack, in the sign-in file
  or the changes file. People added or changed by an upload of a list show as one entry with its
  counts, not one each.
- **Not in it, because the desk does not keep them:** your written policies, the results of
  outside security tests, and the history of upgrades (`git log` in the desk's folder and
  `backups/backup.log` on the server have that).
