# SVNT Service Desk — feature spec & build stages

Built from the read-only audit in `docs/audit/` (00–05). Stack: Next.js 16 (App Router,
TypeScript), PostgreSQL (Docker), Prisma, zod, Tailwind. Our own design and branding.

## Stage 0 — Foundation (done)
Done:
- [x] Postgres via docker-compose, Prisma 7 schema + first migration + idempotent seed,
  `.env.example`.
- [x] Auth: email + password (bcrypt), DB-backed sessions (httpOnly cookie, hashed token,
  12 h idle timeout, 7-day absolute cap), logout, account lockout after 5 failures, safe `next` redirect.
- [x] Org model: regions, sites, departments, operational hours (per weekday), holiday
  groups + holidays.
- [x] Users: requesters + technicians, reporting manager, technician groups, user groups.
- [x] Roles & permissions (module x action with scope all / site / group / own); system
  roles Administrator, Site Administrator, Technician, Requester.
- [x] Audit log helper (used by sign-in); health endpoint; security headers.
- [x] Technician console shell + requester portal shell, role-based navigation.

- [x] Password reset by email, invitations for new users, change password.
- [x] Email outbox with SMTP delivery and retries (dev mode logs instead of sending).
- [x] Background worker (`npm run worker`, pg-boss schedules + outbox loop).
- [x] Admin screens: regions, sites, departments, operational hours, holiday groups,
  technicians / requesters, roles (permission grid), technician groups, user groups,
  audit log.
- [x] Inbound email poller (IMAP -> stored messages; turning them into requests is Stage 1).
- [x] Tests: unit (vitest) and end-to-end (Playwright, throwaway users with random passwords).

## Stage 1 — Incident & service request core (built; see status below)
- Lookups admin: category > subcategory > item, status (type + stop-timer + colour),
  priority (colour), impact, urgency, priority matrix (+ override flag), level, mode,
  request type, closure codes, task / worklog types.
- Requests: list with saved views (my / open / overdue / due today / unassigned / on hold /
  pending approval / followed...), filters, column chooser, bulk actions (assign, pick up,
  close, merge, link, delete -> trash), export CSV.
- Request form driven by templates; detail page with conversations (email replies,
  notes public/private), details, tasks, approvals, worklogs + timer, history,
  associations (linked requests), resolution, attachments.
- SLA engine: criteria-matched SLAs, response/resolution due dates honouring operational
  hours + holidays, stop-timer statuses, escalations (multi-level), violation flags.
- Business rules (on create / edit / email): criteria -> set fields / assign / notify.
- Technician auto-assign (round robin / load balancing, availability, exclusions).
- Closure rules, reopen rules, approval settings, ID prefixes, advanced portal settings.
- Notification rules + editable email templates with placeholders.
- Technician home: My Summary counters + dashboard widgets (by technician, by priority,
  by mode, SLA violations, approaching SLA, received / completed last 20 days).

### Stage 1 status
Built and tested (unit, integration and browser tests):
- Lookups admin (statuses with system keys, priorities, impact, urgency, levels, modes, request types,
  closure / task / worklog types), category tree, priority matrix, request settings (prefixes, reopen,
  closure rules, approval statuses).
- Requests: saved views, search, filters, sorting, paging, bulk pick-up / assign / status / trash /
  restore, CSV export; create and edit forms driven by templates (defaults, hidden and required
  fields, cascading category and group selects, attachments); detail page with conversations
  (replies, public / internal notes), details and resolution, tasks, worklogs and timer,
  multi-stage approvals, history, linked requests, merge, follow.
- Engines: SLA (business hours, holidays, site time zones, pause / resume, re-match, escalations up to
  four levels, overdue flags), business rules (conditions, set-field and email actions, cascade,
  operational-hours windows), auto-assign (round robin / load balancing, leave, exclusions),
  notification templates (13 events, editable, placeholders), auto-close of resolved requests.
- Email: outbox with retries, Message-ID threading, inbound IMAP with loop protection and
  requester creation.
- Technician dashboard and "My approvals" (open to any signed-in user, so managers who are
  requesters can approve).
- Permissions: list, detail, export, bulk actions and attachment downloads all use one scoping
  function; changing assignee or group needs "assign", completing a request needs "close".
- Requester emails do not link to a portal page yet (`{{request.portalLink}}` is empty until
  Stage 2); requesters reply by email.
Not yet built in Stage 1: form rules (conditional show/hide), reply / resolution templates,
custom (additional) fields, email commands, details-page layout customisation.

## Stage 2 — Self-service portal & service catalog (built; see status below)

