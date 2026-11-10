# Server setup plan: Azure

The step-by-step plan for putting the desk into production, written for the choices made on
2026-11-10:

- **Server:** an Azure Linux virtual machine (Ubuntu 24.04 LTS) running the Docker stack from
  docs/DEPLOYMENT.md.
- **Reach:** open on the internet over HTTPS, with an automatic certificate.
- **Mail:** a Microsoft 365 shared mailbox, sent and read through Microsoft Graph
  (docs/MICROSOFT-365.md).
- **Sign-in:** staff with their Microsoft work account, and users synced from an Entra group
  (docs/MICROSOFT-ENTRA-SIGN-IN.md). Desk passwords stay for administrators, who also use
  two-factor sign-in, and for requesters outside your tenant.

DEPLOYMENT.md stays the reference for each command. This plan puts the steps in order, says
who does each one, and adds what is specific to Azure.

## What you need first

| Item | Example | Who |
| --- | --- | --- |
| An Azure subscription, and someone with Owner or Contributor rights on a new resource group | | you |
| The desk's address, and who can add a DNS record for it | `servicedesk.svntech.com` | you |
| The support mailbox: a shared mailbox in Microsoft 365 | `helpdesk@svntech.com` | Exchange admin |
| An Entra administrator (Application Administrator or higher) | | Entra admin |
| An Entra group holding everyone who may use the desk | "Service Desk users" | Entra admin |
| Whether staff user names (UPN) equal their mail addresses. The desk matches a Microsoft sign-in to an account by the UPN, so a technician whose desk email differs from their UPN would get a second, requester account on first sign-in. Where they differ, give technicians their UPN as desk email | `ana@svntech.com` both | Entra admin |
| The office's public IP addresses, for SSH | | you |
| The expected number of people: technicians, requesters, and how many at once at the busiest hour | 30 / 600 / 120 | you |
| A password manager or Azure Key Vault for the settings key and `.env.deploy` | | you |

## Order and time

| # | Step | Who | Time |
| --- | --- | --- | --- |
| 0 | Prepare the code on this PC | me, with your OK | 30 min |
| 1 | Create the Azure resources | you or your Azure admin | 1 hour |
| 2 | Add the DNS record | you | minutes, then the DNS wait |
| 3 | Prepare the server | you, with my command sheet | 1 hour |
| 4 | Install the desk and the first administrator | you and me | 1 hour |
| 5 | Microsoft 365 mail | Entra and Exchange admins, then me | 1 to 2 hours |
| 6 | Sign in with Microsoft, and the user sync | Entra admin, then me | 1 hour |
| 7 | Two-factor sign-in for administrators | each administrator | minutes each |
| 8 | Backups off the server, and the restore drill | you and me | 1 to 2 hours |
| 9 | The outside uptime monitor | you | 30 min |
| 10 | Your data: sites, groups, categories, SLAs, technicians | your team | 1 to 2 days |
| 11 | Go-live checks | you and me | half a day |

Steps 1 to 4 fit in one day. Steps 5 and 6 depend on when the Microsoft admins are free.

## 0. Prepare the code (this PC)

The repository has no remote, so the code goes to the server as a Git bundle: one file that
`git clone` and `git pull` read like a remote. No Git hosting account is needed. (A private
repository on GitHub or Azure DevOps works as well, and makes upgrades one `git pull`; it needs
an account you create, and only the `release` branch is pushed to it.)

1. Move `master` up to the work branch (a fast-forward).
2. Run `scripts/check-lockfile.sh`, so the image will install on Linux.
3. Run `scripts/release-bundle.sh`. It adds one commit to the `release` branch with master's
   files, without the development history and without editor settings, and writes
   `../Servicedesk_SVNT-bundles/servicedesk-<date>.bundle` holding that branch only. It refuses
   files that name other service desk products. The server only ever sees the `release`
   branch.

Uncommitted files (such as `docs/security/`) are not in a commit, so they never reach the
bundle or the server.

## 1. Azure resources

In the Azure portal, in a new resource group (for example `rg-servicedesk-prod`), in the region
nearest your users (Central India for Asia/Kolkata):

