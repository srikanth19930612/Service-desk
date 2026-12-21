# SVNT Service Desk: Operations guide

This guide is for whoever runs the server that the desk is on. It covers installing, configuring, upgrading, backing up, watching and recovering the desk. Use it as a runbook. Each chapter says what to do, which page in the desk to check, and what a warning means.

Everything here was checked against the desk's own operations pages. The commands assume the desk is installed in `/opt/servicedesk` on a Linux server, and that you are in that folder. Replace placeholders such as `<server>`, `<domain>` and `<storage-account>` with your own values.

## 1. How the desk is built

The desk runs as one Docker Compose project with six services. All run from one image, except the database and the web proxy.

| Service | What it does | Notes |
|---|---|---|
| `db` | PostgreSQL 17, which holds all of the desk's data | No port is published. Only the other services can reach it. |
| `db-role` | Prepares the desk's own database role, then exits | Runs before `migrate` every time the stack starts. The only service that signs in as the database superuser. |
| `migrate` | Applies database migrations, then exits | Runs before `web` and `worker` every time the stack starts. |
| `web` | The desk itself: the pages people use, and `/api/health` | Listens on port 3000 inside the project only. |
| `worker` | Background work: scheduled jobs, sending mail, reading the mailbox, system checks | Without it, mail stops and no reminders run. |
| `caddy` | The web proxy on ports 80 and 443 | Gets and renews the HTTPS certificate for `DOMAIN`. |

Data lives in four Docker volumes:

- `pgdata` holds the database.
- `storage` holds attachments (`/data/storage` inside the containers).
- `caddy_data` and `caddy_config` hold the certificate and the proxy's settings.

Every Compose command in this guide uses the same three parts: the settings file, the production Compose file, then the command.

```bash
docker compose --env-file .env.deploy -f docker-compose.prod.yml ps
```

> **Tip:** Set up a shell alias for the first part, for example `alias dc='docker compose --env-file .env.deploy -f docker-compose.prod.yml'`. This guide spells the command out in full each time.

The worker runs scheduled jobs on cron times written in UTC. It sends queued mail every 15 seconds and reads the mailbox every minute. Every five minutes it runs the system checks that feed **Setup > Data > System status**.

All the operations pages are in the **Data** group on the Setup home page.

![The Data group on the Setup home page](images/setup-data-group.png)

## 2. Installing

The full, step-by-step server setup is in `docs/SERVER-SETUP-AZURE.md`, and the general deployment notes are in `docs/DEPLOYMENT.md`. In outline:

1. Create a Linux virtual machine with Docker and the Compose plugin. Open only ports 80 and 443 to the internet, and SSH to your own address.
2. Point `<domain>` at the server's public address in DNS.
3. Put the code in `/opt/servicedesk` from the release bundle (chapter 4). The first command below does this.
4. Copy `.env.deploy.example` to `.env.deploy` and fill it in (chapter 3).
5. Check the lock file, then start the stack and create the first administrator. These are the last three commands below.
6. Sign in at `https://<domain>` as the first administrator and change the password under **My account**. Then remove `SEED_ADMIN_PASSWORD` from `.env.deploy`.
7. Install the backup timer (chapter 5) and an outside uptime check (chapter 6).

The commands for steps 3 and 5:

```bash
git clone -b release <bundle-file> /opt/servicedesk
cd /opt/servicedesk
scripts/check-lockfile.sh
docker compose --env-file .env.deploy -f docker-compose.prod.yml up -d --build
docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm migrate npm run db:seed
```

> **Important:** The image does not contain the `scripts/` folder. The scripts run on the server itself, from `/opt/servicedesk`, and call Docker from there.

## 3. Configuration

All server settings are in `/opt/servicedesk/.env.deploy`. The file `.env.deploy.example` lists every setting with a comment. Keep `.env.deploy` readable by its owner only (`chmod 600 .env.deploy`), and never copy it into a ticket or a chat.

