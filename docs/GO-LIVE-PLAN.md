# Go-live plan

> The desk has been live since December 2026, and this plan is kept as it was written. What was still open at
> the end, and what Phase 396 closed, is in docs/SPEC.md under "Phase 396" and "Go-live".

What remains between the built desk (Phases 1 to 168) and a production launch: what to change in the code, what to set up on the server, and what to check before people use it.

It draws on the security review of 2026-11-08 (docs/security/2026-11-08-review.md), the deployment guide, and the go-live check after Phase 161.

**Status:**
- **Fixed:** SEC-01, 03, 04, 06, 07, 09 to 13 (Phases 161, 164 and 165).
- **Fixed with limits:**
  - SEC-02 needs Authentication-Results from the receiving server;
  - SEC-05: the development database keeps its default password;
  - SEC-08: holding back by address needs the real client address behind the proxy;
  - SEC-14: old rows stay readable until saved again;
  - SEC-16: mail servers on the internal network are still allowed.
- **Left as it is, by decision:** SEC-15.
- Phases 165 and 166 are built, and the load test kit (Phase 167) and the restore drill (Phase 168).
- The Studio redesign is merged into feat/phase-14.
- Next: production setup, with you.

## Phase 165 — Go-live hardening (built)

One change from the plan below: item 8 does not reuse the webhook rule. Mail servers on the internal network stay allowed, because on-site mail servers are common; only this machine and link-local addresses are refused. docs/SPEC.md, Phase 165, has the detail.

Each item is small; together they take about a day, with tests.

| # | Item | Why | What changes |
|---|---|---|---|
| 1 | **HTTPS only** (SEC-06) | Passwords must never cross the network in clear text; with an http address, HSTS is never sent. | Caddyfile: the `http://` site moves to a separate local-only file (`deploy/Caddyfile.local`), so a real domain gets HTTP→HTTPS redirects and HSTS. The start-up check refuses an `http://` APP_URL in production, except on `*.localhost`. |
| 2 | **Required production settings** (SEC-07) | Without `SETTINGS_SECRET_KEY`, no mail server password, Microsoft secret or two-factor secret can be kept. | The start-up check stops production when the key is missing or malformed, instead of only warning. It also warns while `SEED_ADMIN_PASSWORD` is still set after the first administrator exists. |
| 3 | **Each container gets only its own secrets** (SEC-13) | Today the database and Caddy also see the mail passwords and the settings key. | `docker-compose.prod.yml` gives each service an explicit variable list: `db` gets its password only, `caddy` gets DOMAIN only, and web, worker and migrate get the app settings. `.env.deploy.example` and DEPLOYMENT.md follow. |
| 4 | **Unsent mail is not "Sent"** | In production with no mail server, the outbox marks mail as sent while it only went to the log, so nobody notices it is missing. | Without a transport, production marks the mail as failed with "No outgoing mail server is set up". Setup > Mail server and the outbox show it. Development keeps the log line. |
| 5 | **Fonts in the repository** | The image build downloads fonts from Google; that download has already failed builds twice. | The Plus Jakarta Sans and Geist Mono files (open licences) are kept in the repository and loaded with `next/font/local`. The build makes no outside call. |
| 6 | **OpenSSL in the image** | Prisma looks for OpenSSL at start-up and warns when it is missing. | Add `openssl` to the runtime stage. Check that the warning is gone in the `migrate` and `web` logs. |
| 7 | **Lock-file check** | npm on Windows drops Linux-only packages from `package-lock.json`, and then `npm ci` fails in the image. | `scripts/check-lockfile.sh` runs `npm ci --dry-run` in the Linux node image, before each production build. DEPLOYMENT.md does not say so yet. |
| 8 | **Test connection limited** (SEC-16, optional) | A Setup administrator can make the server probe any internal host and port. | The mail server's "Test connection" uses the webhook address rule from Phase 161, so internal addresses need `WEBHOOK_ALLOWED_HOSTS`. |

**Tests:**
- unit tests for the start-up check;
- an integration test for mail without a transport;
- the production stack rebuilt, with the HSTS header, health check and logs checked.

## Phase 166 — Watching the running desk (built)