**Virtual machine**
- Image: Ubuntu Server 24.04 LTS.
- Size:
  - Standard_D2s_v5 (2 vCPUs, 8 GB) for up to about 100 people at once;
  - Standard_D4s_v5 (4 vCPUs, 16 GB) above that.
  - The load test on the VM (step 11) confirms the choice. The size can be changed later with a
    restart.
- OS disk: Premium SSD, 128 GB. Attachments, the database and local backups all live on it.
  Setup > System status warns at 85% full, and the disk can be enlarged later.
- Sign-in: SSH public key only, no password.
- Identity: system-assigned managed identity **on**, so the backups go to storage with no key
  kept on the server.
- Auto-shutdown: **off**.

**Network**
- A static public IP address (Standard).
- Network security group, inbound:

  | Port | From | Why |
  | --- | --- | --- |
  | 443 | Any | the desk |
  | 80 | Any | the certificate check, and the redirect to HTTPS |
  | 22 | the office IPs only | SSH |

  Everything else is denied (the Azure default). The database has no published port.

**Storage account for backups**
- Standard, geo-redundant (GRS), so a copy also sits in the paired region. No public access.
- A private container, `servicedesk-backups`.
- Blob soft delete on, 30 days.
- A lifecycle rule that deletes backups after 90 days.
- Optional but recommended: a time-based retention policy on the container (for example
  30 days). Then even someone who breaks into the server cannot delete recent backups.
- Under Access control (IAM), on the container: role **Storage Blob Data Contributor** for the
  VM's managed identity. Nothing wider.

**Optional:** Azure Backup of the whole VM (a Recovery Services vault, daily). It is a second
layer, not a replacement: the desk's own backups are what the restore drill proves.

## 2. DNS

Add an A record for the desk's address that points to the static IP, with a short TTL (300
seconds) at first. If your domain has CAA records, allow `letsencrypt.org`. Check with
`nslookup <address>` before step 4: Caddy can only get the certificate once the name points
to the server.

## 3. Prepare the server

Over SSH, as the admin user (I will give these as a command sheet to paste):

1. Server time zone: `sudo timedatectl set-timezone Asia/Kolkata`. Cron times are then local.
2. Updates: `sudo apt update && sudo apt full-upgrade`, then automatic security updates
   (`unattended-upgrades`), with automatic reboots at a quiet hour (for example 03:30). Docker
   and the stack come back by themselves after a reboot.
3. Docker Engine and the Compose plugin, from Docker's own apt repository, enabled at boot. Add
   the admin user to the `docker` group, so the commands below run without `sudo`.
4. Docker log rotation in `/etc/docker/daemon.json`. Without it the container logs grow until
   the disk is full:
   ```json
   { "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "5" } }
   ```
5. The Azure CLI, for the backup copies. Check that the VM's identity works:
   `az login --identity`.
6. `/opt/servicedesk`, owned by the admin user.

The Azure network security group is the firewall. Do not rely on `ufw` for Docker's ports:
Docker writes its own rules around it.

## 4. Install the desk

1. Copy the bundle: `scp servicedesk-<date>.bundle <admin>@<server>:/tmp/`.
2. On the server: `git clone -b release /tmp/servicedesk-<date>.bundle /opt/servicedesk`.
3. `cp .env.deploy.example .env.deploy`, `chmod 600 .env.deploy`, and fill it in:
   - `DOMAIN` and `APP_URL`: the desk's address (`APP_URL` with `https://`).
   - `POSTGRES_PASSWORD`: `openssl rand -base64 32`, and the same value inside `DATABASE_URL`.
   - `SETTINGS_SECRET_KEY`: `openssl rand -base64 32`.
   - `APP_TIME_ZONE` and `TZ`: `Asia/Kolkata`.
   - `TRUSTED_PROXY_COUNT`: `1` (Caddy only; nothing else in front on Azure).
   - `SMTP_*` and `IMAP_*`: leave empty. Mail is set in Setup in step 5.
   - `SEED_ADMIN_EMAIL`: a real administrator's address. `SEED_ADMIN_PASSWORD`: a long
     temporary password, removed again in this step.
