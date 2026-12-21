# SVNT Service Desk

IT service management portal (incidents, service requests, SLAs, self-service portal,
knowledge base, problems, changes with CAB approval, releases, assets, software licences
a CMDB, reports, contracts, purchase orders, projects and preventive maintenance) built with Next.js 16, PostgreSQL and Prisma 7. The feature plan is in
[docs/SPEC.md](docs/SPEC.md).

## Requirements
- Node.js 24+
- Docker Desktop (for PostgreSQL)

## First-time setup
```bash
npm install
cp .env.example .env          # then set SEED_ADMIN_* values (and APP_TIME_ZONE / TZ)
npm run db:up                 # starts PostgreSQL on localhost:5433
npm run db:deploy             # applies migrations
npm run db:seed               # roles, default site/hours/holidays, groups, first admin
npm run dev                   # http://localhost:3000 (or: npm run dev -- --port 3100)
npm run worker                # in a second terminal: email, SLA timers, inbound mail
```
Sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `.env`. The seed never
overwrites an existing admin's password.

Set `APP_TIME_ZONE` to your working time zone (see `.env.example`): date-and-time form
fields are shown and read in it, while sites, freeze windows and maintenance schedules carry
their own zone.

## Scripts
| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm run db:migrate` | Create and apply a new migration (development) |
| `npm run db:deploy` | Apply pending migrations (production) |
| `npm run db:seed` | Idempotent seed |
| `npm run worker` | Background worker: email outbox, inbound mail, SLA checks, auto-close, scheduled reports, contract reminders, preventive maintenance |
| `npm test` | Unit tests (no database) |
| `npm run test:int` | Integration tests against the dev database |
| `npm run test:int:split` | The same tests in parts side by side, each on a fresh database of its own (Phase 396) |
| `npm run test:e2e:split` | The browser tests in parts side by side, each on a copy of the dev database (Phase 396) |
| `npm run audit:deps` | Known holes in the packages the desk runs on (Phase 396) |
| `npm run test:e2e` | Browser tests against a production build on port 3200 (Playwright; creates and removes throwaway users). `E2E_DEV=1` targets `next dev` instead |
| `CRAWL=1 npx playwright test e2e/zz-crawl.spec.ts` | UI deep check: signs in as admin, technician and requester and opens every linked page, recording error pages, console errors and sideways scrolling on a phone screen (results in `test-results/crawl-<role>.json`; `CRAWL_MAX` caps pages per role) |

## Email
- Outgoing: set `SMTP_*` in `.env`. Without `SMTP_HOST` the worker logs emails instead of sending them.
- Incoming: set `IMAP_*` to a support mailbox. New mail becomes a request; replies are threaded onto the
  request by Message-ID headers or the `[INC-42]` tag in the subject. Auto-replies and bounces are ignored.

## Project layout
- `prisma/schema.prisma` - data model; `prisma/seed.ts` - seed
- `src/lib/db.ts` - Prisma client (pg driver adapter)
- `src/lib/auth/session.ts` - DB-backed sessions, `requireUser`, `requirePermission`
- `src/lib/permissions.ts` - permission catalogue and system roles
- `src/lib/audit.ts` - audit log helper
- `src/app/(console)` - technician console; `src/app/portal` - requester portal
- `src/proxy.ts` - redirects signed-out visitors to `/login`
- `src/lib/requests/` - request service (create/update/comments), SLA engine, business rules,
  auto-assign, notifications, inbound email, access scoping (`scope.ts`)
- `src/lib/solutions/` - knowledge base service and full-text search
- `src/lib/problems/`, `src/lib/changes/`, `src/lib/releases/` - one service and one scoping
  function per module; `changes/windows.ts` holds the freeze / maintenance window maths
- `src/lib/work/` - notes, tasks and time entries shared by problems, changes and releases
- `src/lib/assets/` - asset service (assignment, loans, acknowledgements), CSV import,
  licences and compliance; `src/lib/cmdb/` - CIs, relationships, impact analysis
- `src/lib/reports/` - report datasets (each scoped by its module), engine, library, schedules
- `src/lib/contracts/`, `src/lib/purchases/`, `src/lib/projects/`, `src/lib/maintenance/` -
  Stage 6 operations modules
- `src/worker/` - background worker and scheduled jobs
- `storage/` - uploaded attachments (outside the web root, served only through `/attachments/[id]`)

## Security notes
- Passwords hashed with bcrypt (cost 12); 5 failed sign-ins lock the account for 15 min.
- Session cookie is httpOnly, SameSite=Lax, Secure in production; only a SHA-256 hash
  of the token is stored. Sessions end after 12 h of inactivity and at most 7 days after
  sign-in.
- Every sign-in and failed attempt is written to the audit log.
- Per-address throttling of failed sign-ins and password reset requests (stored in the
  database, so it holds across processes); a nonce-based Content Security Policy; HSTS over
  https; sign-in redirects stay on this site.

## Production
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Docker Compose stack (PostgreSQL, migrations,
web, worker, Caddy for TLS), upgrades, email setup and `npm run mail:check`, backups with
`scripts/backup.sh` and restores with `scripts/restore.sh`.

## Testing safety
`npm run test:int` and `npm run test:e2e` create and delete records in whatever database
`DATABASE_URL` points at. Run them only against a development database, never production.
The integration tests also run the contract-reminder, asset/licence expiry-reminder and
preventive-maintenance jobs over the whole database, so any real data there would get
reminder emails queued and due maintenance records raised.
