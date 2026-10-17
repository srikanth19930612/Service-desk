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

## Stage 4 — Problem & Change management (+ Releases) (built; see status below)

### Stage 4 status
Built and tested (unit, integration and browser tests); audit notes in `docs/audit/07`.
- Problems (PB-n): details, analysis (impact, root cause, symptoms), solution (workaround,
  resolution, known-error flag), status with closure code, linked requests (one problem per
  request), notes, tasks, time spent, history, trash. Resolving or closing needs a root cause
  and resolution (setting); a known error needs a workaround. The workaround shows on linked
  requests in the console only, never in the portal. Problems can be raised from a request.
- Changes (CH-n): types (with default workflow and an emergency flag), risk, reason, roles
  (requester, owner, manager, implementer, reviewer, line manager, UAT owner), plans
  (impact, rollout, backout, checklist), schedule and downtime, closure code.
  - Stage engine: eight fixed stages; workflows choose which stages a change uses (normal,
    emergency, standard without CAB). A change follows its type's default workflow; only
    change approvers may pick another, so a major change cannot skip the CAB. Statuses per stage are admin-editable and email the
    roles they list; the engine acts on built-in status keys, never names. Moving on needs
    the stage's tasks finished; send-back needs a reason; cancelling needs a reason;
    double submits are refused.
  - CAB: boards with members; entering CAB evaluation starts a round with the members at that
    moment; "every member" or "first decision" rule; rejecting needs a reason; a change sent
    back before CAB gets a fresh round later. Members decide on /approvals, so they need no
    console access.
  - Freeze and maintenance windows (one-off, daily, weekly on chosen days, monthly; time
    zone aware, emergency changes exempt): warn or block per setting; changes outside every
    applicable maintenance window are flagged; overlapping changes are listed. Change calendar.
  - Links to requests (started by / caused by), problems and releases.
- Releases (RL-n): nine fixed stages on the same status engine, release roles, plans,
  schedule, closure codes, linked changes; a release can be started from a change.
- Shared: notes, tasks (per stage) and time entries in one set of tables with a database
  check that each row has exactly one owner; history in the audit log; scoping functions per
  module used by every page and action.
- Technicians see all problems, changes and releases and can edit, assign and close those of
  their groups (or where they hold a role). Emails link portal-only people to /approvals,
  never to console pages. Email replies to problem / change / release / knowledge-base
  notifications are ignored instead of becoming new requests.
- Fixed along the way: forms no longer lose typed input when a save fails, and show the saved
  values (including dropdowns) after a save; repeated forms on one page get unique field ids
  so labels point at the right inputs.
Not built in Stage 4: problem / change / release templates, the visual workflow designer
(workflows are stage checklists), CMDB / asset links (Stage 5), approvals other than CAB
for releases, custom fields, form rules. Date-time inputs use the server's time zone.

## Stage 5 — Assets & CMDB (built; see status below)

### Stage 5 status
Built and tested (unit, integration and browser tests). The reference portal could not be
re-inspected for this stage; the design comes from the first-pass notes (see
`docs/audit/08-assets-cmdb.md`), so details are our own choices.
- Lookups (admin "Assets & CMDB"): product types (IT, non-IT, component), products, vendors,
  asset states with built-in keys, software titles, CI types (tree), relationship types.
- Assets: unique tags (auto-numbered with a prefix when empty), unique serials, product,
  state, site, location, department, assigned person, components (parent asset, loops
  refused), vendor, purchase cost and date, warranty, straight-line book value, network
  details, notes, trash, field history. Assigning puts an asset in use, returning puts it in
  store, disposed or expired assets cannot be assigned. Views: in store, in use, on loan,
  overdue loans, warranty ending, not yet confirmed.
- Loans with due dates; acknowledgements: the assignee confirms or disputes receipt in the
  portal ("My assets"); only the assignee can answer.
- CSV import: validates every row first (products, states, sites, people by email; never
  creates people), shows a preview, then writes all rows or none. Rows matching an existing
  tag update only the cells filled in, and only assets the importer may edit. Confirmation
  emails to assignees are off unless ticked.
- Software and licences: licence types, seats, expiry, cost, vendor; seats given to an asset
  or a person (never more than bought); installations; compliance view (seats bought vs
  given vs installed, not-allowed software). Licence keys are masked; only asset admins
  (admin.assets) can see or set them; they are never written to history.