4. Save the whole `.env.deploy` in the password manager. Save also a one-line file
   `settings-key.env` holding `SETTINGS_SECRET_KEY=...`, kept with the backups and away from
   the server. Without the key, the saved Microsoft secrets have to be entered again, and
   two-factor sign-in works only with recovery codes.
5. Build and start, then create the first administrator. The seed adds the default lists and
   that one administrator. Never run `db:seed:sample` on production.
   ```bash
   scripts/check-lockfile.sh
   APP_VERSION=$(git describe --always) docker compose --env-file .env.deploy -f docker-compose.prod.yml up -d --build
   docker compose --env-file .env.deploy -f docker-compose.prod.yml run --rm migrate npm run db:seed
   ```
6. Check:
   - `https://<address>` opens with a valid certificate;
   - `http://<address>` redirects to https;
   - the response carries `Strict-Transport-Security` (`curl -sI https://<address>`);
   - `https://<address>/api/health?worker=required` answers 200.
7. Sign in, change the administrator's password under Account, and set up their two-factor app
   (step 7). Then delete `SEED_ADMIN_PASSWORD` from `.env.deploy` and run the same `up -d`
   command again.

## 5. Microsoft 365 mail

Follow docs/MICROSOFT-365.md. In short:

1. **Exchange admin:** the shared mailbox (for example `helpdesk@svntech.com`).
2. **Entra admin:** an app registration "Service Desk mail", with no redirect address. Note its
   tenant ID and client ID, and add a client secret. Pick 12 months (24 at most) and put its
   expiry date in a calendar: mail stops on that day until a new secret is entered.
3. **Exchange admin:** RBAC for Applications, so the app may send as and read **only** the
   support mailbox. The commands are in MICROSOFT-365.md, section 2. Do not also grant
   Mail.Send or Mail.ReadWrite in Entra's API permissions: that would open every mailbox.
4. **Setup > Mail server settings**, for outgoing and incoming mail:
   - server type Microsoft 365, then the IDs, the secret and the mailbox;
   - **Test connection**, then Save;
   - "Check senders" on, with "Trusted mail server" left empty (Microsoft 365 names none).
5. Test:
   - a mail from outside to the mailbox becomes a request, and a reply lands on that request;
   - the desk's own mail arrives, and not in junk;
   - a mail with a forged sender is refused (Setup > Mailbox lists it with the reason). This
     checks the sender check (SEC-02) against the real Exchange headers: the desk reads each
     message whole from Microsoft Graph, Authentication-Results included. If Exchange Online
     quarantines the forged mail before the desk sees it, that is a pass too.
   - SPF, DKIM and DMARC pass for your domain. DKIM must be turned on for the custom domain in
     Microsoft 365.

Limit: through Microsoft Graph one mail with its attachments may be about 3 MB. Larger
attachments stay on the request and do not go by mail.

## 6. Sign in with Microsoft, and the user sync

Follow docs/MICROSOFT-ENTRA-SIGN-IN.md. In short:

1. **Entra admin:** a second app registration, "Service Desk sign-in". Keeping it apart from the
   mail app keeps the sign-in rights and the mail rights apart.
   - Redirect URI: platform Web, with the address shown on the desk's Setup page
     (`https://<address>/auth/entra/callback`).
   - A client secret, with its expiry in the calendar too.
   - Under Enterprise applications: "Assignment required" Yes, with the "Service Desk users"
     group assigned. Microsoft then turns everyone else away before they reach the desk.
2. **Setup > Users & permissions > Sign in with Microsoft:**
   - the tenant ID, client ID and secret;
   - Password sign-in: "Everyone may still use a password", so requesters outside your tenant
     (contractors, vendors, people who write in by mail) keep a desk password. "Only
     administrators (Setup rights)" is the stricter choice, once every requester is in the
     tenant;
   - tick "Offer Sign in with Microsoft".

   Test with one real account.