Built as planned, with these changes:
- Alerts go to the people whose role may manage Setup > Data, where the status page is, so every link in an alert opens for its reader.
- They come in the bell as well as by mail. A problem with outgoing mail comes in the bell alone.
- A problem must show on two checks in a row (5 minutes apart) before anyone hears.
- The outside monitor uses `/api/health?worker=required`, which answers 503 when the worker is late.
- `scripts/backup.sh` records each backup in the database, since the app cannot see the backup folder.

docs/SPEC.md (Phase 166) and docs/DEPLOYMENT.md (section 8) have the detail.

| # | Item | What it does |
|---|---|---|
| 1 | **Worker heartbeat** | Each worker run records when it last ran. `/api/health` then reports `worker: ok` or `late` (more than 10 minutes), without failing the web container's own health check. |
| 2 | **Alerts to administrators** | A worker job mails people with Setup rights (once per problem, not every run) when: outgoing mail keeps failing, the incoming mailbox cannot be read, the Entra sync fails, the newest backup is older than 2 days, or the storage disk is over 85% full. |
| 3 | **System status page** | Setup > System status shows the same checks, the last backup, the version and the pending migrations. |
| 4 | **Uptime check outside the server** | Documented: point an outside monitor (any uptime service) at `https://<domain>/api/health`. It is the only check that still works when the server itself is down. |

## Production setup (on your server, with you)

About 1 to 2 days, mostly waiting on DNS, mail and Microsoft.

docs/SERVER-SETUP-AZURE.md is the step-by-step plan for the setup chosen on 2026-11-10: an Azure Linux VM open on the internet, Microsoft 365 mail, and sign-in with Microsoft.

1. **Server:** Linux with Docker. Only ports 80 and 443 open; SSH limited to your addresses. Automatic security updates on.
2. **Domain:** a DNS record for the desk's name pointing at the server; Caddy obtains the certificate itself.
3. **`.env.deploy`:**
   - generate `POSTGRES_PASSWORD`, the app's own password in `DATABASE_URL`, and `SETTINGS_SECRET_KEY`;
   - keep a copy of the key with the backups, away from the server;
   - after the first sign-in, remove `SEED_ADMIN_PASSWORD`.
4. **Mail:** SMTP and IMAP, or Microsoft 365 (docs/MICROSOFT-365.md). Send a test mail both ways. Check that SPF, DKIM and DMARC pass, since the sender check from Phase 161 relies on them.
5. **Microsoft Entra** (optional, docs/MICROSOFT-ENTRA-SIGN-IN.md):
   - register the app with the real redirect address;
   - sign in once with a real account;
   - run "Sync now" with a test group first, before the whole organisation. Phases 162 and 163 were tested only against a stand-in for Microsoft.
6. **Two-factor sign-in:** each administrator sets up their own app first. Then set Setup > Two-factor sign-in to "People with Setup rights".
7. **Backups:**
   - the nightly `scripts/backup.sh` in cron, with copies off the server;
   - one restore drill before launch (`scripts/restore-drill.sh`, Phase 168), with the copy of the settings key you keep with the backups, to prove the backups work.
8. **Data:** import users (or the Entra sync), sites, groups, categories, SLAs and any assets. Remove the sample data.

## Before people use it

| Check | Who | Time |
|---|---|---|
| **User acceptance test:** a few technicians and requesters work real cases for a few days (raise, assign, reply by mail, approve, close, report) | your team | 3 to 5 days |
| **Load test:** the expected number of people at once, plus mail coming in, against a copy of production. The kit is built (Phase 167, docs/LOAD-TEST.md); it needs your numbers and a machine like the server | me, with your numbers | half a day |
| **External penetration test** of the live address, by someone who did not build it | an outside tester | as booked |
| **Restore drill** (setup step 7): `scripts/backup.sh`, then `scripts/restore-drill.sh` on the server (Phase 168); Setup > System status shows the result | you and me | 1 hour |

## The new look (merged)

The Studio redesign from `claude/ui-redesign-6435c2` is merged, so the user acceptance test covers the new look. docs/REDESIGN.md describes it. The full browser test run passes on the merged desk.

## Rough timeline

| Step | Time |
|---|---|
| Phase 165, go-live hardening | done |
| Phase 166, watching the desk | done |
| Phase 167, load test kit | done |
| Phase 168, restore drill | done |
| Redesign merge (done) and its full test run | 1 day |
| Production setup | 1 to 2 days |
| User acceptance test, load test, restore drill | about 1 week |
| External penetration test | as booked |

In all, about **2 to 3 weeks** to launch, most of it testing with real people.