### Stage 2 status
Built and tested (unit, integration and browser tests):
- Requester portal: home (welcome, search, announcements, catalog tiles, recent requests),
  catalog with search and categories, request forms with template questions and attachments,
  "my requests" (open / closed), request page (public conversation only, replies with files,
  approval progress, confirm-the-fix to close, cancel with reason), announcements.
- Service catalog admin: service categories; template editor section for category, cost,
  questions (7 answer types), up to three approval stages (manager, department head, named
  people), automatic tasks (on submission / on approval) and visibility (user groups, sites,
  departments).
- Approvals start automatically for catalog requests; approval tasks are added on approval.
- Satisfaction survey: settings (every Nth request, link validity, texts), questions,
  public one-time survey link emailed on resolve / close, results page (response rate,
  average score, answers and comments).
- Portal settings: close, cancel, show approvals, raise on behalf of colleagues, show costs.
Not yet built in Stage 2: form rules, reply / resolution templates, knowledge-base search in
the portal (arrives with Stage 3), requester view of department requests.

## Stage 2 plan (original)
- Requester portal: raise request from catalog, my requests, approvals, reply / close /
  cancel, KB search, announcements, profile; portal permission settings.
- Service categories, service request templates with resources (questions), multi-stage
  approvals, auto-tasks, cost visibility, template visibility rules.
- Form rules (show / hide / mandate / set value), reply & resolution templates.
- Customer satisfaction survey (settings, questions, results).

## Stage 3 — Knowledge base (Solutions) & announcements (built; see status below)

### Stage 3 status
Built and tested (unit, integration and browser tests):
- Solutions with numbers (SOL-n), topic tree, keywords, plain-text content, attachments,
  public/internal flag, review and expiry dates, views and helpful votes.
- Workflow: draft, submit for approval, approve / send back with reason (emails the author;
  approvers are anyone holding solutions.approve). Authors can revise their own article until
  it is published; after that only editors can change it. Editing a published article sends
  it for approval again (and takes it off the portal until then) unless the editor can
  approve. Approval can be switched off.
- Postgres full-text search (title > keywords > content, any-word matching ranked by
  relevance, safe against query injection), views: published, my drafts, pending, sent
  back, due for review, expired, all, trash.
- Requests: search solutions from a request, "use this" copies a public article into the
  resolution and links it (internal articles are only linked, since requesters see the
  resolution); "save this resolution as a solution".
- Portal: knowledge base search and articles (public, published, unexpired only), helpful
  votes, combined search of services and articles, suggestions while typing a problem.
- Settings: approval required, review period, portal access. Announcements were built in
  Stage 2.
Not yet built: article version history, rich-text formatting, per-group visibility of
internal articles.

## Stage 3 plan (original)
- Topic tree, solution approval workflow, visibility, review/expiry dates, votes,
  create from resolution, portal search.

## Stage 4 — Problem & Change management (+ Releases)
- Problems: analysis, workaround, root cause, linked incidents/changes.
- Changes: types, stage/status model, CAB approvals, roles, risk, plans, schedule,
  freeze/maintenance windows with conflict detection. Releases on the same engine.

## Stage 5 — Assets & CMDB
- Asset tree, products, vendors, states, assignment, loans, acknowledgements, import,
  software & licences; CMDB CI types and relationships map.

## Stage 6 — Reports & analytics, Projects, Purchases, Contracts, Maintenance
- Report library + custom report builder, charts, scheduled reports.
- Projects/milestones/tasks; purchase orders; contracts with renewal reminders;
  preventive maintenance schedules.

## Out of scope unless requested
Network discovery probes / SCCM, AI chatbot & predictive features, custom-function
scripting / marketplace, telephony, sandbox. These need separate decisions.

## Audit coverage
Read in detail: navigation, requests (list / form / detail), the full setup tree,
helpdesk lookups, SLA list and SLA editor (escalation detail not expanded: unconfirmed),
roles, business rules (list + editor), life cycles list, auto-assign, closure rules,
approval settings, advanced portal settings, requester portal settings, service catalog,
incident templates list, technician groups, sites, operational hours, holiday groups,
mail server settings, email command, survey settings, schedules, problems, changes,
solutions, assets, reports.

Deliberately not inspected: Notification Rules (the page only offers a one-time,
irreversible setup step), "Remove sample data" and "Quick setup".

Still to read before their stage starts: incident / service request template form
designer, life-cycle editor, SLA escalation detail, change workflow designer,
asset / CMDB detail, report builder, survey questions, the requester portal as an
end user sees it.