3. **The sync:**
   - **Entra admin:** application permissions User.Read.All and GroupMember.Read.All on the
     sign-in app, with admin consent.
   - **First run:** in Setup, enter a small test group of 2 or 3 people, then Sync now. Check
     the result.
   - **Then:** change to the "Service Desk users" group, tick "Add Entra users who have no desk
     account", and tick the nightly sync.
   - The sync adds requesters only. Technicians and their roles are given in Setup.

## 7. Two-factor sign-in

Each administrator sets up an authenticator app under Account and keeps their recovery codes.
Once all of them have done so, set Setup > Two-factor sign-in to "People with Setup rights".
Staff who sign in with Microsoft follow your Entra multi-factor rules instead.

## 8. Backups off the server, and the restore drill

1. I add a short script, `scripts/backup-offsite.sh`. It uploads the night's two backup files
   to the storage container with the VM's identity (`az storage blob upload --auth-mode login`),
   and I test it on the server. Cron, nightly:
   ```cron
   15 2 * * *  cd /opt/servicedesk && scripts/backup.sh >> backups/backup.log 2>&1 && scripts/backup-offsite.sh >> backups/backup.log 2>&1
   ```
2. Run it once by hand. Then check that the files are in the container and that Setup > System
   status lists the backup.
3. **Restore drill.** Bring the kept `settings-key.env` to the server for the run
   (`chmod 600`), then delete it again:
   ```bash
   cd /opt/servicedesk && DRILL_KEY_FILE=$HOME/settings-key.env scripts/restore-drill.sh
   ```
   It must pass, and System status lists it. This proves both the backup and the copy of the
   key.
4. Once: download one backup from the container to another machine and check that it opens
   (`pg_restore --list`). A backup that only ever went up was never tried coming back.

## 9. The outside uptime monitor

Nothing on the server can warn anyone when the whole server is down. Add an Application
Insights **standard availability test** (or any uptime service) on
`https://<address>/api/health?worker=required`: every 5 minutes, from 3 locations, with an alert
mail to the administrators. Test it: stop the worker for 15 minutes
(`docker compose ... stop worker`). The test should fail and mail, and Setup > System status
shows the worker as late. No bell alert comes: the checks that raise alerts run in the worker
itself, which is why the outside monitor is needed. Then start the worker again.

## 10. Your data

In Setup:
1. Instance name and logo; operational hours and holidays.
2. Sites, departments, technician groups, categories.
3. Priorities and the priority matrix, SLAs.
4. Request templates and the service catalog.
5. Which notification rules are on.
6. Technicians and their roles.

Assets come from their import. Review the defaults the seed added (for example the placeholder
products and the sample standard change template), and delete what you will not use.

## 11. Go-live checks

| Check | How |
| --- | --- |
| HTTPS only | http redirects; HSTS header present |
| Sign-in throttling sees the real addresses (SEC-08) | Five wrong passwords from a phone on mobile data: that phone is held back, and sign-in from the office still works |
| Mail both ways, and the forged-sender refusal | Step 5 |
| Microsoft sign-in and the sync | Step 6 |
| Two-factor for administrators | Step 7 |
| Backups off the server, and the drill passed | Step 8 |
| Uptime alert | Step 9 |
| Load test on the VM, with your numbers | I prepare it, to run before your data goes in. The kit starts a separate copy (127.0.0.1 only) and writes test sign-ins straight into the copy's database, so its commands need Node. Either Node goes on the VM for the run, or the copy is started on the VM and this PC drives it through an SSH tunnel carrying ports 3300 and 55433. The copy is removed afterwards |
| User acceptance test | A few technicians and requesters work real cases for 3 to 5 days |
| External penetration test | By an outside tester, against the live address, with test accounts |

## Later: upgrades

1. **On this PC:** move `master` up, then `scripts/release-bundle.sh` for a new bundle.
2. **On the server:**
   - copy the bundle, then `git pull /tmp/servicedesk-<date>.bundle release`;
   - `scripts/backup.sh`;
   - build the new image, then try it on that backup with `DRILL_IMAGE=<tag> scripts/restore-drill.sh`;
   - start it as in DEPLOYMENT.md, section 3;
   - `docker image prune` afterwards, to free the disk.

Keep a calendar entry for each Microsoft client secret's expiry. The certificate renews itself.
