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
   files, without the development history, editor settings and the guides in `docs/guides`
   (hand those out as PDFs), and writes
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
- A lifecycle rule that deletes backups after 90 days. It must be longer than the retention below.
- **Required:** a time-based retention policy on the container (30 days), **locked**. Then nobody,
  not even someone who breaks into the server, can delete or change a backup younger than that.
  In the portal: the container > Access policy > Immutable blob storage > Add policy > Time-based
  retention, 30 days. Check that a backup still copies (step 8), then choose **Lock policy**. A
  locked policy cannot be removed or shortened, only lengthened, so lock it once you are sure of the
  number of days. Unlocked, an administrator of the subscription can still take it away.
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

Over SSH, as the admin user set when the VM was made. Paste each block in turn: each ends with
a check, and each is safe to run again.

**3.1 Time zone and updates.** Cron times are then local.
```bash
sudo timedatectl set-timezone Asia/Kolkata
sudo apt-get update && sudo apt-get -y full-upgrade
timedatectl | grep "Time zone"
```

**3.2 Automatic security updates, with restarts at 03:30.** Ubuntu installs security updates
by itself already; this lets it restart the server when an update needs it, at a quiet hour,
after the 02:15 backup. Docker and the desk start again by themselves.
```bash
sudo apt-get install -y unattended-upgrades
printf '%s\n' 'Unattended-Upgrade::Automatic-Reboot "true";' 'Unattended-Upgrade::Automatic-Reboot-Time "03:30";' | sudo tee /etc/apt/apt.conf.d/52servicedesk-reboot
apt-config dump | grep Automatic-Reboot
```

**3.3 Docker Engine and Compose,** from Docker's own repository, as Docker's install guide
gives it.
```bash
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```
Sign out and in again, so the `docker` group applies, then check:
```bash
docker run --rm hello-world && docker compose version
```

**3.4 Docker log rotation.** Without it the container logs grow until the disk is full. It
applies to containers made after it, so it comes before step 4.
```bash
echo '{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "5" } }' | sudo tee /etc/docker/daemon.json
sudo systemctl restart docker
docker info --format '{{.LoggingDriver}}'
```
The check prints `json-file`.

**3.5 Azure CLI and the VM's identity,** for the backup copies (step 8). The install line is
Microsoft's own.
```bash
curl -fsSL 'https://azurecliprod.blob.core.windows.net/$root/deb_install.sh' | sudo bash
az login --identity --allow-no-subscriptions --only-show-errors > /dev/null && echo "identity OK"
az storage blob list --account-name <storage-account> --container-name servicedesk-backups --auth-mode login --output table
```
The last line lists the container, still empty. "AuthorizationPermissionMismatch" means the
role from step 1 is missing, or not applied yet (that can take a few minutes).

**3.6 The desk's folder, and an SSH check.**
```bash
sudo install -d -o "$USER" -g "$USER" /opt/servicedesk
sudo sshd -T | grep -E '^(passwordauthentication|permitrootlogin) '
```
Expect `passwordauthentication no`, and `permitrootlogin` set to `no` or
`without-password`.

The Azure network security group is the firewall. Do not rely on `ufw` for Docker's ports:
Docker writes its own rules around it.

## 4. Install the desk

1. Copy the bundle: `scp servicedesk-<date>.bundle <admin>@<server>:/tmp/`.
2. On the server: `git clone -b release /tmp/servicedesk-<date>.bundle /opt/servicedesk`.
3. `cp .env.deploy.example .env.deploy`, `chmod 600 .env.deploy`, and fill it in:
   - `DOMAIN` and `APP_URL`: the desk's address (`APP_URL` with `https://`).
   - `POSTGRES_PASSWORD`: `openssl rand -hex 32` (the database superuser; the app never uses it).
   - `DATABASE_URL`: a second `openssl rand -hex 32` in place of `CHANGE_ME` (the app's own role).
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

1. `scripts/backup-offsite.sh` copies the backups off the server:
   - It signs in as the VM's identity, so no storage key is kept on the server.
   - It uploads the backup files the container does not have yet. It never overwrites one, so
     it works under the retention policy and is safe to run again.
   - It checks that the newest backup arrived whole (the same size as on the server).
   - It writes the outcome to Setup > System log: an ERROR line when it failed, with the reason, and
     one when the container has no retention policy (section 1). It cannot see whether the policy
     is locked: check that in the portal.
2. Run both by hand once:
   ```bash
   cd /opt/servicedesk && scripts/backup.sh && BACKUP_STORAGE_ACCOUNT=<storage-account> scripts/backup-offsite.sh
   ```
   Then check:
   - the three files are in the container (Azure portal, or the `az storage blob list` line from
     step 3.5);
   - Setup > System status lists the backup;
   - Setup > System log has the off-site line.
3. Nightly, with `crontab -e` as the admin user (one line):
   ```cron
   15 2 * * *  cd /opt/servicedesk && scripts/backup.sh >> backups/backup.log 2>&1 && BACKUP_STORAGE_ACCOUNT=<storage-account> scripts/backup-offsite.sh >> backups/backup.log 2>&1
   ```
   Look at Setup > System log on the first mornings. The System status alerts know about the
   backups on the server, not the copies.
   With backups on the schedule in Setup > Backups instead (docs/DEPLOYMENT.md, section 5), install
   only the backup timer, and let it make the off-site copy right after each backup:
   - In `.env.deploy`, list the storage account in `BACKUP_OFFSITE_ACCOUNTS` (several separated by
     ":"), then restart the stack so the app reads it (`docker compose --env-file .env.deploy -f
     docker-compose.prod.yml up -d`).
   - In Setup > Backups, tick "Copy each backup to Azure storage" and give the account and the
     container. Each backup in the page's list then says whether its copy was made, or why not.
   ```cron
   */5 * * * *  cd /opt/servicedesk && scripts/backup.sh --queue >> backups/backup.log 2>&1
   ```
   Use one or the other: not the nightly line above together with the timer. A server that kept a
   separate off-site line (`15 3 * * * ... scripts/backup-offsite.sh`) from before can drop it once
   the copy is switched on in Setup; kept, it only repeats work, as the script never overwrites a file.
4. **Restore drill.** Bring the kept `settings-key.env` to the server for the run
   (`chmod 600`), then delete it again:
   ```bash
   cd /opt/servicedesk && DRILL_KEY_FILE=$HOME/settings-key.env scripts/restore-drill.sh
   ```
   It must pass, and System status lists it. This proves both the backup and the copy of the
   key.
5. Once: download one backup from the container to another machine and check that it opens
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
2. **On the server:** copy the bundle, then `scripts/upgrade.sh /tmp/servicedesk-<date>.bundle`
   (DEPLOYMENT.md, section 3). It backs up, builds the new image, tries it on that backup, starts
   it, checks the sign-in page at the public address, and starts the old version again when a
   check fails. Run `docker image prune` afterwards, to free the disk.

Keep a calendar entry for each Microsoft client secret's expiry. The certificate renews itself.