- CMDB: CIs (optionally one per asset, created with "Add to CMDB"; deleting the CI frees the
  asset), relationships stored once
  with a name and an inverse name, impact direction per relationship type, impact analysis
  (cycles cut, depth and size capped), relationship map (server-drawn, up to 50 CIs, with a
  table view).
- Links: requests to assets; problems and changes to CIs. Changes show the CIs their work
  could affect, and so does the CAB card on /approvals.
- Permissions: technicians can view, add and edit assets (not delete); a GROUP grant on
  assets means the user's sites. New admin area "admin.assets".
Not built in Stage 5: discovery and scanning, physical audits, consumables and replenishment,
asset groups, purchase-order links, depreciation other than straight line, expiry reminder
emails, barcode / QR labels, CI attributes per type.

## Stage 6 — Reports & analytics, Projects, Purchases, Contracts, Maintenance (built; see status below)
- Report library + custom report builder, charts, scheduled reports.
- Projects/milestones/tasks; purchase orders; contracts with renewal reminders;
  preventive maintenance schedules.

### Stage 6 status
The reference portal could not be re-inspected; Stage 6 is designed from the first-pass
notes in `docs/audit/05-other-modules.md`.

Built and tested (unit, integration and browser tests):
- Reports over requests, problems, changes, releases, assets, survey responses and
  solutions. Every report runs each module's own access rules for the person viewing it,
  so a report never shows more than the module would; the reports permission only decides
  who can use reports. Only fields defined in code can be used.
- Report types: summary (one grouping, exact counts), matrix (two groupings), over time
  (day / week / month in the first site's time zone, stated on the report) and lists of
  records with links. Measures include clock-hour averages (resolution, first response),
  survey score and totals (asset cost, solution views). Results that hit the row limit
  say they are partial.
- A built-in library of 18 reports (in code, so it updates with the app), a builder,
  saved reports (private or shared; shared reports still run with each viewer's access),
  CSV export with the formula guard, bar and column charts with a table next to each.
- Scheduled report emails (daily, weekly, monthly): recipients must be active technicians
  who can see the data; each gets the report as they would see it, as a short summary with
  a sign-in link; each run is claimed once even with several workers.
- Contracts (CT-n): type, vendor, owner, dates, value, covered assets; status from the dates
  (not started, active, ending soon, ended); one reminder email per end date to the owner and
  chosen technicians (changing the end date re-arms it); renewal creates a linked contract
  starting the day after.
- Purchase orders (PO-n): lines with optional products, cost centres and GL codes; draft,
  approval (never by the person who raised it; rejecting needs a reason), ordered, received.
  Receiving never exceeds the ordered quantity, cannot happen twice for the same items, and
  turns product lines into in-store assets linked to the order line.
- Preventive maintenance: schedules that raise a request (optionally from a template) or a
  change (workflow from its change type) daily, weekly on chosen days, monthly or once, in a
  stated time zone. Records go through the normal services (SLA, rules, auto-assign). After
  downtime a schedule raises one record, then moves to its next future run; runs are claimed
  once.
- Projects (PRJ-n): status, manager, members with roles, milestones, tasks with dates,
  owner, estimate and percent done; progress weighted by estimate; notes and time spent;
  a Gantt timeline with a table next to it. Stakeholders can only read; members can edit
  plans and tasks; only the manager (or someone with projects edit at ALL) changes the
  manager or the members.
- Reports cover contracts and purchase orders too (22 library reports).
- Navigation: one "Operations" entry for contracts, purchases, projects and maintenance.
- Permissions: contracts, purchases (with approve), projects and maintenance modules.
  Technicians read contracts and maintenance plans, raise purchase orders (not approve), and
  create projects and edit those they belong to. Contracts, purchases and projects have no
  group, so narrower grants mean "own" (owner, requester or member); purchases with SITE use
  the delivery site.
Purchase order forms hold up to 8 lines at a time (edit the order again to replace them).
Not built in Stage 6: project templates and timesheets, purchase order templates and
approval chains, contract templates, consumables, maintenance for tasks (only requests and
changes), report drill-down beyond opening the listed records, SQL / query reports.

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

Problems, changes and releases had a second pass (`07-problems-changes-releases.md`):
stage and status lists, CAB, risk, roles, workflows list, freeze windows. The visual
workflow designer itself was not opened.

Still to read before their stage starts: incident / service request template form
designer, life-cycle editor, SLA escalation detail, report builder. Asset and CMDB screens
were not re-inspected (see `08-assets-cmdb.md`).