| Setting | What it is | Example (placeholder) |
|---|---|---|
| `DOMAIN` | The name the proxy gets a certificate for | `<domain>` |
| `APP_URL` | The full address of the desk, used in links in mail and for Microsoft sign-in | `https://<domain>` |
| `POSTGRES_PASSWORD` | The database superuser's password. Use a long random value. The desk itself never uses it. | `<random-32-bytes>` |
| `DATABASE_URL` | How the desk reaches the database, with the password of its own database role. Use a different random value. | `postgresql://servicedesk_app:<password>@db:5432/servicedesk?schema=public` |
| `APP_TIME_ZONE` and `TZ` | The desk's working time zone. Keep the two the same. | `<area/city>` |
| `TRUSTED_PROXY_COUNT` | How many proxies stand in front of the desk (Caddy counts as one) | `1` |
| `SETUP_ALLOWED_ADDRESSES` | The addresses and ranges Setup opens from, separated by commas. Empty: from anywhere. | `203.0.113.7, 198.51.100.0/24` |
| `RATE_LIMIT_PER_MINUTE` | Requests a minute from one address before more are refused. Empty: 600. `0`: no limit. | `600` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | The outgoing mail server | `<smtp-host>`, `587` |
| `IMAP_HOST`, `IMAP_PORT`, `IMAP_SECURE`, `IMAP_USER`, `IMAP_PASSWORD`, `IMAP_MAILBOX` | The mailbox that new requests come in to | `<imap-host>`, `993` |
| `SETTINGS_SECRET_KEY` | Required. Seals the mail passwords, Microsoft secrets and two-factor secrets kept in the database. | 32 random bytes as base64 |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | The first administrator, used once by the seed | `<admin-email>` |
| `WEBHOOK_ALLOWED_HOSTS` | Internal hosts that webhooks may call, and that a mail server set in Setup may be | `<host-list>` |
| `BACKUP_FOLDERS` | Extra folders that backups may go into, separated by `:` | `<backup-folder>` |
| `BACKUP_MIN_KEEP_DAYS` | The fewest days an administrator may keep backups. Empty: 7. | `7` |
| `BACKUP_COPY_DIR`, `BACKUP_COPY_KEEP_DAYS` | A shared folder every backup is copied to, and for how many days (empty: 90) | `/mnt/backups/servicedesk` |
| `DB_ARCHIVE`, `DB_ARCHIVE_DAYS` | `on`: recovery to the minute, for this many days (empty: 7) | `on` |
| `WATCHDOG_URL` | The Teams webhook address the server's own watch posts to (chapter 6) | `<webhook-address>` |

Create `SETTINGS_SECRET_KEY` on the server with `openssl rand -base64 32`, and the two database passwords with `openssl rand -hex 32`.

> **Important:** Keep a copy of `SETTINGS_SECRET_KEY` away from the server, with your off-site backups. Without it, a restored database cannot open its saved mail passwords, Microsoft secrets or two-factor secrets, and they must all be entered or set up again.

The web server and the worker check these settings when they start. If one is wrong (for example an unknown time zone or a missing `DATABASE_URL`), the service stops with a clear message. Read it with:

```bash
docker compose --env-file .env.deploy -f docker-compose.prod.yml logs web worker
```

After you change `.env.deploy`, apply it with `up -d`. Compose restarts only the services whose settings changed.

## 4. Upgrading

New versions arrive as a release bundle: one file, `servicedesk-<date>.bundle`, that holds a `release` branch. Copy it to a folder on the server; this guide calls that folder `<bundle-folder>`.

**Before an upgrade**

Check that **Setup > Data > System status** shows no problems, so that you can tell afterwards whether the upgrade caused one.

**The upgrade**

```bash
cd /opt/servicedesk
scripts/upgrade.sh <bundle-folder>/servicedesk-<date>.bundle
```

The script does the rest, in this order:

1. It checks that the bundle is complete and that the desk is well now.
2. It makes a backup. Without a backup it does not go on.
3. It keeps the version, the settings file and the image that the desk runs now, so that it can go back.
4. It builds the new version. The desk stays up while it builds, which takes some minutes.
5. It tries the new version on a copy of the backup (the restore drill of chapter 5), so that its migrations run there first.
6. It starts the new version. The desk is away for some seconds.
7. It checks the desk: every service is up, `db-role` and `migrate` ended well, the new version runs, and the sign-in page and the health address answer at the desk's public address.

The script's last line says how it ended:

| Last line | What happened | What to do |
|---|---|---|
| `UPGRADED from ... to ...` | The desk runs the new version and passed every check. | Do the checks under **After the upgrade**. |
| `NOT UPGRADED` | The build or the copy of the backup failed. The desk was never restarted. | Read the log the script names. |
| `WENT BACK` | The new version did not pass a check. The script started the old version again, and it answers. | Read the log, and read **If the script went back** below. |
| `THE DESK DOES NOT ANSWER` or `GOING BACK DID NOT FINISH` | The desk is down. | Act now: chapter 10, then chapter 11. |

The script writes everything to `backups/upgrade/upgrade-<time>.log`. A dropped SSH session does not stop it.

The first upgrade to a version from 18 December 2026 or later needs one change in `.env.deploy` before you run the script: see section 3 of `docs/DEPLOYMENT.md`.

**After the upgrade**

1. Open **Setup > Data > System status**. The **Version and database** card should show the new version, and **Pending migrations** should be **None**.
2. Sign in as a technician and as a requester, and open a request. The script cannot sign in as a person.
3. Run `docker image prune` to free the disk.

To repeat the script's checks at any time, run `scripts/upgrade.sh --check`. It changes nothing.

The **Version and database** card after an upgrade:

![The Version and database card](images/status-version.png)

**If the script went back.** The old version runs again, but the database keeps the migrations that the new version applied. The script says how many there are.

- If it says the new version brought no migrations, nothing more is needed. Upgrade again once the fault is fixed.
- If it names a number of migrations, the old version now runs on a database that it was not made for. It answers, but treat this as a stopgap. Fix the fault and upgrade again soon. If the old version misbehaves meanwhile, restore the backup that the script made before the upgrade (chapter 11). The script names that backup. A restore loses everything entered since.

**If people find a fault later.** `scripts/upgrade.sh --back` starts the version from before the last upgrade again. The same holds for the database.

## 5. Backups

A backup is three files written side by side:

- `db-<time>.dump`, the whole database
- `storage-<time>.tar.gz`, every attachment
- `sha256-<time>.txt`, the checksums of the other two, which a restore compares them with

`scripts/backup.sh` makes both files, checks that the dump can be read back, and records the backup in the database. It keeps backups for a number of days (14 unless the schedule says otherwise), and it never deletes the two newest backups or any file it did not write.

### The backup schedule in Setup

The desk itself cannot make a backup. A small timer on the server makes them, at the times an administrator sets in **Setup > Data > Backups**. Install the timer once, in the crontab of the user who owns `/opt/servicedesk`:

```bash
*/5 * * * *  cd /opt/servicedesk && scripts/backup.sh --queue >> backups/backup.log 2>&1
```

Every five minutes the timer checks in with the desk. It then makes any backup that the schedule or **Back up now** asked for. Before the first check-in, the page says so.

![The backup timer before it has checked in](images/backups-timer-never.png)

Once the timer runs, the card shows when it last checked in.

![The backup timer after it has checked in](images/backups-timer-ok.png)

The schedule form sets when backups run, how long they are kept and where they go:

- **Back up on a schedule** turns scheduled backups on.
- **Every day** or **On these days** sets the days; **At** sets the time, in the desk's time zone.
- **Keep backups for (days)** can be 7 to 3650. The server's owner can change the 7 (`BACKUP_MIN_KEEP_DAYS`).
- **Folder on the server** is empty for the installation's own `backups` folder.

![The backup schedule](images/backups-schedule-form.png)

When the schedule is saved, the timer card shows the next scheduled backup.

![The timer card with the next scheduled backup](images/backups-timer-next.png)

> **Note:** Use either the schedule or a plain nightly `scripts/backup.sh` line in cron, never both.

### Back up now

**Back up now** asks for one backup straight away, into the folder and with the keep days set above. The server starts it within five minutes. Only one backup can wait or run at a time.

![A second backup is refused while one waits](images/backups-now-refused.png)

Each backup asked for appears in the **Backups asked for** table.

![A backup waiting for the server](images/backups-waiting.png)

| Status | Meaning | What to do |
|---|---|---|
| **Waiting for the server** | Asked for; the timer has not picked it up yet | Wait up to five minutes. If it stays, check the timer (below). |
| **Running** | The timer is making it | Wait. A large attachment store can take a while. |
| **Done** | Both files are written and checked | Nothing. It is also listed under **Recent backups** on System status. |
| **Failed** | The timer could not make it; the reason is shown | Fix the reason (often a full disk or a missing folder), then press **Back up now** again. |
| **Not picked up** | It waited 24 hours and no timer took it | The timer is not installed or not running. Check the crontab and `backups/backup.log`. |

A backup that runs for more than 12 hours is marked **Failed**.

Here the whole sequence is shown: the schedule is turned on and saved, then a backup is asked for.

![Clip: setting a backup schedule and asking for a backup](videos/schedule-and-back-up-now.png)

▶ [Watch the clip: setting a backup schedule and asking for a backup (24 seconds)](videos/schedule-and-back-up-now.webm)

### Choosing another folder

By default, backups go into `/opt/servicedesk/backups`, on the same disk as the desk. To keep them on another disk or a network share, the server's owner lists the allowed folders in `.env.deploy`, then restarts the stack with `up -d`:

```bash
BACKUP_FOLDERS=<backup-folder>:<second-backup-folder>
```

An administrator can then choose any folder inside one of these. Until then, any other folder is refused.

![A folder the server does not allow](images/backups-folder-refused.png)

Temporary and system folders (`/tmp`, `/etc`, `/usr` and the like) are never allowed. The timer checks the folder again before it writes.

> **Note:** When the folder changes, the backups left in the old folder are no longer deleted after their days. Remove them by hand once the new folder holds enough.

### Off-site copy

A backup on the same disk does not survive the loss of that disk. On Azure, `scripts/backup-offsite.sh` uploads the newest backup to a storage container with the virtual machine's own managed identity. It never overwrites a file that is already there, and it checks the size of what it uploaded. Run it from cron on its own line, after the scheduled backup time:

```bash
30 3 * * *  cd /opt/servicedesk && BACKUP_STORAGE_ACCOUNT=<storage-account> scripts/backup-offsite.sh >> backups/backup.log 2>&1
```

`BACKUP_CONTAINER` sets the container name; it defaults to `servicedesk-backups`. Each run writes one line to the System log (module **Admin**, sub module **System status**, action **Backup**): **Info** when the copy worked, **Error** with the reason when it did not.

**To a shared folder or NAS**, mount the share on the server and name the folder in `BACKUP_COPY_DIR`. The backup timer then copies each backup after it is made, reads it back to compare, and shows the outcome in the **Copy off the server** column. A share that is not mounted is refused, not filled. `docs/DEPLOYMENT.md`, section 5, has the mount line for a Windows share. `scripts/backup-copy.sh` by hand copies whatever is still missing there.

### Recent backups and restore drills

**Setup > Data > System status** lists the newest backups, with their sizes, and the latest restore drills. Both lists are empty until the server records something.

![Recent backups and restore drills on System status](images/status-backups-drills.png)

### The restore drill

A backup is only as good as the last time it was restored. `scripts/restore-drill.sh` proves a backup restores without touching the live desk:

```bash
scripts/restore-drill.sh
DRILL_KEY_FILE=<key-file> scripts/restore-drill.sh
```

The first line drills the newest backup, using the key in `.env.deploy`. The second uses the copy of `SETTINGS_SECRET_KEY` you keep away from the server, which also proves that copy is right.

The drill restores into a throwaway copy (project `servicedesk-drill`, with a web server on the server's loopback address, port 3400, and no worker), then checks that:

- the database restores without errors and migrates to this version
- every attachment has its file
- the settings key opens the saved passwords
- the copy's health check and sign-in page answer

It writes a report, `backups/drill-<backup>-<time>.md`, records the result under **Restore drills**, removes the copy, and exits with 0 when the drill passed and 1 when not. Set `BACKUP_DIR` to drill a backup in another folder, or `DRILL_RECORD=0` to leave no record.

## 6. Monitoring

### System status

**Setup > Data > System status** is the first page to open when something seems wrong.

![The System status heading](images/status-header.png)

The worker runs the checks every five minutes. A problem seen twice in a row is announced once, in the bell and by mail, to the people who can open this page, and once more when it is resolved. Problems with outgoing mail are announced in the bell only.

![The checks](images/status-checks.png)

**Check now** runs all the checks at once, and can announce a problem straight away. Use it after you fix something, to see the result without waiting five minutes.

Each check is in one of four states:

| State | Meaning |
|---|---|
| **Working** | The check passed. |
| **Problem** | The check failed. **Problem since** says when it started. |
| **Unknown** | The check could not read what it needs (for example the disk use cannot be read). Nothing is announced for it. |
| **Not watched** | The feature is not in use, so there is nothing to check. |

### What each warning means

| Check | Problem means | What to do |
|---|---|---|
| **Background worker** | No scheduled job has started for 10 minutes: the worker is stopped or stuck. | Run `docker compose ... ps worker` and `logs --tail 200 worker`. Restart it with `docker compose ... restart worker`. |
| **Outgoing mail** | Mail has waited more than 30 minutes, or mail failed in the last 24 hours. | Check **Setup > Mail settings > Mail server settings** and the System log for the failure. Run the mail check (chapter 7). |
| **Incoming mailbox** | Reading the mailbox failed three times in a row. | Check the mailbox password and that the mailbox exists. The System log has the reason. |
| **User sync from Microsoft Entra ID** | The nightly sync has not succeeded for 48 hours. | Check the client secret has not expired, in **Setup > Users & permissions > Sign in with Microsoft**. |
| **Backups** | The newest backup is too old, or, with a schedule, the timer has never checked in or has not checked in for 15 minutes. | Check the crontab line, `backups/backup.log`, and **Setup > Data > Backups**. |
| **Attachment storage disk** | The disk that holds attachments is more than 85% full. | Free space or grow the disk. Old backups in `backups/` are a common cause. |
| **Scheduled jobs** | A background job failed three times in a row, or has not succeeded for a day. | Read its last error in the **Scheduled jobs** table. |
| **Errors in the desk** | An unexpected error happened that was not seen before, or ten in an hour. | Read it under **Errors in the desk**. Send the details to whoever maintains the desk, then **Clear the list**. |
| **Backup copy off the server** | No copy is set up, or the last one failed. | Check that the share is mounted (`mountpoint /mnt/backups`), then run `scripts/backup-copy.sh`. |
| **Recovery to the minute** | The database cannot write its log to the archive, or the daily full copy is missing. | Look at once: the log piles up and fills the disk. Check `df -h` and `docker compose ... logs db`. |
| **Site certificate** | The certificate ends soon and was not renewed. | Check that ports 80 and 443 are open from outside, and `docker compose ... logs caddy`. |
| **Dates to watch** | Something you wrote down ends within 21 days. | Renew it, then change its date in the list. |

With a backup schedule, a backup counts as too old when it is older than the longest gap between two scheduled times, plus one day. Without a schedule, the limit is two days. Until the first backup is recorded on a test machine, the check shows **Not watched**.

This is the worker warning as it looks on a machine where the worker is stopped:

![The background worker problem](images/status-worker-problem.png)

### Scheduled jobs

The **Scheduled jobs** table lists every background job, when it last ran and succeeded, how many times in a row it has failed, and its last error. A job with failures in a row points at the cause of a problem in the checks above.

![The Scheduled jobs table](images/status-jobs.png)

Here the page is read from top to bottom:

![Clip: reading System status](videos/read-system-status.png)

▶ [Watch the clip: reading System status (26 seconds)](videos/read-system-status.webm)

### Alerts in Teams

In the Teams channel, open **Workflows**, choose **Send webhook alerts to a channel** and copy the address. On System status, paste it under **Alert channel**, switch the channel on, save, and press **Send a test**. The address is never shown again.

Those alerts come from the desk, so they stop when the desk stops. The server's own watch covers that. Put a webhook address in `WATCHDOG_URL` in `.env.deploy`, try it with `scripts/watchdog.sh --test`, and add this line to the crontab:

```bash
*/5 * * * *  cd /opt/servicedesk && scripts/watchdog.sh >> backups/watchdog.log 2>&1
```

It posts when the desk does not answer twice in a row or the disk is 90% full, and once more when it is over.

### Watching from outside

System status cannot warn anyone when the whole server is down. For that, point an outside uptime monitor at the health address.

![The Watching from outside card](images/status-outside.png)

The address is `https://<domain>/api/health?worker=required`. It answers:

```text
200  {"status":"ok","worker":"ok"}            the database answers and the worker ran a job in the last 10 minutes
503  {"status":"degraded","worker":"late"}    the database answers, but the worker is late
503  {"status":"error"}                       the database does not answer
```

Without `?worker=required`, the address answers 200 whenever the database answers, and only reports the worker's state. Have the monitor alert you after two failed checks in a row.

### System log

**Setup > Data > System log** records what the desk did on its own: scheduled jobs that changed something, their failures, mail that could not be sent, and the backup alerts. Entries are kept for 90 days.

Filter it to find what you need. Type words from the message or the probable cause, and choose a type, a module or a time range, then press **Filter**.

![The System log filters](images/log-filters.png)

For example, the message filter "Backups" with module **Admin** shows when a backup problem was announced and when it went back to normal:

![Backup alerts in the System log](images/log-backup-alerts.png)

Choose the type **Error** to see only failures:

![Only errors](images/log-admin-errors.png)

Here a search is narrowed step by step:

![Clip: filtering the System log](videos/filter-system-log.png)

▶ [Watch the clip: filtering the System log (27 seconds)](videos/filter-system-log.webm)

**Export CSV** downloads what the filter shows, for a ticket or a report.

> **Important:** **Delete all shown** and **Delete ticked** remove entries for good. Export first if you may need them.

### Server logs

The services' own logs are in Docker:

```bash
docker compose --env-file .env.deploy -f docker-compose.prod.yml logs -f --tail 200 web worker caddy
```

The backup timer and the off-site copy write to `/opt/servicedesk/backups/backup.log`.

## 7. Mail

The desk sends mail through an SMTP server and reads new requests from one IMAP mailbox. Both can be set in `.env.deploy` (`SMTP_*`, `IMAP_*`) or in **Setup > Mail settings > Mail server settings**. Settings saved on that page win over the file.

![Mail server settings](images/mail-server-header.png)

- With no outgoing server, mail waits in the queue, unsent, and goes out once a server is set.
- Use a mailbox that only the desk reads. New mail becomes a request; replies are added to their request.
- Leave email commands (technicians setting fields by mail) off, unless the mailbox rejects mail that fails sender checks (SPF, DKIM and DMARC).

To check the mail settings from the server without sending anything:

```bash
docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm migrate npm run mail:check
```

Add `-- --send <your-address>` to the end to also send one test mail to yourself.

For Microsoft 365 mailboxes, follow `docs/MICROSOFT-365.md`.

## 8. Sign-in options

This chapter covers only what the server's owner must know. Administrators set sign-in up in **Setup > Users & permissions**.

### Sign in with Microsoft

The page shows whether Microsoft sign-in is on, and the redirect address to register in Microsoft Entra ID. That address is built from `APP_URL`, so `APP_URL` must be right before you register the app.

![Sign in with Microsoft: status and redirect address](images/signin-microsoft-status.png)

- The client secret has an expiry date in Entra. Note it, and renew the secret before it expires, or nobody can sign in with Microsoft.
- Administrators can always sign in with their password, so Setup stays reachable if Microsoft does not answer.
- The step-by-step registration is in `docs/MICROSOFT-ENTRA-SIGN-IN.md`.

The user sync adds and updates people from Entra ID. With **Sync every night (02:45 UTC)** ticked, it runs at 02:45 UTC, and its result shows under **Last sync** and in the **User sync from Microsoft Entra ID** check.

![The user sync from Entra](images/signin-entra-sync.png)

### Two-factor sign-in

Two-factor sign-in asks for a six-digit code from an authenticator app after the password. An administrator chooses who must use it.

![The two-factor sign-in policy](images/two-factor-policy.png)

For the server's owner, two things matter:

- The two-factor secrets are sealed with `SETTINGS_SECRET_KEY`. If the key is lost, everyone who uses two-factor sign-in must set it up again.
- The server clock must be right, because the codes depend on the time. Keep time sync (NTP) on.

See `docs/TWO-FACTOR-SIGN-IN.md` for details.

### A forgotten administrator password

`scripts/reset-password.ts` sets a new password for one account from the server, at a hidden prompt. It clears lockouts, signs the account out everywhere and writes an audit entry. Because the image does not contain `scripts/`, the file is mounted:

```bash
docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm \
  -v "$PWD/scripts/reset-password.ts:/app/reset-password.ts:ro" \
  migrate node_modules/.bin/tsx reset-password.ts <admin-email>
```

## 9. Routine checks

**Every day**

- Open **Setup > Data > System status**. All checks should be **Working** or **Not watched**.
- Check that the newest backup under **Recent backups** is from last night.
- Read any bell notices about problems.

**Every week**

- In **Setup > Data > System log**, filter on type **Error** for the last seven days and read what failed.
- Check that the off-site copy ran: the System log should show an **Info** entry with action **Backup** for each night.
- Check the disk: `df -h /opt/servicedesk` and the **Attachment storage disk** check.

**Every month**

- Run a restore drill with the key copy you keep away from the server (chapter 5).
- Check that the outside uptime monitor still alerts you: stop the worker for 15 minutes in a quiet hour and see that the alert arrives, then start it again.
- Install the operating system's security updates and reboot if needed. The stack starts again by itself.
- Check the expiry date of the Microsoft client secret, and of any mail password that expires.

**Before an upgrade**

- System status clean. The script checks the bundle and makes the backup (chapter 4).

**After an upgrade**

- The script ended with `UPGRADED`. New version shown, **Pending migrations** **None**, a technician and a requester signed in.

## 10. Troubleshooting

| Symptom | Check | Fix |
|---|---|---|
| The desk does not open at all | `docker compose ... ps` and `logs caddy web` | Start the stack with `up -d`. If `web` keeps restarting, read its log for a settings error. |
| Certificate error in the browser | DNS for `<domain>` points at this server; ports 80 and 443 are open | Fix DNS or the firewall, then `docker compose ... restart caddy`. |
| `web` and `worker` do not start after an upgrade | `docker compose ... logs migrate` | A migration failed. Fix the cause the log names, or restore the backup made before the upgrade. |
| Nobody reaches the desk after an upgrade made by hand | `docker compose ... logs caddy` says "permission denied" | `chmod 644 deploy/Caddyfile`, then `docker compose ... restart caddy`. The upgrade script prevents this. |
| **Background worker** problem | `docker compose ... logs --tail 200 worker` | `docker compose ... restart worker`. If it stops again, read the first error in its log. |
| Mail is not going out | **Outgoing mail** check; System log type **Error** | Correct the SMTP settings, then run `mail:check`. Mail that waited goes out once it works. |
| New mail does not become requests | **Incoming mailbox** check; System log | Correct the IMAP settings or the mailbox password. |
| A backup stays **Waiting for the server** | The crontab line; `backups/backup.log` | Install or repair the timer line (chapter 5). |
| A backup shows **Failed** | The reason in **Backups asked for**; `backups/backup.log` | Free disk space or fix the folder, then press **Back up now** again. |
| **Backups** problem with a schedule | **The server's backup timer** card | The timer is late or has never checked in: check cron is running and the crontab line. |
| A folder is refused in **Setup > Data > Backups** | `BACKUP_FOLDERS` in `.env.deploy` | Add the folder's parent to `BACKUP_FOLDERS` and run `up -d`. |
| **Attachment storage disk** over 85% | `df -h` and `du -sh backups/` | Remove old backups that were left in an old folder, or grow the disk. |
| Microsoft sign-in fails for everyone | The client secret's expiry in Entra; `APP_URL` | Renew the secret and save it in **Sign in with Microsoft**. |
| Saved mail passwords no longer work after a restore | `SETTINGS_SECRET_KEY` in `.env.deploy` | Put back the key that was in use when the backup was made. |
| Health check answers 503 `degraded` | **Background worker** check | Restart the worker. |
| Health check answers 503 `error` | `docker compose ... ps db` and `logs db` | Start the database; check the disk is not full. |

In the table, `docker compose ...` stands for `docker compose --env-file .env.deploy -f docker-compose.prod.yml`.

## 11. Recovery: restoring from a backup

Restore when the data is lost or damaged, or to go back after a failed upgrade. A restore replaces all current data, including everything entered since the backup.

1. Choose the backup: list the files in `/opt/servicedesk/backups/` with `ls -l`, newest last. If the server's disk is lost, first build a new server (chapter 2), then copy the newest `db-<time>.dump` and `storage-<time>.tar.gz` back from the off-site copy into `/opt/servicedesk/backups/`.
2. Make sure `.env.deploy` has the `SETTINGS_SECRET_KEY` that was in use when the backup was made.
3. Tell people the desk will be unavailable for a short while.
4. Run the restore with the command below. It needs `--yes` because it replaces the data.
5. Check the result: the health address answers `ok`, **System status** shows no problems, and a few recent requests open with their attachments.
6. Once you are satisfied, drop the old database with the command that the script printed at the end.

```bash
cd /opt/servicedesk
scripts/restore.sh backups/db-<time>.dump backups/storage-<time>.tar.gz --yes
```

The script works in this order:

- It compares the files with the checksums recorded when the backup was made, and stops if one differs. Keep `sha256-<time>.txt` beside the other two files.
- It restores the backup into a new, empty database. If that fails, nothing has changed and the desk keeps running.
- It stops `web` and `worker` and swaps the databases by renaming them. The previous database is kept as `servicedesk_old_<time>`.
- It replaces the attachments with the backup's.
- It starts the stack. Migrations run first, so a backup from an older version is brought up to date.
> **Note:** The job queue is not part of a backup. The worker creates its schedules again when it starts, so nothing needs doing.

**To a chosen minute.** With `DB_ARCHIVE="on"` set beforehand, `scripts/recover-to.sh "2026-12-21 14:30"` rebuilds the database as it was at that minute, beside the live desk, and prints the `scripts/restore.sh` command that puts it in place. When the server is lost, use the copy on the shared folder: `scripts/recover-to.sh latest --from <folder>/wal`.

> **Tip:** Practise this on the restore drill (chapter 5) before you need it. The drill runs the same restore into a throwaway copy and times it, so you know how long the real one takes.
