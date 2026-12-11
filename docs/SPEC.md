# SVNT Service Desk — feature spec & build stages

Built from a read-only audit of a reference service desk. Stack: Next.js 16 (App Router,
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
Not built in Stage 1 (form rules, reply / resolution templates, additional fields and email
commands were added in Phase 7): details-page layout customisation.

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
Not built in Stage 2: nothing outstanding (form rules and reply / resolution templates came
in Phase 7, portal knowledge-base search in Stage 3, department requests in Phase 8).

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
  it is published; after that only editors can change it. Editing a published article
  creates proposed changes (Phase 7): the published text stays live until they are
  approved, unless the editor can approve. Approval can be switched off.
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
Not yet built: per-group visibility of internal articles. (Version history was added in
Phase 7, rich-text formatting in Phase 169.)

## Stage 3 plan (original)
- Topic tree, solution approval workflow, visibility, review/expiry dates, votes,
  create from resolution, portal search.

## Stage 4 — Problem & Change management (+ Releases) (built; see status below)

### Stage 4 status
Built and tested (unit, integration and browser tests).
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
Not built in Stage 4: the visual workflow designer (workflows are stage checklists),
approvals other than CAB for releases. (Purchase orders have approval chains since Phase 15.)
(CI links came in Stage 5, change templates in Phase 8, problem templates in Phase 10,
release templates in Phase 11. Date-time fields are read in the desk's time zone since
Phase 11; before that some forms used the server's zone.)

## Stage 5 — Assets & CMDB (built; see status below)

### Stage 5 status
Built and tested (unit, integration and browser tests). The reference portal could not be
re-inspected for this stage; the design comes from the first-pass notes, so details are our
own choices.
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
Not built in Stage 5: discovery and scanning. (Assets received from purchase orders are
linked to their order line since Stage 6; expiry reminders came in Phase 8; consumables,
the asset type tree and bulk changes in Phase 11; asset groups and barcode / QR labels in
Phase 12; physical audits, CI fields per type, dynamic groups and other depreciation
methods in Phase 15; business views, saved diagrams around a base CI, in Phase 170;
baselines, captures of CIs to compare later, in Phase 171.)

## Stage 6 — Reports & analytics, Projects, Purchases, Contracts, Maintenance (built; see status below)
- Report library + custom report builder, charts, scheduled reports.
- Projects/milestones/tasks; purchase orders; contracts with renewal reminders;
  preventive maintenance schedules.

### Stage 6 status
The reference portal could not be re-inspected; Stage 6 is designed from the first-pass
notes.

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
  a Gantt timeline with a table next to it. Since Phase 38 statuses and member roles are
  Setup lists: a member's project role decides what they may do (see Phase 38), and the
  manager (or someone with projects edit at ALL, or a role with full control of projects)
  changes the manager or the members.
- Reports cover contracts and purchase orders too (22 library reports).
- Navigation: one "Operations" entry for contracts, purchases, projects and maintenance.
- Permissions: contracts, purchases (with approve), projects and maintenance modules.
  Technicians read contracts and maintenance plans, raise purchase orders (not approve), and
  create projects and edit those they belong to. Contracts, purchases and projects have no
  group, so narrower grants mean "own" (owner, requester or member); purchases with SITE use
  the delivery site.
Purchase order forms hold up to 8 lines at a time (edit the order again to replace them).
(Phase 277: the form now has a row for every line, Add line for more, up to 100.)
Not built in Stage 6: maintenance for tasks (only requests and changes), SQL / query
reports. (Report drill-down came in Phase 14.)

## Phase 7 — Remaining feature gaps (built; see status below)
Designed from the first-pass notes.

### Phase 7 status
Built and tested (unit, integration and browser tests):
- Reply and resolution templates (Admin → Templates): plain text with the same
  placeholders as notification emails plus `{{me.name}}`, shown to all technicians or only
  to chosen technician groups. Picking one only fills the reply box or the resolution box,
  adding to any text already there; nothing is sent until the technician sends it.
- Solution versions: every published state is a numbered version. Editing a published
  article as someone who cannot approve creates one set of proposed changes (later edits
  refine it); the published text stays live and searchable until an approver publishes the
  changes or sends them back with a reason, and the author is emailed. The pending view lists
  new articles and proposed changes. The article page shows a line-by-line comparison of the
  proposal, the version list, a comparison of any old version with the published text, and
  restore (which goes through the same approval rules and is recorded as "Restored from
  version n"). A direct edit by an approver withdraws a waiting proposal. Attachments and
  review / expiry dates are not versioned; date changes apply at once.

- Additional request fields (Admin → Helpdesk): single-line and multi-line text, number,
  date, pick list, multi-select list and check box, with a stable key and stable option keys
  (renaming a label never changes stored values; the key and type are fixed once created,
  and fields are made inactive rather than deleted). Each field can be mandatory and shown in
  the portal; request templates can hide a field or make it mandatory. The request service
  checks every value on every path: technicians must fill mandatory fields; requesters only
  see and can only set portal fields (anything else they post is ignored, and they are not
  asked for technician-only fields); email and automation (e.g. preventive maintenance) set
  only what they name and are never blocked. Changes appear in request history with the
  field label, values show on the request (portal fields also to the requester) and as extra
  columns in the request CSV export. Reports group and filter by them since Phase 8.

- Form rules (Admin → Templates): when conditions on the request's standard fields hold (the
  same condition language as business rules), show, hide, make mandatory, make optional or
  fill in standard and additional fields, for all requests, one kind, or one template. Rules
  run in order and a later rule wins for the same field; they override the template's
  settings, a hidden field is never mandatory, and fill-ins only fill empty fields (so they
  never overwrite a choice). They apply in the browser while people type (console create
  and edit forms, portal form) and again in the request service on submit, which drops
  values of fields the rules hide and enforces the mandatory ones; evaluation is bounded to
  five passes. Rules do not apply to email or automation, nor to quick updates from the
  request page side panel. Conditions on additional fields came in Phase 8. Since
  Phase 7 the console edit form also checks the fields the request's template marks
  mandatory (before, only the create form did).

- Email commands (Admin → Request settings, off by default): when the subject carries the
  marker (default `##`), `@@Field=Value@@` pairs in the body set priority, status, category,
  sub category, item, group, technician (by email or name), level, impact, urgency, mode,
  request type, site and additional fields (by key or label; pick lists by option label).
  Only active technicians' emails are read for commands; from anyone else the text is kept
  as written. Commands run through the request service with the sender's own permissions
  (edit scope, assign, close); a new request always starts open. Command text is removed
  from the stored message, an email that only carried commands adds no empty note, at most
  30 commands are read per email, and anything not applied (unknown field, unknown or
  ambiguous value, missing permission, refused change) is listed in an internal note.
  Because email senders can be forged, turn this on only when the mailbox rejects mail that
  fails sender checks (SPF / DKIM / DMARC).

Not built in Phase 7: versioned attachments. (Additional fields on problems, changes,
releases and assets came in Phase 12.) (Conditions and reports on additional fields came in Phase 8.)

## Phase 8 — Rounding out the gaps (built; see status below)
Designed from the first-pass notes (the reference portal could not be opened again).

### Phase 8 status
Built and tested (unit, integration and browser tests):
- Conditions on additional fields: SLAs, business rules, auto-assign exclusions and form rules
  can test `cf.<key>` fields with every operator; a multi-select field matches "is" when it
  holds one of the values and "is not" when it holds none, and text operators look at each
  entry. Conditions are offered in all four editors, checked when saved (the field must exist
  and be active), and evaluate as empty when a field later goes away. Business rules and
  SLAs see the request's stored values on create and on edit.
- Reports on additional fields: requests can be grouped by any additional field except
  multi-line text (a multi-select groups by its combination of values), listed with them as
  columns, and filtered by pick lists, multi-select lists and check boxes. Grouping reads
  each row, so very large results carry the usual partial note.
- Change templates (Admin → Problems, changes & releases): default values (classification,
  CAB, services affected, impact, rollout, backout and checklist), a workflow and tasks tied
  to stages, chosen when starting a change. A pre-approved template is a standard change: it
  must use a workflow without CAB evaluation, and changes created from it get that workflow
  without a change approver choosing it; other templates must use a workflow with CAB
  evaluation. A change type's default workflow must include CAB evaluation (refused when the
  type is saved, ignored at run time if an older type still points elsewhere, and existing
  types were moved to the normal workflow by a migration), so choosing a type such as
  "Standard" never skips CAB: that takes a pre-approved template or a change approver picking
  the workflow. A sample pre-approved template, "Restart a service (standard change)", is
  seeded. Preventive maintenance that raises changes uses the type's default, so those changes
  now go through CAB evaluation too. The rule is checked when the template is saved and again when a change is
  created (a workflow edited later cannot open a gap), and a change can never be switched
  onto a template after it exists. Standard changes are marked on the change page.
- Department requests in the portal (Admin → Portal settings, off by default): requesters
  can read requests raised in their department on a "My department" tab; replying, closing,
  cancelling and approvals stay with the request's own requester and whoever raised it, and
  internal notes and their files stay hidden. The list, the request page and attachment
  downloads share one visibility rule.
- Expiry reminders (Admin → Asset settings): one daily email listing asset warranties and
  software licences that end within the chosen number of days (30 by default, 0 turns them
  off), to chosen technicians or else everyone who administers assets; each end date is
  reminded once, and a changed date is reminded again. Disposed assets are left out.

## Phase 9 — Search, quick create and notifications (built; see status below)
From a fresh read-only walkthrough of the reference portal's header and home page.

### Phase 9 status
Built and tested (unit, integration and browser tests):
- Global search (console header, `/` to focus, and `/search`): requests, problems, changes,
  releases, solutions, assets, CIs, contracts, purchase orders, projects and (for user
  administrators) people, each limited by the same scoping as that module's own list. A
  reference such as `INC-42`, `ch 3` or a bare number finds the record and puts its module
  first; "show all" opens the module list filtered by the words where the list supports it.
- "New" quick-create menu (console header, `N` to open, Escape to close) with only the records
  the person may create: request, problem, change, release, solution, asset, software
  licence, CI, contract, purchase order, project, maintenance schedule, report, requester and
  technician.
- In-app notifications: every email the desk sends to a known, active person also leaves a
  notice in their bell (console and portal), created in the same transaction. The notice
  keeps the email's subject, first paragraph and its first link to this site as a path;
  links to other sites and one-time secrets (password and survey links) are never copied,
  and sign-in emails make no notice. Opening a notice marks it read; "Mark all as read"
  clears the count. Read notices are purged after 90 days, unread ones after a year.
- Phone layout: the role editor and operational-hours editor no longer scroll sideways, and
  the console header wraps with the module tabs on their own row on small screens.
- A UI deep check (`CRAWL=1`) opens every linked page as admin, technician and requester and
  records error pages, console errors and sideways scrolling; the last run found only the
  two layout issues above.

Still pending against the reference (from the same walkthrough) after Phase 9: see the
Phase 10 section for what it built; the remainder is listed there.

## Phase 10 — Daily technician work (built; see status below)
- Request tools in a "More actions" menu: print view (technicians only, opens in a new
  tab), duplicate (a new request through the normal create path, linked both ways; no
  conversation, tasks or files copied), convert between incident and service request
  (refused once completed; reference changes, SLA matched again, history keeps both
  references), forward (description and public conversation only, never internal notes
  or files; recorded as an internal note). The reply composer says that Reply goes to the
  requester and everyone in Emails to notify.
- Checklists: admins keep checklists (one item per line, up to 100). A technician adds one
  to a request; items are ticked and reopened with who and when, each in the history.
  The request keeps its own copy, so later template edits do not change it.
- Task templates: a title, description, task type, group and "due after N hours"; added
  to a request's tasks with one click.
- Reminders: a note and a time (read in the desk's time zone; future, within a year;
  up to 200 waiting per person), optionally about a request. The worker sends each due
  reminder once (email and bell notice, claimed in the same transaction); replies to a
  reminder email never land on the request. My reminders page, home card, request menu.
- Tasks page: tasks on requests, problems, changes, releases and projects in one list
  (mine open / all open / all mine), each source filtered by its own module's access,
  soonest due first, overdue marked.
- Problem templates: starting values (title, description, priority, impact, urgency,
  category, group, services affected) and tasks added on create; the problem records its
  template. Inactive templates are refused.
- Maintenance: a month calendar of when active schedules run (agenda list on phones), and
  "Generate now" that raises one record outside the schedule (claimed, so a double click
  raises one) without moving the next run.
- Request list: column chooser (ID and subject always shown; three extra columns:
  category, site, last activity) and saved views per person (up to 30; replaced by name;
  stored through the list's own parser, so a view only holds filters the list knows).

Still pending against the reference after Phase 10: see the Phase 11 section.

## Phase 11 — Activities, release templates, asset tree, consumables (built)
- Activities (our own design: the reference only names the module): standalone work for
  the team, not tied to a request, problem, change or release, with an owner, a group, a
  due time and a status. Every technician sees them; the owner, the creator and members of
  the activity's group change them; only the creator deletes one. The owner is emailed
  when given one. The Activities page also lists tasks from requests, problems, changes,
  releases and projects (the Phase 10 Tasks page, which now redirects here).
- Release templates: starting values (title, description, priority, risk, site, group,
  services affected, roll-out and back-out plans; they fill only what the form leaves
  empty) and tasks written as "Stage: task". Staged tasks gate leaving their stage like
  tasks added by hand; a prefix that is not a release stage is refused when saving.
- Asset tree beside the asset list: product kinds, then product types, with counts of the
  assets the person can see (counted within their scope).
- Bulk changes on the asset list (up to 50 at a time): assign to a person, return to store,
  move to a site, set the department or the state. Each asset is re-checked against the
  person's edit scope and changed through the normal asset rules (disposed assets cannot be
  assigned, loans must be returned first); the result says which ones failed and why.
  Assigning sends the person one confirmation email for the whole batch.
- Consumables: stock kept by count with a unit, site, vendor, unit cost, reorder level and
  usual order size. Receive, issue (to a person, optionally for a request, which notes it
  in the request's history) and recount (with a reason). Every change is a movement row
  written with the row locked, so stock equals the sum of its movements and never goes
  below zero (also enforced by a database check). A low-stock email goes to asset
  administrators once when stock reaches the reorder level, and again only after stock has
  risen above it. Access follows the assets permission: ALL sees everything; SITE (and
  GROUP) the person's sites, consumables without a site and their own; OWN their own.
- Date-time fields on problems, changes, releases and request tasks are now shown and read
  in the desk's time zone (`APP_TIME_ZONE`) rather than the server's.

Still pending against the reference after Phase 11: see the Phase 12 section.

## Phase 12 — Additional fields elsewhere, asset groups, labels, operations templates (built)
- Additional fields on problems, changes, releases and assets (the same field types and
  rules as request fields, set up per module under Admin). They show on the New and Edit
  forms, on the record's page and in its history. Mandatory fields apply to those forms
  only: section saves, stage moves and automation (maintenance schedules, goods receipt,
  asset import, records raised from other records) leave stored values alone and are
  never held up by them. Business rules, reports, search and CSV export do not see these
  fields yet (request fields are unchanged).
- Asset groups (static: members are added and removed by hand) with a section in the
  asset tree, a group filter on the asset list and "Add to a group" among the bulk
  actions. Adding and removing re-check the person's edit scope for each asset; counts
  only include assets they can see.
- Asset labels: a print page with each asset's name, a Code 128 barcode of its tag and a
  QR code of its link, from the asset page (one), the asset list (the selected ones, up
  to 60) or a group. Technicians only; assets are re-checked against the person's scope.
  The QR code uses the qrcode-generator package (MIT, no dependencies); Code 128 is our
  own small encoder.
- Project templates: default title, description and hours, milestones and tasks with
  dates counted in days from the project's start (undated when it has none). Tasks name
  their milestone; unknown or duplicate milestone names are refused when saving.
- Purchase order templates (header values and up to 8 lines, as many as the order form
  has; from Phase 277, up to 100, as many as an order holds) and contract templates (values and a usual length in months; the end date is
  counted in the desk's time zone). They prefill the New forms, whose own checks apply.
- Project, purchase order and contract templates are managed under Assets & CMDB
  (`admin.assets`); the fields for problems, changes, releases and assets under the
  helpdesk settings (`admin.helpdesk`), next to the request fields.

Still pending against the reference after Phase 12: see the Phase 13 section.

## Phase 13 — Board, scheduler, timesheets, report folders (built)
- Requests board: the list as a column per status, with the list's own scope, filters
  and sort (up to 25 cards a column, with a link to the rest; completed statuses only
  when they have requests). A card moves through the list's bulk status action, so
  closure rules, history and SLA pauses apply as in the list. Saved views keep the
  board. List rows and cards carry a stripe in the priority's colour (with the priority
  in words as well).
- Scheduler: "My week" (requests due, changes starting that the person owns or carries
  out, tasks and activities due, reminders, leave) and "Team availability" (leave, site
  holidays and per-day counts for each technician, up to 100, by group). Days are in the
  desk's time zone; counts only include records the viewer can see; leave reasons are
  shown to the person and to leave administrators (`admin.automation`) only.
- Timesheets: a week of time per record and day, from request worklogs (by start time)
  and time entries on problems, changes, releases and projects (by logged time); running
  timers are left out. Everyone sees their own; seeing another technician's needs "all"
  access to reports, and records the viewer cannot open are added up in one untitled
  row. CSV export with the same rules.
- Report folders for a person's own saved reports (move, delete leaves reports unfiled);
  reports shared by others are listed under "Shared with me". Drill-down from a report to
  its records beyond opening the listed records is still not built.
- Scheduler and timesheet are linked from Home and Activities rather than the top bar.
- Known upstream notice: the database driver warns about overlapping queries inside a
  transaction. It comes from Prisma's PostgreSQL adapter, not our code; it needs a Prisma
  update (pg 9 would make it an error), which is left for a deliberate upgrade.

Still pending against the reference after Phase 13: see the Phase 14 section.

## Phase 14 — Dashboards, more boards, template view, sharing, drill-down (built)
- Editable dashboard: each person picks the Home widgets, their order and width (half or
  full), or goes back to the standard layout. Widgets: my summary counters, open requests
  by technician, by priority and by mode, due in the next 4 hours, overdue, unassigned,
  requests received in the last 7 days, my reminders, my open tasks, problems and changes.
  Each widget loads only its own data and counts only what the person may see.
- Boards for problems (by status; a card moves through the same checks as the details
  section, including the close permission and root-cause rules) and changes (by stage,
  read-only, because stage moves have their own task and approval gates).
- Requests "By template" view: the list grouped by request template, biggest first, with
  a link to each group's full list (a template filter the list now understands).
- Share: a request can be shared with technicians or requesters outside its usual
  audience. They can read it (requesters see only the public conversation, in a "Shared
  with me" tab of the portal; technicians in a "Shared with me" view) but not act on it;
  sharing never widens edit, assign or delete rights. The person is emailed; sharing and
  unsharing are in the history. Request pages now show edit and delete buttons only when
  the person may do them on that record.
- Report drill-down: every summary row and matrix cell opens the records behind it, with
  the report's period, filters and the viewer's scope, as a table that can be exported.

Still pending against the reference after Phase 14: see the Phase 15 section.

## Phase 15 — Approval chains, depreciation, dynamic groups, audits, CI fields, resources (built)
- Purchase approval chains: admins set approval levels with a minimum order total and,
  optionally, named approvers. Submitting copies every active level the total reaches,
  lowest first, onto the order; each step is decided in turn by its approvers (or anyone
  allowed to approve purchases when it names none), never by the requester. A rejection at
  any step rejects the order; resubmitting starts the chain again. Without levels an order
  needs one approval, as before. The order page shows each step and who decided it.
- Depreciation methods per asset: straight line, declining balance (twice the
  straight-line rate on what is left, never below the salvage value) and sum of the years'
  digits, all over the useful life in months; the asset page shows the method with the
  book value.
- Dynamic asset groups: a group can hold every asset meeting its conditions (kind of
  asset, product type, product, state, site, department, vendor) instead of hand-picked
  members. Counts, the asset list filter, labels and audits use the same rule.
- Physical audits: start one for a site and/or group (the assets the person may edit,
  disposed ones left out, up to 5000); scan or type tags to record them as found (assets
  not expected are added and noted), mark missing by hand, close the audit to record the
  rest as missing. Each result is in the asset's history.
- CI fields per CI type: additional fields set up for a CI type also apply to its
  sub-types. The New CI page asks for the type first and shows its fields; values only
  apply for the type they were shown for, so changing a CI's type never wipes or blocks.
- Project resources: per person, the open project tasks they own, the estimate still to
  do (estimate less the percent done), overdue tasks and time logged, on each project's
  Resources tab and across all planned, active and on-hold projects.

Still pending against the reference after Phase 15: see the Phase 16 section.

## Phase 16 — Dark mode and accent colours (built)
- Each person chooses, on My account, a theme (follow the device, light or dark) and an
  accent colour (indigo, blue, teal, violet or rose). The choice is applied on every page,
  console and portal; signed-out pages follow the device.
- Done in the stylesheet, not per page: the colour scales the app uses (slate, the accent,
  red, amber, green, sky) swap their light and dark ends in dark mode, white surfaces
  become dark ones, and mid-tone text turns lighter to stay readable. A browser test checks
  that page text keeps at least WCAG AA contrast in dark mode on the main pages.
- Colours chosen by admins (statuses, priorities) appear only as dots and stripes, so they
  read on either background.

Still pending against the reference after Phase 16: the reference screens not yet read in
detail (template form designer, life-cycle editor, SLA escalations, report builder, asset
and CMDB screens, workflow designer) need a read-only pass to confirm the details match.

## Phase 17 — Life cycles, time in status, archive, request page extras (built)
From the pin-to-pin review (items 1 to 4).
- Request life cycles (Admin, Helpdesk): a named list of allowed status moves, each with
  the fields it needs filled (technician, group, category, sub category, priority,
  resolution, closure code, due date), the technician groups that may make it, and
  whether only the assigned technician may. A request template picks one. From a status
  the cycle covers, people may only make its listed moves and the status pickers on the
  request page and edit page offer only those; statuses the cycle never mentions move
  freely. A status change sent by email command counts as the sender's and is held to the
  cycle. Automation (business rules, SLA and auto-close jobs) and the built-in flows (merge, approval hold, requester close or cancel) are not held back. The
  reference edits cycles on a canvas; ours is a form.
- Time in status: a request tab totals the clock time spent in each status from the
  history, counting each return to a status as another stay.
- Data archive: "Archive closed requests after N days" in request settings (0 = never). A
  nightly job archives them; they leave every view except "Archived requests", become
  read-only, and can be restored by anyone who may edit them. A requester writing back
  brings one back automatically.
- Request page: add or remove other technicians as followers; email the assigned
  technician a message; a "Previous requests" panel lists the requester's last five other
  requests the viewer may see.

## Phase 18 — Delegation, own leave, online technicians, broadcasts, recent items (built)
From the pin-to-pin review, items 5 to 8.
- Approval delegation (My account, for everyone): hand your request approvals and CAB votes
  to another person for a period (up to a year, one at a time). Both of you can decide
  while it runs; the delegate sees them on My approvals marked "on behalf of", gets the
  approval emails, and the history records who acted for whom. Delegations do not chain.
  Purchase approval levels keep their own approver lists and are not delegated.
- Leave: technicians add and remove their own leave on My account; admins still manage
  everyone's. Each entry can have a type from the new "Unavailability types" list (seeded:
  holiday, sick leave, training, personal, business trip). Auto-assign and the scheduler
  already read leave.
- Team page and header count: technicians with a session active in the last 10 minutes
  are online (sessions refresh every 5 minutes), with their groups and open requests, and
  who is on leave now. Also a dashboard widget.
- Broadcast: technicians who may assign requests, and admins, send a message to all
  technicians or one group; it lands in each bell and on the Team page. Audited.
- Recent items: the header lists the last 10 requests, problems, changes, releases,
  assets, CIs and projects the person opened. Only ids are kept and access is checked
  again when the list is shown.

## Phase 19 — The rest of the review list (built)
From the pin-to-pin review, items 9 to 17.
- Maintenance schedules can raise a task (an activity) as well as a request or a change.
  A task needs a technician or a group to own it and is due a day after the run.
- Home dashboard: filter every widget by site and/or group; new widgets "SLA violations
  by technician" (last 30 days, resolution and response) and "Requests completed in the
  last 20 days"; an "Awaiting my update" counter. A request awaits an update from the
  moment its requester writes until a technician replies (notes do not count); the
  "Awaiting update" request view lists them.
- Additional fields now also on projects, contracts, purchase orders and solutions (same
  admin screen). On a published solution they change at once, like the review date,
  rather than waiting for the revision approval.
- Problems: reminders (emailed with a link to the problem) and a printable page. The print
  page lists only the linked requests the viewer may see.
- Currency: chosen under Contract, purchase and project settings (INR by default) and used
  for asset costs and book values, order totals and lines, contract values, approval
  levels, approval emails and portal service costs. Report measures keep plain numbers.
- Announcement types (outage, planned maintenance, news by default) shown as a label in
  the portal; solution templates (name, title, outline, topic) offered on New solution.
- Admin > Data > Mailbox: received, sent, waiting and failed emails with search and paging;
  each opens as plain text (HTML is never rendered there); failed ones can be sent again.
- Admin > Users > Import from CSV: check the file first, then every row is written or none.
  People are matched by email and only filled-in cells change; technicians need roles;
  roles, groups, sites and departments are matched by name; passwords are never imported
  and new people can be emailed the usual invitation.
- Text size (small, normal, large) on My account, next to theme and accent.

Still pending against the reference: the screens the pin-to-pin review left out, and
canvas-style editors (life cycles, workflows).

## Phase 20 — Mail filter, SLA weekends, special hours, import wizard, user fields (built)
From the second review (items 1 to 5).
- Mail filter (Admin > Data): rules on the sender address, sender domain (sub-domains too)
  or words in the subject. Matching mail never becomes a new request; it stays in the
  mailbox as ignored with the rule named. Replies to existing requests are not filtered.
- SLAs: "resolve irrespective of operational hours" now counts every hour of the day and,
  like the reference, still skips weekends and holidays unless "including weekends" /
  "including holidays" are ticked. Existing round-the-clock SLAs were migrated with both
  ticked, so their due dates do not change.
- Special operational hours: per calendar, different hours or a closed day on a date; they
  replace that weekday's hours in SLA clocks.
- Import data (Admin > Data): sites, departments (by name and site), technician groups,
  categories (category, sub category and item trees), vendors, and past requests (with
  their own dates and status, requester and technician by email, no emails or SLA). Check
  first, then all rows or none; a sample file per kind. Import history lists every import
  (these, users and assets) with file, counts and who ran it.
- Additional fields on users (requesters and technicians): set on the admin user form and
  shown on the request page with the requester.

## Phase 21 — Organization roles, project types, closure rules, announcement templates (built)
From the second review, items 6 to 9.
- Organization roles (Admin > Organization): roles at organisation, region, site,
  department or technician-group level (seeded: CEO, CIO, Regional Manager, Site Manager,
  Department Head, Group Head), each held by one person per scope. Request templates can
  name a role as an approver; the holder is found for the request's own site (and its
  region), department and group, and a stage with nobody is skipped as before. Business
  rules can email "role:Role name".
- Project types (seeded: infrastructure, rollout, upgrade) chosen on the project form and
  shown on the project. Project statuses and roles stay fixed (they drive permissions).
- Closure rules (ITSM settings): optionally require a closure code to close a problem or
  to complete a change or a release.
- Announcement templates (title, message, type); a new announcement can start from one.

## Phase 22 — Organisation look, navigation tabs, notification options (built)
From the second review, items 10 to 12.
- Admin > Organization > Appearance and navigation: the organisation's theme, accent and
  text size, and whether people may choose their own. People's own choices now default to
  "organisation default" (existing accounts on the old defaults were moved to it, so
  nothing changed on screen).
- Navigation tabs: the organisation sets the order of the console's top tabs and which go
  under a More menu; technicians may set their own on My account and go back to the
  organisation's. Home always stays in view; tabs a person cannot open never show.
  At the owner's request:
  - Requests also always stays in view. Its "under More" box is gone, and a saved
    arrangement that folds it is ignored.
  - A tab added after an arrangement was saved goes after the tab it follows by default, not
    to the end.
  - Requesters is one of the tabs, after Activities. It is the list from Setup > Users >
    Requesters at `/requesters`, in the console's own frame, for people who may manage users
    (the same right as Setup's list). A person's page opened from it leads back there.
- Notifications: "Do not disturb" stops new bell notices (emails still arrive) and
  "Delete all read" clears read notices.

## Phase 23 — Request metrics and a larger report library (built)
From the third review (items 1 to 3).
- Every request now keeps counters as it changes: times reopened, times put on hold and
  hours on hold, technician and group reassignments (the first assignment does not count),
  number of updates, and first-call resolution (completed without a reassignment or a
  reopening; reopening clears it). Existing requests start from zero.
- Report data: these as measures, groups and filters on requests, plus first-response
  violation, department, level and archived; new datasets for time spent on requests,
  projects (estimated against logged hours, overdue) and asset loans; pending/completed
  filters on problems and releases.
- The report library grew from 22 to about 110 ready-made reports in 19 folders like the
  reference's (requests, incidents, service requests, pending, completed, SLA violated,
  request metrics, time spent, archived, survey, problems, changes, releases, assets,
  asset loans, contracts, purchase, projects, solutions). Old report links still work.

## Phase 24 — Costs, purchase order totals, invoices and payments (built)
From the third review, items 4 to 6.
- Technicians have a cost per hour (admin user form). Each time entry on a request,
  problem, change, release or project gets a cost (time x that rate when logged; later rate
  changes do not rewrite it) plus optional other charges. The time tabs show each entry's
  cost and the total; reports sum it (cost of time by technician or category, project cost).
- Purchase orders: part number and tax rate per line, discount %, shipping cost, sales tax
  %, additional tax % and cost adjustment, worked out like the reference (line tax, then
  discount, then taxes on the net, then shipping and adjustment). The total cost drives the
  list, the approval levels and the reports. Shipping and billing addresses, terms, place
  and signing authority are kept on the order.
- Once an order is placed, invoices (vendor number, dates, amount) and payments (date,
  amount, invoice, method) are recorded against it, with the amount still owed.

## Phase 25 — Acknowledgements, allocation and replenishment views (built)
From the third review, items 7 to 9.
- Assets > Acknowledgements: every hand-over waiting for, accepted or refused by its
  assignee, with their comment.
- Assets > Allocation: who holds which assets, one row per person, filterable by department.
- Assets > Replenishment: consumables at or below their reorder level with a suggested order
  (the reorder quantity, else enough to reach twice the level). Ticked ones become draft
  purchase orders, one per vendor, priced from the consumable's unit cost.

## Phase 26 — Project details and associations, contract terms and relationships (built)
From the fourth review.
- Projects keep a code, priority, requester, department, site and estimated cost; the
  actual cost is the cost of the time logged on them. Actual start is set the first time a
  project becomes active and actual end when it is completed (reopening clears it).
- The project list shows milestones and tasks done out of the total, and how many days a
  late project is behind.
- Associations tab: link requests and changes to a project by number; the request or change
  shows the project it belongs to. Only records the viewer may see are listed or linked.
- Contracts can have no end date (an indefinite term: always active, never reminded, no
  renewal), a parent contract with its children listed, the sites they cover, and support
  details. A missing end date without the indefinite box is still refused.

## Phase 27 — More list actions, solution sharing, service category filter (built)
From the fifth review.
- Request list actions on the selected requests: edit a field (priority, category, site,
  request type, level, mode, impact, urgency; a new category clears sub category and item),
  close (with an optional closure code and comments, closure rules still apply), merge into
  the oldest selected, and link to the oldest selected. Each request goes through the normal
  update path, so rules, life cycles and permissions apply and refusals are listed.
- Solutions can be shared with chosen technician groups (none ticked: every technician).
  Others do not find or open them in lists, search, suggestions or on requests; the author
  and approvers always can. The portal is unchanged (public articles only).
- The request list filters by service category (of the request's template).

## Phase 28 — Self-service portal settings (built)
From the sixth review. All new settings are on Admin >
Portal settings and are off (or unchanged) by default.
- Raising requests on behalf of others: the people to choose from are the requester's
  department, site or everyone; the server checks the chosen person against the same scope.
- Cancelling: requesters either cancel directly, or only ask the technician to cancel (a
  requester message on the request; the status does not change).
- Requesters can edit the subject and description of their own open requests: off,
  incidents only, service requests only, or both. Edits go through the normal update path.
- The default template can be hidden from the portal catalog.
- Requesters can set reminders on their own requests; they are listed on the request and
  under My reminders, and the reminder email links to the portal, not the console.
- Requesters can add people to keep informed when they reply, chosen from their
  department, site or everyone; those people are added to the request's notify list.
- Service costs can be shown to approvers on their approvals page (requesters already had
  this in the catalog).
- Portal search can be limited to any of announcements, solutions, templates and the
  requester's own requests.
- People can edit their own phone, mobile and job title on My account.

## Phase 29 — Custom actions, triggers, timers, webhooks, notification rules per module (built)
From the seventh review, the first with write access to the reference.
- Custom actions (Admin > Custom actions): named, reusable steps on requests, in seven kinds.
  Notification (recipients as in business rules, subject and message with placeholders);
  field update (one or more fields, optionally only when empty); task (from a task template,
  with a title, group, owner and due-hours override); checklist; approval (approvers, and
  either everyone or anyone to approve: an "anyone" stage completes on the first approval);
  webhook (URL, GET/POST/PUT/DELETE, headers and parameters with placeholders; query string
  for GET and DELETE, JSON body otherwise); timer (wait for days/hours/minutes, optionally
  counting only operational hours and standing still in stop-timer statuses; abort early on
  conditions; run actions when it ends or aborts; cleared on closure).
- Triggers (Admin > Triggers): when a request is created, edited or moved to the trash, at
  any time or only within/outside operational hours, with optional conditions, run chosen
  custom actions in order. Triggers fire after the change is committed, so they apply to
  edits made through the form, portal, email and bulk actions; edits made by automation
  itself do not fire them again, and actions started by actions stop after three levels.
  What ran (and what failed) is written to the request's history as "Automation ran".
- The worker ticks timers and makes webhook calls every minute. Webhook calls are logged
  (status, error, duration) on the action's page, limited to 3000 a day, time out after ten
  seconds, never follow redirects and may not call this server's own address; "Send a test"
  makes one call with sample values. A running timer is one per action and request.
- Custom menu (Admin > Custom menu): entries in a request's More actions menu that run a
  custom action by hand (technicians who may edit the request).
- Notification rules are now per module: the Admin > Notification rules page has a tab for
  requests, problems, changes, releases, purchase orders, contracts and assets. The emails
  those modules already sent (problem assigned, change status and roles, release status,
  purchase approval asked and decided, contract ending, asset assigned, warranties and
  licences ending) are now events with an on/off switch and an editable template. New
  request events: cancelled (to the requester), edited by the requester and reopened by the
  requester (to the technician), added as a follower, request shared.
- Not built: schedules and custom functions (scripting), SMS, details page layouts.

## Phase 30 — The reference's look (built)
A visual rebuild of the console and portal on the reference's layout. Behaviour, routes,
labels and accessible names are unchanged, so the browser tests still find everything.
(Phase 36 later replaced it, and the Studio redesign replaced that: docs/REDESIGN.md.)
- Design tokens in globals.css: the reference's palette as `sd-*` colours (rail `#262f36`,
  canvas `#f7f9fa`, borders `#e6e6e6`, control borders `#ccd3de`, muted text `#515562`),
  its blue (`#4588f0`) as the default accent, a 15px root so Tailwind's `text-sm` is the
  reference's 13px, Roboto (the reference's fallback face) via next/font, and dark-mode
  values for every token. Icons come from lucide-react.
- Shell: a dark module rail on the left (icons with 11px labels, the current module darker,
  "More" opening the modules moved out of the main list, Admin at the bottom; a horizontal
  strip on phones) and a white 48px top bar (instance name, search, "New", recent,
  online technicians, notifications, an avatar opening the account menu with sign-out).
  Pages fill the canvas instead of a centred column.
- The shared kit: 30px controls with 4px corners, white secondary buttons with the
  reference's border, grey 39px table heads with 12px/600 text and 13px rows, status and
  priority as a coloured dot before the name, cards with 8px corners, and forms whose labels
  sit beside their controls when wrapped in `sd-form` (used by the request form).
- Request list: the view name is the title with a drop-down of the standard and saved views;
  export and "New request" on the right. Request page: a white action bar. Setup: a search
  box and the groups in a four-column grid with icons on the home, the full tree in a left
  panel on every setup page. Portal: a white bar with the same links and the avatar menu.
- `e2e/visual.spec.ts` takes desktop screenshots of the main screens when `VISUAL=<folder>`
  is set (with `E2E_DEV=1` against the dev server), for comparing against the reference.

## Phase 31 — Sample data, production on this machine, and the reference's screens (in progress)
- Sample data (`npm run db:seed:sample`): twelve people, twenty-four requests in every state
  with replies, notes, worklogs and tasks, problems, changes, releases, projects with
  milestones, assets, licences, CIs with relationships, purchase orders, contracts and
  announcements, all created through the normal services and spread over two weeks. Setup
  shows "Remove sample data" while it is loaded; the ids are kept in the `sampleData`
  setting so removal is exact.
- Production: the Docker stack runs on this machine as `servicedesk.localhost`, over HTTPS
  with Caddy's local certificate and over plain HTTP for use without the certificate step
  (`deploy/Caddyfile` serves both; remove the `http://` block on a public server). The
  default theme is light.
- The reference's screens, beyond the shell of Phase 30:
  - Request list: a toolbar of actions on the selected rows (New request, Edit, Pick up,
    Assign (technician and/or group), Status, Close with closure code, Merge, Link, Delete;
    Restore in the trash), the page range with previous/next and rows per page (25, 50,
    100) on the right, icon toggles for list / board / by template, and edit and reply icons
    on every row.
  - Request page: a white action bar (back, Edit, Close and Cancel with their own small
    forms, Pick up, Assign, Print, Follow, Move to trash; More actions on the right), the
    reference's title line (grey reference before the subject, status beside it, a
    one-line summary under it) and a Properties panel of label/value rows with inline
    status, priority, technician and group, plus request id, site, category, template,
    tasks and checklists done/total, reminders, approval status, attachments and the due
    date as "Delayed by …" once missed; the linked-requests block sits under
    "Associations".
  - Home: a row of sections (Dashboard, Scheduler, Tasks, Reminders, Team) under the top
    bar, the title "Helpdesk Dashboard" with Customise and New, widgets as cards with a
    header strip, and open requests by mode as a donut.
  - New request: the fields in two columns under "Request details", "Requester details"
    and "Subject and description".
  - Screen archetypes (`src/components/screens.tsx`), so the whole console reads the same
    way: every module list sits on `ListScreen` (the view name as the title with the other
    views in a drop-down, layout toggles and New on the right, a toolbar with Filter, the
    actions on selected rows and the page range), every module record on `RecordScreen`
    (action bar with a back control, module icon, reference and title, badges, a meta line,
    tabs, a properties column where the module has one), and the request forms on
    `FormScreen` (header bar, sticky footer with the buttons). Every other page's
    `PageHeader` is the same white header bar with the back control folded into it, so
    setup and secondary pages match without their own rework. Filters live behind the
    Filter button and open by themselves when one is applied.
- The record fields from the eighth review were built in Phase 32.

## Phase 32 — The records' fields from the eighth review
Every field the reference's "new record" forms have and ours lacked, end to
end: schema (Phase 31), services, forms, record pages and tests.
- Assets involved on problems, changes and releases, and CIs involved on releases: a
  multi-select on the form (`InvolvedFields`), an Assets tab on the record with link and
  unlink by tag, the set kept by `syncAssets` / `syncCis` with a history line naming the
  tags, and only assets or CIs the person can see are ever linked.
- Releases: type (a new "Release types" lookup under Setup), impact, urgency, category /
  sub category / item and reason for change, shown in the overview's properties.
- Changes: a change approver role beside the other roles (notified like them).
- Projects: the manager's own % completed and a projected end, with actual hours and cost
  summed from the project's time entries on the record.
- Purchase orders: an owner, a currency per order (three-letter code; amounts on the order
  and in approval mail are shown in it), and a cost centre and GL code per line.
- Contracts: addresses outside the desk to remind, "raise a request N days before the end"
  (a service request for the owner, once per end date, by the `contracts.requests` job),
  auto-renewal by a prolongation period (`contracts.renewals` renews ended contracts as the
  system, copying the settings), and software licences bought under a contract (chosen on
  the licence, listed on the contract).
- People: first and last name, description, VIP (shown on the request's requester card),
  "can see direct reports' requests" for requesters (read-only, in the console scope and
  the portal) and an SMS mail address for technicians; the CSV import takes "first name"
  and "last name" columns.
- Release types start with Major, Minor, Standard and Emergency (seeded; `seedReleases`).
- Solutions: internal comments for technicians (housekeeping, never versioned nor shown in
  the portal) and user groups that limit who may read a public article in the portal
  (search and the article page honour them).
- Consumables: batch / lot tracking (a receipt names its lot and expiry; an issue takes
  from a named lot or the earliest-expiring lots first; a recount leaves lots alone), a
  barcode and a location, with the lots listed on the consumable.
- Tests: `src/lib/phase32.int.test.ts` (ten scenarios through the services) and
  `e2e/phase32.spec.ts`.

## Phase 33 — The side-by-side review's missing pieces
The missing rows of the side-by-side review that a service desk notices first, built end to end with tests
(`src/lib/phase33.int.test.ts`, `e2e/phase33.spec.ts`).
- Request list: the views "Approved by me", "Rejected by me", "Updated by me" (any history
  line of mine other than the creation), "My pending requests or tasks" (my open requests,
  or open tasks of mine) and "From maintenance" (requests a schedule raised; the schedule
  writes a `maintenance.raised` history line, so only requests raised from Phase 33 on are
  listed); card and split layouts (a card grid, or a
  compact list with the chosen request previewed beside it: properties and the last five
  conversation entries) next to list, board and by-template; row quick actions to add a
  note and to open the quick view. The export honours the same views.
- Make announcement from a request (More actions, for portal admins): opens a new
  announcement with the request's subject and description filled in.
- Associations on a request: releases and invoked contracts, linked by number from the
  Associations card (only records the person can see), with history lines on the request
  and on the release or contract; the release's Requests tab and the contract page list
  the requests back. Each list shows only records the viewer may see: links to a release or
  contract in the trash, or outside the viewer's scope, stay hidden (deleting one for good
  drops its links), and the Releases or Contracts part is left out for people without that
  module.
- Portal navigation and footer (Setup > Self-service portal): which tabs show (Home always
  does), extra navigation links, footer text and footer links, the links written one per
  line as "Label | URL" (web addresses or pages here only, ten at most).
- Notification rules for projects (member added, status change, task assigned), solutions
  (sent for review, decided), the CMDB (CI changed, to its owner) and tasks (assigned, on
  requests, problems, changes, releases and projects), editable per event like the others.
- Setup lookups: downtime types (picked in the change form's schedule, shown on the change),
  manufacturers (picked on products and software titles; the names typed before became
  rows in the migration) and software categories (office suite, database, ...). The software
  title's old "category" (licensed / freeware / prohibited) is now its type, as the
  reference calls it. Seeded by `seedChanges` and `seedAssets`.
- Additional fields for tasks (one set shared by tasks on requests, problems, changes and
  releases; project tasks are not covered yet) and for software licences, through the RecordField rules:
  mandatory ones hold only the form that showed them.
- Not in this phase, still missing then: closure rules for purchase orders and
  tasks, problem and asset life cycles, form rules for problems / changes / releases,
  services and service types, licence types as a list, vendor additional fields, report
  settings, translations and details page layouts.

## Phase 34 — The rules from the deep review (backend)
The rule-type gaps of the deep review, built end to end with tests
(`src/lib/phase34.int.test.ts`, `e2e/phase34.spec.ts`).
- Tasks: one set of fields for every kind of task (request tasks, tasks on problems,
  changes and releases, project tasks and standalone tasks): priority, task type, group,
  scheduled and actual start / end, estimated effort, % completed, additional cost and
  "notify before scheduled start" (a worker job, `tasks.start-reminders`, tells the owner once
  per start). Tasks can be edited in place ("Edit details"). Task templates carry the same
  fields and name the modules they are offered in (`src/lib/tasks/fields.ts`).
- Closure rules (Setup > Closure rules, one tab per module, `src/lib/closure-rules.ts`):
  requests (mandatory standard and additional fields, worklog, attachments, checklists done,
  "confirm the requester accepted the fix", mandatory closure comments, and moving the
  request to Resolved / Closed on its own when every task or checklist is finished);
  problems (mandatory fields, tasks closed, at least one change / changes closed, at least
  one request, closure comments); changes and releases per stage (fields that must be filled
  before the record leaves the stage or completes); purchase orders (required by, cost centre
  and GL code before closing; orders gain a Closed status and a required-by date); tasks
  (mandatory fields before completing). People are held back; automation never is.
- Life cycles for problems and assets beside the request ones (Setup > Life cycles): allowed
  moves with button text, required fields and groups for problems (attached to problem
  templates and shown as transition buttons on the problem, with "Revoke life cycle"), and
  allowed state moves per product type for assets (the asset form offers only those; bulk
  "modify state" is checked too; built-in flows such as assigning and loans are not).
- Form rules for problems, changes and releases (Setup > Form rules, one tab per module):
  rules per template, on the new and / or edit form, with conditions on the fields those
  forms have; applied in the browser and again by the save actions
  (`src/lib/form-rule-modules.ts`).
- Request settings: ask for a reason when the status changes (to an on-hold status or to
  any, optionally mandatory); no worklogs on closed requests, problems, changes, releases and
  projects. ITSM settings: lock closed changes (no more tasks, notes or time).
- Approval settings: approve automatically when the approver is the requester or the
  technician, or approved an earlier stage; tell the other approvers when one acts; daily
  reminders at a set hour for up to N days (`approvals.reminders`).
- Notifications: events can ship switched off (`defaultEnabled: false`); new request events
  (assigned / updated / public note to the requester, copied addresses on create / resolve /
  close, followers on updates and conversations, removed as a follower, group on updates,
  another approver acted, approval reminder); a junk notification filter silences requests
  matching conditions.
- Request list view "Raised by my direct reportees".

## Phase 35 — Lists, links and record actions from the deep review
The list, link and action gaps of the deep review, with tests
(`src/lib/phase35.test.ts`, `src/lib/phase35.int.test.ts`, `e2e/phase35.spec.ts`).
- Setup lists: software licence types (track by computer, user or client access licence;
  installations single, volume, unlimited or OEM; perpetual; free; optionally one
  manufacturer; ten defaults). A licence's type decides how it counts (unlimited is a site
  licence without a seat count, single is one seat). Service types (five defaults) and
  services (type, part number, GL code, cost), ordered on purchase order lines next to
  products. New rows in any Setup list start active.
- Purchase order defaults in the contract, purchase and project settings: sales tax, cost
  centre, signing authority, shipping and billing address, terms and remarks fill every new
  order (a purchase order template's values win). A request template can be chosen for the
  request raised before a contract ends.
- Copy actions: copy a problem (with its assets and CIs), a change (from the first stage of
  its workflow; only change approvers keep any workflow, others get the template's or the
  change type's, so a copy never skips CAB), a project (optionally with its milestones and tasks) or save a project as a
  project template, copy an asset under one or more new names, and duplicate a purchase
  order as a new draft (`src/lib/copy-records.ts`).
- Links (`src/lib/record-links.ts`): changes linked to changes; a release under a parent
  release, with its sub releases (no loops); problems that started or were caused by a release.
- Asset actions: mark as loanable (a setting can lend only loanable assets), email the
  assigned user, raise a request from the asset (the user is the requester and the asset is
  linked), and the asset's age.
- Problem actions: email the technicians or requesters of the linked requests (one email
  per requester, without the console link), or any addresses. New events: the group on a new problem, the technician when a request is
  attached or detached, and the requests' technicians and requesters when the problem closes
  (those two ship switched off). Changes: people removed from a role, and the owner when a
  request or problem is linked.
- Request maintenance carries site, category, sub category, item, impact, urgency, level,
  mode, request type and emails to notify (the category chain is checked on save, with what
  the template fills in), and fills `$date`, `$day`, `$month`, `$year`,
  `$time` and `$schedule` in the subject and description, in the schedule's time zone.
- Request settings: replies reopen only requests in the completed statuses ticked; the data
  archive takes statuses, counts days from closing or raising, and skips chosen templates.
- Solutions: approvers may be stopped from approving their own articles, which covers anyone
  who changed the text since it was last published (articles and proposed revisions keep the
  list); suggestions on the new request forms can be switched off. Announcements: banner across the console and the
  portal, priority, and a view count on each announcement's page. Unavailability types say
  whether they count as leave.

## Phase 36 — The reference's screens, piece by piece (UI)
Our screens were put beside the reference's (light theme, list layout), the reference's
structure was measured from its computed styles, and every console module was moved onto a
rebuilt kit. e2e/visual.spec.ts (with e2e/visual-data.ts) takes the screenshots for the
comparison.
- Header: icon-only search, New, recent, team, bell and a Setup gear (the rail's Admin entry
  moved there), as in the reference.
- Lists: the view name opens the views; filters and search are icons; a toolbar of small
  neutral buttons with a split New button whose caret lists the templates; problems, changes
  and releases use two-line rows (icon, reference, title, then a "Label : value" meta line)
  with a task progress ring, and gain bulk Delete, Pick up and Assign (checked per record);
  requests show the incident or service request icon, a VIP shield and presence dots.
- Records: one white card with the action group (Edit, Close, Cancel, Pick up, Assign, Print),
  an Actions menu with grouped entries, previous / next arrows, the 40px module icon, a meta
  line with chips, tabs, and a read-only Properties panel with Associations and counts.
  Requests show the conversation as a timeline with Emails / Notes filters; the composer opens
  from "Reply all" or "Add note". Problems have the status band with their life-cycle moves;
  changes and releases have the stage navigator on the left with the record's sections below
  it; assets show a breadcrumb and their age.
- Assets and CMDB: a tree panel on the left with search; Setup: the tree, breadcrumb and a
  row of tabs for each group's lists, statuses grouped by type, and the home grid of groups.
- Home: Dashboard, Scheduler, Tech Availability Chart, Tasks, Reminders and Announcements
  tabs; the dashboard's widgets follow the reference (requests by technician, by mode, last
  seven days, SLA violations by technician), with the counters below them.
- Forms: a back arrow and the template picker at the top right, side-labelled fields in two
  columns at the reference's sizes, and a sticky footer.

## Phase 37 — The requester portal on the console's frame (UI)
The reference gives requesters the console's own frame with fewer modules, so the portal
left its centred top menu and moved onto the Phase 36 kit. The rules a requester lives by
did not change.
- Frame: the dark module rail with Home and the tabs the administrator left on in Setup >
  Portal settings (Requests, Catalog, Solutions, Assets, Approvals, Announcements, Reminders
  and the extra links; since the Studio redesign all in one tab row with no More menu, which
  scrolls sideways when the window is narrow), and the white top bar with the help centre's name, a
  search that looks in the portal, the bell and the account menu (technicians find
  "Technician console" there). Approvals carries a badge with what waits on the person and
  shows whenever something waits, even with its tab off. A tab switched off only leaves the
  rail; its page still opens by its address. My approvals and My account open in the portal
  frame for requesters and in the console for technicians.
- Home: a hero with "Hello, <first name>", the welcome text, a search that names what it
  looks in, and up to three tiles (report an issue, service request, knowledge base). Under
  it, My summary (Pending, On hold, Completed, Awaiting update, To confirm; Approvals waiting
  for approvers), Announcements and My assets, each shown with its tab. Every summary number
  opens the requests list with the same filter, so the number is the list's total.
- Catalog: a tree of service categories (each with an icon chosen in Setup) beside the list
  of services the requester may use, with search.
- New request: the side-labelled form with the template picker and a sticky footer. "Report
  an issue" on one of the requester's assets fills the subject and links the asset to the new
  incident; anyone else's asset on the address is ignored, here and on submit.
- Requests: the list screen with the requester's views, search, summary filters and the
  split "Raise a request" button. The request page is a record card: back arrow, an action
  group holding only what the requester may do (Edit, Cancel or Ask to cancel, Reopen),
  reminders under Actions, a green band to confirm a fix, a read-only Properties panel, the
  public conversation as a timeline with the composer above it, and an Approvals tab when
  the request has approval stages.
- Solutions, announcements, my assets, notifications, reminders and search are list screens;
  articles and announcements are record cards. Pending asset receipts sit in a band above
  the assets table.
- Rules: Approvals in the portal count CAB votes as well as request approvals (a requester
  on a CAB reaches the decision without the tab); "To confirm" (resolved, waiting for the
  requester) stands in for the reference's "Pending Clarification"; and the summary shows
  Approvals in place of Tasks, which requesters never open.
- Fixed on review: an approval on a request that was canceled, closed or resolved meanwhile
  (or put in the trash) no longer waits, counts or reminds, and deciding it from a page left
  open is refused (approving used to move a canceled request back to Open). The console's
  Approvals tab, the Pending approval view and the portal's labels say the same; a finished
  request cannot be sent for approval ("Reopen the request"), and reopening one makes its
  approval wait again. The console's My approvals tile counts CAB votes too, as /approvals
  lists them. Article files
  follow the article: requesters download them only when its page would show it to them
  (knowledge base open to the portal, their user groups). Portal searches and addresses read
  record numbers through one helper, so a 10-digit number matches nothing instead of failing
  the page. The rail's More menu is no longer clipped by the rail, in the console too.

## Phase 38 — CI states, project statuses and project roles as Setup lists
Three lists that were fixed in code became Setup lists, as in the reference (read
2026-10-20). Change roles and release roles, with their per-stage View / Edit / Approve
grid, are the next phase: they need a server-side stage check we do not have yet.
- CI states (Setup > CMDB > CI states): name, description, type Active or End of life,
  colour, order, active. Built-ins: Operational (new CIs start here), Non-operational,
  Maintenance, Planned (ours, for the old Planned value) and Decommissioned (end of life).
  End-of-life CIs keep their history and existing links, but the "CIs involved" picker,
  linking by name and new relationships refuse them. The CMDB list has a State filter (any
  state, in service, end of life) and a State column.
- Project statuses (Setup > Project management > Project statuses): name, description,
  type Pending or Completed, colour, order, active. Built-ins: Open, In progress, On hold,
  Closed and Canceled. Open and closed views, "days late", reports and the closed-project
  time rule go by the type. Actual start is set the first time a project leaves Open
  (Canceled does not start it); actual end on a completed status other than Canceled.
  Saved project reports filtered by the old codes were moved to the new statuses.
- Project roles (Setup > Project management > Project roles): a grid of Projects,
  Milestones and Tasks against Full control, View, Add, Edit and Delete, and what members
  with the role see: all projects, their projects, the milestones they own, or the tasks
  they own. Built-ins: Project admin (all projects), Project manager, Team leader (their
  milestones), Team member (tasks) and Stakeholder (ours, read only). Old members became
  Project manager, Team member or Stakeholder.
- Rules: the Setup permission role still gates the module (without projects edit, a role
  cannot edit); the project manager and the creator keep full control; members get their
  role's grid; full control of projects lets a member manage the people. Milestones have an
  owner, who must be a member. Notes and time on a project go with editing it or its tasks.
- Built-in states, statuses and roles can be renamed or switched off but not deleted, and a
  value in use cannot be deleted. At least one active in-service CI state and one active
  pending project status always remain.
- Not done: the role grid's "advanced" project-settings permissions (we have no project
  settings screen for members), and filtering My tasks, search and reports by a role's
  milestone or task visibility (they follow project visibility).

## Phase 39 — Change and release roles, stage by stage
The reference's change roles and release roles (read 2026-10-20) became Setup lists with a
grid of View, Edit and Approve per stage.
- Setup > Problems, changes & releases > Change roles / Release roles: name, description,
  who may play the role (all users or technicians only), the stage grid, "allow editing
  earlier stages until approved", order and active. Built-ins are the record's own fields
  (change: requester, owner, manager, implementer, reviewer, line manager, UAT owner,
  change approver and the CAB; release: requester, manager, engineer, development lead,
  QA manager, UAT owner, reviewer) with grids like the reference's; they can be renamed and
  changed, not deleted. Custom roles get a field on the change or release form (a
  technician list, or a person picker for roles anyone may play) and a line in the Roles
  section.
- Who may edit a stage: people with edit rights over every change (or release) in Setup are
  not limited. Someone holding a role on the record may edit the stages their roles allow:
  the current one, later ones, and earlier ones while a role allows "edit earlier stages"
  and the change is not approved by the CAB. Everyone else keeps the rights their Setup role
  gives. Requester and CAB member only add rights, so a technician who raises a change or
  sits on the board still works on it as before. The server checks this on every edit:
  the form, planning and closure, stage notes, statuses, moves, cancel, links, notes, tasks
  and time. Stage notes and tasks of a stage a role cannot view are hidden from its holder.
- Approve: a stage waits for a sign-off when the record has someone in a role that may
  approve it. They sign off from the record's status band or from My approvals (people who
  are not technicians use My approvals); the person moving the record on gives the sign-off
  when their role may. Sending the record back clears the sign-offs of the stages it goes
  back over. The CAB stage keeps CAB voting. Waiting sign-offs count in the approvals badges.
- Custom role holders count as the record's own people (the change approver now does too),
  get status emails when a status names their role, and change role emails tell them when
  they gain or lose a custom role.
- Not done: reports or form rules on custom roles. "Filter users by criteria" came in
  Phase 133, the release role's two approval switches in Phase 135.

## Phase 40 — Unread requests, and numbers that cannot fail a page
- Unread requests: in the request list, a request assigned to the viewer is in bold (with an
  "Unread" label for screen readers) when something happened on it since they last opened
  it. Opening the request marks it read without counting as an update; the technician's own
  replies, notes and changes leave it read. Requests assigned before this phase count as
  read. (Request.technicianSeenAt against lastActivityAt.)
- Record numbers: every console address (/requests/n, /problems/n, /changes/n, /releases/n,
  /solutions/n and the print pages), every list search, every "link by number" field and
  incoming email subjects read numbers through one helper (src/lib/record-number.ts), so a
  number longer than the database holds matches nothing (404, "no match" or a new request)
  instead of failing. List pages cap ?page= at 100,000 for the same reason: a page number of
  1e20 made the database offset overflow.

## Phase 41 — Reminders and announcements on problems, changes and releases
- Reminders: changes and releases get a Reminders tab with the same form as requests and
  problems (problems keep theirs in the Actions menu). A reminder belongs to the person who
  set it; the reminders page and the email it sends link back to the change or release.
- Announcements: problems, changes and releases get an Announcements tab listing what was
  announced about the record (access level, when it shows, who made it), and a form that
  starts from the record's title and description: message, show from / until, type,
  priority, public (portal) or technicians only, banner, and "Email to" addresses that get
  it by email straight away. Adding or deleting one is noted in the record's history; for
  changes and releases it needs the right to edit the current stage. On the announcement's
  own page technicians see which record it was made from. Deleting the record leaves its
  announcements in place, unlinked.

## Phase 42 — Reminders the reference's way, and the request's own tabs
- Reminders: the form is Summary, Date and "Email me before" (Never, 15, 30 or 45 minutes,
  1, 2, 6 or 12 hours, 1 or 2 days, 1 week, plus our "At the time"); Never is the default.
  At its time a reminder shows in the person's bell; with an email choice, the worker also
  emails it that long ahead (an email at the time stands in for the bell notice), straight
  away when that moment has already passed. People on "do not disturb" get no bell notice.
  Reminders set before this phase keep emailing at their time.
- A reminder stays open, and listed, until the person marks it completed or deletes it.
  Lists (Home > Reminders, the portal's reminders, each record's Reminders tab) have the
  reference's toolbar: New reminder, Delete, and "Modify reminder state to" Completed / Open
  on the ticked rows; columns Summary, Date, (Module and Link on the Home list; "General"
  when not about a record), Email me before, State. Views: All, Completed and Incomplete
  reminders. The pencil opens an edit page; a new date or email choice makes it ring again,
  and an unchanged past date may stay. Completed reminders are neither emailed nor shown in
  the bell; past-due open ones do not count towards the 200 waiting.
- Requests get Reminders and Announcements tabs, and problems a Reminders tab (the Actions
  menus keep their reminder entry). A request's announcement starts from its subject and
  description, needs edit rights on the request, and is noted in its history; the Actions
  menu's "Make an announcement" now opens that tab for anyone who may edit the request
  (before, only portal admins, through Setup).

## Phase 43 — Announcements: access levels, sharing, comments and followers
- Access level replaces "show to requesters": Private (technicians only, the reference's
  default), Public (the portal too) or Shared, which needs "Share with": all technicians
  (ticked by default), technician groups and user groups. Existing announcements kept what
  they had: shown to requesters became Public, console-only became Private.
- One rule decides who reads an announcement, used by every list, page, banner, search and
  record tab: technicians read Private and Public ones, their own, and Shared ones shared
  with all technicians or a group they are in; requesters (and anyone in the portal) read
  Public ones and Shared ones shared with a user group they are in. A record's
  Announcements tab lists only those the viewer may read.
- Comments under each announcement (console and portal), plain text, with one level of
  replies (a reply to a reply joins the same comment). Technicians choose "Show this
  comment to requesters" and can switch it later (the lock); a requester's own comments
  stay with the desk until a technician shows them, though they always see their own.
  Authors, and people who manage announcements, edit and delete comments; deleting one
  deletes its replies.
- Follow / Following on each announcement (unfollowing asks first). Commenting follows it.
  Followers get an email and a bell notice for new comments, replies, edits and deletions,
  and when the announcement is edited in Setup; each follower is checked against what they
  may still read, so desk-only comments never reach requesters.
- Home > Announcements has the reference's columns: the announcement with its line of
  details (created by, banner, start and end dates, priority, type, views, following),
  Module (the record it was made from), Access level and Comments; people who manage
  announcements get New announcement and Delete. The portal list shows Following.

## Phase 44 — Problem approvals and conversations
- Approvals tab on problems, as in the reference: "Add approval level" takes a name, a rule
  and approvers (active technicians), and "Save and send". Levels go out one after another:
  a level is sent once the one before it is approved. Rules: Anyone (one approval approves,
  one rejection rejects, as request approvals do), Everyone (all must approve, any
  rejection rejects), First response (the first decision decides).
- The problem's Approval status (shown in its properties) follows the levels: Not
  configured, Pending, Approved, or Rejected at the first rejected level, after which
  nothing more is sent and no level can be added until the rejected one is deleted. A level
  that is not approved can be deleted, which sends the next one. A new level after an
  approval makes it Pending again.
- Approvers (and people they delegated approvals to) decide on the tab or under My
  approvals, which also counts problem approvals in its badge and the dashboard tile.
  Approvals wait only while the problem is open (not deleted, resolved, closed or canceled)
  and come back if it is reopened or restored. Approvers are emailed when their level is
  sent; the problem's technician and whoever added levels hear the outcome. Every step is
  in the problem's history.
- Conversations tab replaces Notes: notes, the emails sent with "Send notification" (moved
  here from the Requests tab) and system notifications in one timeline, oldest first, with
  the reference's filter (Emails, System notifications, Notes; Emails and Notes by default).
  Emails sent to requesters one by one read as one entry. Notifications sent before this
  phase show as system notifications. Old links to the Notes tab open Conversations.

## Phase 45 — Solution configuration and solution comments
- Setup > Solution configuration, as in the reference's Solution Management > Configuration:
  the solution ID prefix (letters and digits with an optional hyphen; "SOL-" by default,
  used in every list, page, search, report and email) and the starting solution ID (the
  next number; it only moves forward, never below a number already used), then: approvers
  may approve their own solutions; only approved solutions in technicians' suggestions and
  resolution picks; no suggested solutions on the request forms; no comments from
  requesters; Solutions hidden from requesters; solution versioning (when off, published
  states are not kept as versions and Restore is not offered; versions kept earlier stay);
  plus approval of new and changed solutions and the review period. These moved here from
  the portal settings page.
- Solution pages have the reference's tabs under the article: Comments (with All and
  Private comment views), Keywords, Associations (requests that refer to it) and History.
  The solutions list shows each solution's comment count.
- Comments work as on announcements: plain text, one level of replies, Edit and Delete for
  the author (and for solution approvers), and a lock that shows a comment to requesters.
  Technicians comment on the solutions they may see; requesters comment on the published
  public articles they may read in the portal (unless switched off) and see the comments
  shown to requesters plus their own, which stay with the desk until a technician shows
  them. The solution's author is emailed about comments from others. The review forms'
  field is now called "Review comment".

## Phase 46 — Change notification rules
- The Changes tab of Setup > Notification rules now has the reference's rules (in our own
  words): new change created and change closed (to the technicians picked on the rule),
  problem or request detached (to the change owner), request linked or detached (to its
  requester), change associated with or detached from a project (to the project owner, from
  the project's page), CI downtime scheduled or canceled (to the owners of the change's
  CIs; CIs have owners, not a "managed by"), approval action on a change (to the change
  manager, owner and approver and the CAB members; off by default), and change edited during
  or after CAB evaluation (to the change roles picked on the rule). The existing rules (role
  given or taken away, record linked, status entered) stay.
- Rules that need recipients show a picker on their page (active technicians, or the change
  roles including custom ones and CAB); the list says "nobody picked yet" until someone is.
  Nobody is ever told about their own action, and people who are not technicians never get a
  console link: requesters get their request's portal address, other people no link.
- Definitions: "closed" is moving to the completed status (canceling does not count);
  downtime is "scheduled" when its window is set or moved, "canceled" when it is cleared or
  the change is canceled (not when it goes to the trash), and a CI added while a window is
  set tells that CI's owner; an "approval action" is a CAB vote or a stage sign-off; "edited
  during or after CAB evaluation" is a real edit by a person while the change is at or past
  the CAB stage of its own workflow (stage moves and system edits do not count; workflows
  without CAB never trigger it).

## Phase 47 — Request notification rules, and responses to problem emails
- The Requests tab of Setup > Notification rules gains the reference's remaining rules that
  need no new feature: to the requester, email reply received (an automatic answer, at most
  one an hour per request), request approved or rejected, SLA changed (when an update moves
  the request onto another SLA; the mail gives the new due date), and canceled request
  reopened; to the sender, new request by email rejected (creating from email switched off,
  unknown sender, inactive account; never for mail the filter blocked, for automatic or
  mailing-list mail, at most once per email and once an hour per sender); request canceled
  and canceled request reopened to technicians picked on the rule (a reopen also tells the
  request's technician); follower added or removed (to the request's technician); and "an
  approver acted", to the people picked: who sent it for approval (by default) and the
  requester. Mails to requesters carry the portal's address of their request.
- The followers' one rule became the reference's three: technician replied, requester
  replied, note added (a saved copy of the old rule carries over to all three). Followers are
  technicians, so notes reach them.
- Automatic answers (the receipt, the rejection) go out marked Auto-Submitted, and mail that
  came through a mailing list is never answered automatically (it can still become a
  request, since a support address can be a group mailbox).
- Problems: a reply to one of a problem's emails is kept on the problem as a response (shown
  under Emails in its Conversations, text only; attachments are not shown there) and the
  problem's technician is told ("New response received"), unless they sent it.
- Not built yet (they need features of their own): request editors ("waiting for update"),
  'Need More Info' on approvals, cancel flags, @mentions in notes, "left unpicked" reminders
  for groups, and organizational-role approval gaps.

## Phase 48 — Release notification rules
- The Releases tab of Setup > Notification rules gains the reference's rules: release given
  to its requester, its engineer and its manager (each its own rule), other release role
  given (built-in and custom roles), release role taken away; approval action on a release
  (a stage sign-off; to the release manager and engineer; off by default); request,
  problem and change associated with or detached from a release (to the release engineer
  and the request's technician, the problem's technician or the change owner); release
  deployment in progress and completed (entering and leaving the Deployment stage; to the
  release engineer and the owners of the release's changes); and "Release updated" (edits
  by a person, to the release roles picked on the rule, custom ones included).
- As with changes, nobody hears of their own action and people who are not technicians get
  no console link. Roles given when the release is created count too.
- Projects and milestones associated with a release, and their rules, came in Phase 127;
  the rule about a change's downtime approved in a release in Phase 132.

## Phase 49 — Project notification rules, milestones and project comments
- The Projects tab of Setup > Notification rules gains the reference's twenty rules, all
  switched off as the reference ships them: project given to its owner, and the owner it was
  taken from told; comment added, edited, deleted, replied to and reply edited on a project
  (to its owner); the owner of the change that started a project told when the project is
  closed or canceled; milestone given to its owner, and the previous owner told; project
  owner told when a milestone closes, when the last one closes, when one is rescheduled and
  when its projected end changes; milestone owner told when theirs is rescheduled; and the
  five comment rules on milestones (to the milestone owner). Nobody hears of their own action.
- Milestones are full records, as in the reference: description, schedule start and end,
  actual start and end, owner (a project member), status (one of the project statuses;
  Closed and Canceled finish it), priority, estimated and actual hours and projected end, on
  a page of their own with Details, Tasks, Comments and History, Edit, Close / Reopen and
  Delete (its tasks stay on the project). The Plan tab's quick add and owner picker remain.
- Projects and milestones have comment threads with one level of replies. Anyone who sees
  the project comments on it; a milestone's thread goes with seeing that milestone. Authors
  change their own comments; people who manage the project's members change any.
- A change linked to a project is either the one that started it (one per project) or one
  the project caused, as in the reference's Associations.
- Not built: the milestone's Time sheet tab (time is logged on the project), milestone order
  editing, @mentions in comments, and attachments on milestones.

## Phase 50 — Solution notification rules
- The Solutions tab of Setup > Notification rules gains the reference's rules, the new ones
  switched off as the reference ships them: solution approved, to the other technicians who
  wrote it (the reference's "notify technicians when a solution is approved" has no picker;
  this is our reading, and the author keeps the existing approved-or-sent-back rule);
  solution created or edited, and comment added or edited, to the technicians picked on the
  rule; and four dated rules to the picked technicians and the topic owner: review coming up
  and expiry coming up ("notify N days before", a box on the rule; empty or 0 sends nothing),
  review date reached and expired. The mail to a solution's author about new comments, which
  was always sent, is now the rule "Comment on your solution" (on by default).
- Every save of the edit form counts as "edited", the review and expiry dates and sharing
  included; proposed changes to a published solution count too.
- Everyone told must be able to open the solution: an active technician with the Solutions
  view permission, in one of its shared groups unless they approve solutions or wrote it.
  Nobody hears of their own action.
- Dated notices: an hourly worker job looks at published (approved, not deleted) solutions,
  sends each notice once for a given date and stamps it, whether or not the rule is on, so
  switching a rule on later does not send old news; a new date sends it again.
- Solution topics have an owner (Solutions > Topics: on the Add topic form, defaulting to the
  person adding it, and on each topic's row). The reference names a topic owner but shows no
  field for it. Existing topics have no owner until one is set.
- Forwarding a solution by email (the reference's "Solution Forward" template) came in Phase 73.

## Phase 51 — Asset notification rules
- The Assets tab of Setup > Notification rules gains the reference's rules. The new ones are
  switched off, as the reference ships them:
  - prohibited software found on a machine (to the technicians picked on the rule, and to
    the machine's user), for a new installation only;
  - asset assigned (the plain notice, sent when no confirmation is asked; the existing
    "please confirm" mail stays as it was), asset taken back, the confirmation still waiting
    (every 1 to 7 days, from the worker), the person received it or did not (to picked
    technicians, with what they said);
  - asset added to or removed from a department (to its head);
  - consumable given to someone;
  - asset lent, returned and loan extended (to the borrower), and "loan due back": N days
    before or after the due date, to the borrower and the picked technicians, repeated every
    1 to 7 days until the asset is returned (or once). A loan can now be extended on the
    asset's Loans tab; extending starts the notices over.
- Two rules replace the single warranty-and-licence reminder and the Asset settings fields
  that drove it: "Warranty ending soon" and "Licence ending soon", each with its own days and
  technicians. A data migration gives existing installations the same days, people (an empty
  list meant every asset administrator, so they are written in) and on/off state. A new
  installation starts with both off and no days, as the reference ships them.
- The low-stock mail for consumables is the rule "Stock below its reorder level" (on). Until
  it is saved it still goes to the asset administrators; after that to the technicians picked
  on it. The reference's rule is about asset quantities in store; ours watches consumables'
  reorder levels, the stock we track.
- The borrower gets their own "loan due back" mail (with a portal link unless they are a
  technician); the picked technicians get one together.
- Bulk updates and imports send one mail per person and rule, listing the assets. Lending and
  returning do not set off the assigned / taken-back rules. Nobody hears of their own action;
  requesters get portal links.
- Not built: loans to departments and consumables allocated to departments, or edited
  afterwards, and their rules.

## Phase 52 — CI downtimes and the CMDB notification rules
- CIs have downtimes, as in the reference: a Downtimes tab on each CI to add, edit (scheduled
  and actual times, type, description) and delete them. It also lists the downtimes planned
  on the CI's changes, which stay on the change ("From: Change").
- CIs have a "Managed by" person beside the owner (CI form, page and history).
- The CMDB tab of Setup > Notification rules gains the reference's three rules, switched off:
  downtime scheduled for a CI (a new downtime, or one whose scheduled window moves), about to
  start and about to end. Each goes to the people picked on the rule and, when picked, the
  CI's "Owned by" and "Managed by". The "before" time is in hours, one when left empty; the
  reference shows no lead time, so the box is ours. A worker job every 15 minutes sends each
  notice once per scheduled time and marks it even while the rule is off.
- Downtimes planned on a change keep their own rule on the change tab (Phase 46); the CMDB
  rules cover CI downtimes. Owners and managers who are not technicians get no console link;
  nobody hears of their own action.
- Not built: one downtime covering several CIs entered at once.

## Phase 53 — Purchase notification rules
- A purchase order can be linked to the service request it is for (the reference's
  "associated service request"): on the order's page, by request number, by whoever may
  change the order and can see the request; incidents are refused. The request lists its
  orders in its Associations panel. Duplicating an order does not copy the link.
- The Purchase tab of Setup > Notification rules gains the reference's rules:
  - purchase order overdue, on as in the reference: an approved, ordered or partly received
    order whose required-by date has passed; to its owner, or to the person who raised it
    when it has no owner (ours: the reference names only the owner). A daily worker job
    sends it once per date; orders already overdue when this shipped count as told.
  - to the technician of the order's service request (off): the order rejected, received,
    partly received (every receipt that leaves goods still to come) and canceled;
  - to the person who raised it (off): the order received and closed. "Approved or rejected"
    stays the one rule it was (on), where the reference has one for each.
- Nobody hears of their own action.

## Phase 54 — Task notification rules
- The Task tab of Setup > Notification rules gains the reference's rules for every kind of
  task (request tasks; problem, change and release tasks; project tasks), switched off as
  the reference ships them:
  - the previous owner when a task goes to someone else; the owner when it is rescheduled
    (its start or deadline moves); the person who added it when it closes (completed or
    canceled; project tasks close at 100%); the technicians of a group it is given to (not
    the task's owner, who has the "assigned" mail);
  - overdue: an open task past its deadline, to its owner, else its group's technicians;
  - the owner of the record it belongs to when a task is rescheduled, completed, when the
    last open task finishes (canceled ones count as finished) and when one is overdue:
    request and problem technician, change owner, release manager (our reading), project
    owner and, for a task in a milestone, the milestone's owner.
- A task's deadline is its scheduled end, else its due date (project tasks: due date). An
  hourly worker job sends overdue notices once per deadline, for records not in the trash;
  tasks already overdue when this shipped count as told.
- Project tasks now remember who added them; older ones, and those from templates and
  copies, have no one to tell when they close.
- Template plans, merges and reminders send none of these; nobody hears of their own action.
- Not built: task comments, time spent on a task, preceding tasks (dependencies) and their
  rules, and a reminder before the scheduled end.

## Phase 55 — Task pages and task comments
- Every task has a page of its own, as in the reference (/tasks/request|work|project/<id>):
  Details (owner, group, priority, schedule, actual times, progress, description, the record
  it belongs to), Comments and History. Task titles on Activities and on each record's Tasks
  tab open it; the record stays one click away. Tasks are still edited on the record's Tasks
  tab (Edit, Close, Pick up and the worklog timer on the task page come with Phase 56).
- The page is open to technicians who may view the record the task belongs to (project
  tasks: also the project role's view of tasks); requesters never see it.
- Task comments, with one level of replies: anyone who sees the task comments; authors change
  their own; people who may edit the record change any. Comments go with their task.
- The five comment rules of the Task tab (off, as the reference ships them) tell the task's
  owner of comments added, edited, deleted, replied to and replies edited, never of their own.
- A task's History lists what happened to it from Phase 55 on: added, updated, status
  changes, closed, comments.

## Phase 56 — Preceding tasks, time on tasks, and actions on the task page
- Task dependency tab: the tasks a task waits on (added from the other tasks of the same
  record; a task cannot wait on itself, on another record's task, or in a loop) and the tasks
  that wait on it. Waiting only informs: it never stops anyone starting or closing a task. Our
  list replaces the reference's project-wide dependency diagram. Template plans and copied
  projects do not copy the links.
- Worklogs tab: time logged on the task (hours and minutes, worklog type, other charges,
  description), with its time spent and charges. It goes through the record's own time code,
  so it counts on the record too, and stays on the record when the task is deleted.
- Close (completed, through the record's own task code and closure rules; project tasks reach
  100%), Pick up (the task becomes the person's) and Delete (its comments and links go with
  it; back to the record) on the task page, for whoever may change the record's tasks.
- Three Task rules, off as the reference ships them: the owner when time is logged on their
  task by someone else; the owner, and the group's technicians, when the last task it waits
  on finishes (canceled counts as finished).

## Phase 57 — Contract mails, notes and cancellation
- Contract page tabs: Details (what the page showed before), Conversations and History.
- Cancel Contract (Actions menu, for whoever may edit it) asks for a reason. A canceled
  contract shows as Canceled with the date and reason, gets no more expiry reminders,
  requests or automatic renewals, and cannot be renewed by hand or invoked on a request. Canceled contracts have
  their own list view and leave the current one.
- Add Note keeps a note on the contract. Email the Owner and Email the Vendor open a form
  filled from the Contract Owner / Contract Vendor templates (Setup > Notification rules,
  editable there, with no on/off switch since people send them themselves). The address
  is the contract's own active owner or its vendor's email; the menu item is hidden when
  there is none, and the form cannot change it.
- Conversations: every mail sent about the contract (rules and the two forms) and its
  notes, newest first, for anyone who may view the contract.
- Three Contract rules, on as the reference ships them: canceled (owner, technicians to
  notify and the outside addresses), note added (owner and technicians to notify, not
  outside addresses), renewed automatically (all of them; not sent when renewing by
  hand). The person acting is never mailed; outside addresses get no console link (the
  expiry reminder now follows the same rule).

## Phase 58 — Purchase order mails, notes and Conversations
- Purchase order page tabs: Details (what the page showed before), Conversations and
  History.
- "PO owner and approvers": the owner (who raised the order, when it has no owner) and
  everyone on its approval steps (the named approvers, else whoever decided the step);
  active technicians only, never the person acting. They hear, by templates on as the
  reference ships them, when the order is approved, rejected (with the reason), placed
  with the vendor, closed or canceled, and when an invoice or a payment is recorded.
- Send approval reminder (Actions menu, for whoever raised the order or may edit it, while
  it waits): the approvers of the step it waits on, at most once an hour.
- Payment overdue (worker, daily): an invoice past its due date that is not paid (its own
  payments do not cover it and the order's payments do not cover everything invoiced).
  The owner hears once per due date; invoices already overdue when this shipped were
  marked as told.
- Add Note keeps a note on the order and tells the owner and approvers. Email the PO Owner
  and Email the PO Vendor open a form filled from their templates; the address is the
  order's own owner or its vendor's email and the form cannot change it.
- Conversations: every mail sent about the order and its notes, newest first, for anyone
  who may view the order.

## Phase 59 — Group notices, unpicked requests, cancel flags
- Technician groups (Setup > Technician groups) pick who hears of their requests, as the
  reference's "Select technician(s) for notifications": when a new request is added, when
  a request is left unpicked (after a wait in days, hours and minutes) and when a request
  is updated. Each needs its rule on too. Picked technicians must be members and are
  checked again when mailing; with nobody picked the notice goes to the group email or
  every active member, which is what every existing group keeps.
- Left unpicked (worker, every five minutes; rule off as in the reference): open requests
  in a group with no technician for longer than the group's wait, counted from when the
  request came into the group. The group's picked technicians hear once per group; moving
  the request to another group starts its wait again. Turning the notice on for a group,
  with the rule already on, covers the requests already waiting there; requests whose
  wait passed while the rule was off are marked without a mail.
- Cancel flags: with Cancelling set to "Requesters ask the technician to cancel", the
  portal's Ask to cancel raises a flag (with the optional reason) instead of posting a
  message. The request page shows it with Accept and cancel (the right to close; the
  usual status change, life cycle and mails) and Reject (a reason; the right to edit).
  The flag goes when the request is completed by any route. Rules: cancel flag raised (the
  request's technician, else its group, and the technicians picked; on) and cancellation
  refused (the requester; off).
- Chosen technicians on a new request and on closing (rules with technician pickers). A
  technician already told of a new request as its technician or its group is not told
  twice.

## Phase 60 — Need more info on approvals, @mentions in notes
- Need more info: a third choice beside Approve and Reject (on My pending approvals and the
  request's Approvals tab), with the comment as the question for the requester. The
  approval stays pending and can still be decided without an answer; one open question at
  a time, and another may follow an answer. The requester answers on their request in the
  portal; the answer is kept with the approval and in the history, not as a requester
  message (so it neither reopens the request nor mails as a reply). Whoever asked (and the
  approver, when someone deciding for them asked) is told. Daily approval reminders pause
  while a question waits. Rules, on as in the reference: the requester asked, the approver
  told of the answer. Request approvals only: change and CAB approvals do not have it. The
  answer is given on the request in the portal: replying to the mail only adds a message
  to the request (the mail says so), and requesters without portal access cannot answer,
  so the approver decides without it.
- @mentions: in a note, typing @ suggests the technicians who may see the request; picking
  one writes @[Name]. Only those still named in the note, active and able to see the
  request are mentioned (names typed by hand mention nobody, and never the author). They
  get the "mentioned in a note" mail (on) and not the generic note mails as well. Notes
  show their mentions marked in the console and as plain @Name in the portal and print.
  Notes cannot be edited, so mentions are only made when a note is added. (Phase 318 lets a
  note's author edit it; the edit notifies nobody new.)

## Phase 61 — Request editors
- A request template can carry an Editor field (off, optional or required). On the portal
  form the requester then names someone who fills in more details before the request goes
  ahead: a person they may involve (the portal's "people to keep informed" scope), not a
  technician and not themselves. A required editor is enforced in the portal only.
- The request starts On Hold (the SLA clock stops) and waits for the editor; the editor is
  told (on) and the requester may be (off). Template approvals wait too, and start when the
  wait ends, however it ends short of completing the request (the editor's update, or a
  technician moving the request on). No "Status changed" mails go out for these moves.
- The editor reads the request in the portal (replying, closing and cancelling stay with
  the requester), finds it under "Waiting for my update", and updates it once: the subject
  and details. It then opens (or goes for approval), and the requester and technician may
  be told (both off).
- Technicians may hand the update to someone else while it waits: the old editor (off) and
  the new one are told, and the old one can no longer read it.
- The wait ends when the request leaves On Hold any other way (a technician resumes,
  closes or cancels it). A requester's message does not resume it, and the unpicked notice
  skips it meanwhile.
- The flow follows the reference's published admin guide for the editor; the labels on its
  screens may differ. Not built: the editor filling in additional fields, and a "Waiting update" count
  on the portal home (the view shows only while something waits).

## Phase 62 — Service request resources, restarting approval, request list views
- Resources: technicians who may edit a service request change the answers to its
  template's questions (Details tab, Edit resources) while it is open, checked as the
  portal checks them; History lists the answers that changed.
- Approval Settings: "Restart the approval of a service request after its resources are
  updated" (off, as in the reference). With it on, changed answers on a request that went
  for its template's approvals replace those approval stages (decided or not; the earlier
  decisions stay in History, not on the Approvals tab) and ask the template's approvers
  again. Approvals asked by hand are left alone, and tasks the template adds on approval are
  not added twice when the request is approved again.
- "Approvers missing from organisation roles" is now a listed rule with a technician
  picker: the request's technician (else its group) and the technicians picked hear when a
  template's approval workflow finds nobody to ask, at raising or when approvals start
  later (after the editor's update).
- Request list views: "Cancel flag raised" and "Waiting for the editor".

## Phase 63 — Contract tabs
- The contract page has the reference's tabs: Details, Associations, Renewals, Contract
  Relationship, Conversations, Contract Usage and History.
- Associations: Assets, Software Licenses and Purchase Orders. Assets and purchase orders
  are associated (by tag or number, among those the person may see) and dissociated there;
  a purchase order shows the contracts it is associated with.
- Renewals: the whole chain the contract belongs to (from any contract in it), with each
  renewal's term, cost, when it was renewed and by whom ("Automatically" for automatic
  renewals), and Renew Contract.
- Contract Relationship: the parent and the child contracts; Select Parent Contract and
  Associate Child Contract (also in the Actions menu), and taking a child out. A contract
  cannot become part of itself at any depth, from these tabs or the edit form; both
  contracts' histories note a child added or removed.
- Contract Usage: the requests that invoked the contract, newest first.
- The side panel adds days to expire, the vendor's details and the association counts.

## Phase 64 — Task end reminders, task order, task timers
- Notify before the scheduled end (the reference's Notify Before Schedule End): the same
  choices as before the start, on request, problem, change, release and project tasks and
  activities. The owner hears once per end (rule "Task ending soon", on); a new end re-arms
  it; closed tasks and tasks with no owner are skipped, and the task is marked even when the
  rule is off. A project task ends on its due date, which has no time: a short choice such as
  an hour before is sent the evening before.
- Task order: move up / move down on a request's, problem's, change's or release's Tasks
  tab, for whoever may change its tasks (a change's or release's task moves within its
  stage). Project tasks keep their date order.
- A timer per task: Start timer / Stop timer on the task page, one per person per task, for
  whoever may log time on it. Stopping logs the time (a minute at least) on the task like
  the Worklogs form, through the record's own time code; deleting the task drops its timers.

## Phase 65 — Editing a task on its own page
- Edit on the task page opens the task's own form, the one its record's Tasks tab uses
  (request tasks, problem / change / release tasks, project tasks), saved by the same
  action: the same rights, checks and history apply, and both pages show the change. The
  three forms now live in shared components, so the Tasks tabs and the task page cannot
  drift apart.
- A problem's, change's or release's task end reminder links to its task page.

## Phase 66 — Department loans and consumable allocations
- An asset can be lent to a department instead of a person (exactly one of the two, checked
  in the database too). The asset goes in use, but its user and department stay as they
  were: the loan says who has it, so the "added to a department" rule does not fire as well.
  It cannot be assigned or trashed while on loan, and a department that has borrowed assets
  cannot be deleted (it is kept for the loan history).
- New rules (off until turned on): asset lent to a department and returned (to its head),
  and "department loan due back" (to its head and the technicians picked on the rule, with
  its own days before or after and its own repeat). The people rule no longer looks at
  department loans. Extending a department's loan tells nobody, as in the reference.
- A department's loans show in nobody's portal; the loans report names the department as
  the borrower and can be grouped by department.
- A consumable can be issued to a department (its head told). An issue's amount can be
  changed afterwards: a new "Allocation changed" movement records the difference against
  the issue and stock moves by it (never below 0 in stock or given); the person, or the
  department's head, is told the amounts before and after. Not for consumables kept by
  batch, whose lots would not follow.

## Phase 67 — Parent and child requests
- Linked requests are now the reference's parent and children, one level: a parent shows
  how many requests are linked and lists them (with the link comment and a remove button
  each); a child shows "Linked to" its parent with Detach only, and cannot take children.
- Attach on a request takes several numbers and a comment; they become its children. The
  requests list's Link (two or more selected) keeps the oldest as the parent, or that
  request's parent when it is a child, with a comment.
- As in the reference, a request that is linked again moves: a child of another parent
  moves to the new one, and a parent that becomes a child brings its children along (so
  one level always holds). The requests involved are locked first so two links at once
  cannot build a second level, and the database refuses a second parent or a request as
  its own parent. Only requests the person may edit can be picked; children that come
  along with a picked parent move with it.
- History on the child and the parent ("#27 linked to #28 · comment", and detaching); children
  that come along with a moved parent get an entry too.
- Duplicate makes the copy a child of the original (of its parent, when it is a child).
- Closure rule "All child requests must be closed" (off by default): a parent cannot be
  resolved or closed while a child is open, by anyone or any automation, and the message
  names the open children. Merging a parent whose children are open is refused too while
  the rule is on; with it off, the children keep pointing at the merged parent.

## Phase 68 — Request settings: replies, reopening, notes, spot edit, worklog timer
- One rule decides what a reply does (src/lib/requests/reopen.ts), used by the email intake,
  every comment and the portal's "your reply reopens this" notice, so they always agree:
  - On hold: a requester's reply moves it to the chosen status, from any on-hold status or
    only the ones picked; technicians' email replies too when allowed. A request waiting for
    its editor stays on hold.
  - Completed, in the statuses picked (none: any but Canceled): reopen it; reopen it within
    N days, otherwise raise a new request; keep it as conversation and tell the technician;
    or raise a new request. The other completed statuses: reopen with their own status, or
    keep the reply quietly on the request (no mail to the technician).
  - Technicians' email replies reopen completed requests (as a requester's would) only when
    allowed, and never raise a new request in their name: they stay as notes.
  - A new request is raised by email only when email may raise one (switched on, not
    blocked by the mail filter); otherwise the reply stays on the request, never lost. In
    the portal "raise a new request" keeps the reply on the request.
  - Change from before: with nothing picked, a reply to a canceled request no longer raises
    a new request; it is kept quietly on it (the reference's default for the remaining
    statuses). Pick "Reopen it" for the other statuses to reopen them instead.
- First response: a technician's reply from an email client counts by its own switch; a
  note visible to the requester by the existing one.
- Notes: "Email the technician" on every note, ticked by default per Request settings; when
  unticked the note-to-technician mail is not sent.
- Spot edit can be switched off: the properties panel then only shows values (the action
  refuses in-place changes too; Close and Cancel are unaffected).
- A request can open on Details instead of Conversations.
- Worklog timer: logs clock time, or only the site's operational hours (at least a minute);
  task timers (Phase 64) keep counting clock time. "Start the timer when the technician
  opens their request" starts it from the open page (not on a link prefetch), only for the
  assigned technician on a request not completed, and never twice.

## Phase 69 — Purchase default values: tax on shipping, approvers, approval limits
- Tax shipping: sales tax is worked on the shipping cost too. As in the reference it is a
  default, not a box on the order; it is fixed on each order when it is created, so changing
  it later leaves existing orders' totals alone (the order shows "Sales tax (incl.
  shipping)"). Additional tax stays on the net amount (the reference ties the option to
  the sales tax). A duplicated order is a new order, so it takes the current default.
- Approver(s): the technicians picked are asked first on every order, as their own step
  "Default approvers" before the approval levels. "PO owner as approver" adds the order's
  owner to that step. The requester is never asked; a step left with nobody is skipped (an
  empty step would be open to anyone allowed to approve purchases).
- Enable PO approver limit: each technician has an approval limit (Users: Unlimited, or up
  to an amount), the order total up to which they may approve. With limits on, only
  approvers within their limit may approve a step (the approve buttons, the decision, the
  approval and reminder mails all follow it; rejecting is not limited), and an order whose
  step nobody may approve at its total is refused when submitted, with the step named.
  Limits are amounts in the default currency; orders in another currency are not limited.
  An order cannot be edited while it waits for approval, so its total stays as approved.
- The reference's "Purchase Order Approver" box on a technician is our "approve" permission
  for purchases (Roles).

## Phase 70 — Request maintenance: status, impact details, assets, attachments, resolution
- A request maintenance schedule now takes the rest of the reference's request form: the
  status each request starts in (open, in-progress or on-hold ones; a completed status is
  refused, it would skip the work), impact details, assets (linked to every request raised;
  only assets the person may see can be picked, and assets trashed later are left out), a
  resolution each request starts with, and attachments.
- The schedule keeps its own copies of its files and copies them onto every request it
  raises, so deleting a request's file never touches another request or the schedule.
  Removing a file from the schedule, deleting the schedule, or switching it to a change or
  task schedule removes the schedule's own copies; requests already raised keep theirs.

## Phase 71 — One downtime for several CIs
- The downtime form has "CIs involved", as in the reference: it starts with the CI whose tab
  it is on, and one downtime then covers every CI picked. Only CIs the person may change can
  be picked (CIs already on the downtime stay). Each CI's Downtimes tab shows it, with the
  other CIs linked.
- Editing from any of its CIs changes it for all; CIs added or taken off get a history entry
  each, and the people of CIs newly covered hear of it as of a new downtime. Deleting it
  takes it off every CI (the confirmation says so).
- The tab has the reference's views by state: all, scheduled (not started), active (started,
  not ended) and completed (ended), with counts, and a Duration column (the actual time once
  ended, else the planned one).
- The reference's "Downtime Summary" and the period filter on the tab came in Phase 123.

## Phase 72 — Milestone order and time sheets
- Milestones run in the project's milestone order (shown as "Milestone order" on the
  milestone, and as numbers on the project page). People who may change milestones move one
  up or down there (the reference's Organize); the order is renumbered as it moves and
  closes up when one is deleted, and a new milestone goes last. Two moves at once cannot leave
  two milestones on one place. Change from before: the project page lists milestones in this
  order, no longer by due date.
- A milestone has a Time sheet tab, as in the reference: per member, the time logged on the
  milestone's tasks (those the person may see), their own charges, other charges and the
  total, with a total row. The project's time tab opens with the same summary for the
  project's own time and its tasks', above the list of entries.
- The time sheet's "Export as PDF" came in Phase 125.

## Phase 73 — Forward and print a solution; mail with attachments and Bcc
- Outgoing mail can carry files and blind copies. Files are the ones already in storage
  (not copied) and are streamed when the mail is sent; one removed before sending is left
  out and noted on the mail. A mail carries at most 18 MB of files (about 25 MB once
  encoded); files beyond that are named in the text instead. Bcc is sent but never shown
  with the mail in the app or in a record's history. A mail with neither goes out as before.
- Request replies now send their files to the requester (and the reply's copies); notes and
  other mails are unchanged.
- Solutions have Forward, as in the reference: To, Cc, Bcc (20 people in all), subject and
  message filled from the "Forward solution" template (Notification rules > Solutions, like
  Email the Owner), and attachments. The link is the portal page for published public
  solutions, else the console page. Technicians who may see the solution can forward it;
  the history says to whom (not the blind copies). Files uploaded for a forward are kept
  with the mail that was sent; when sending fails they are removed again.
- Solutions have Print: a page for paper with the same access as the solution page.

## Phase 74 — Business rules on delete, abort and custom actions
- A business rule can run when a request is created, edited and now also deleted (moved to
  the trash), as in the reference.
- New actions, as in the reference: "Abort" refuses the create, edit or delete with the
  rule's own message (later rules do not run; nothing of that rule happens), and "Run custom
  actions" runs the picked custom actions once the change is saved, as triggers do.
- An abort stops what people do (the forms, the portal, email, bulk actions); changes made
  by the system (schedules, automatic closing, SLA work) are never stopped by a rule. A
  request raised by email that a rule refuses is not created; the mail is marked failed with
  the rule's message.
- On delete, a rule's emails, custom actions and abort apply; field changes do not (the
  request is going to the trash). Deleting several requests at once keeps the ones a rule
  refuses and says which and why; the request page shows the rule's message.

## Phase 75 — Service request SLA picked on the form; technicians as requesters
- Request settings, as in the reference, "While creating a service request": use condition
  based SLAs (as before, the default), use the SLA selected by the user, or use both; with
  both, a switch makes the condition based SLA win when the two differ.
- With the user's choice on, new and edited service requests have an SLA field (the active
  service request SLAs of the request's site and of every site). The picked SLA stays while
  other fields change; clearing it hands the request back to the conditions (with both) or
  leaves it without an SLA (user only). An incident SLA cannot be picked; incidents always
  follow the conditions.
- "Include technicians in the list of requesters" (on by default, as in the reference): when
  off, the requester picker of the request forms lists requesters only, and the forms refuse
  a technician as a new requester (one already on a request stays).
- Checked: our change and release pages have no in-place editing, so the reference's
  "disable spot edit when a form rule is set" holds already (every change goes through Edit).

## Phase 76 — Quick incident
- Request settings: "Enable 'Quick incident' for technicians" (off by default, as in the
  reference). When on, technicians who may create requests have "Quick incident (Alt+Q)" at
  the top of the New menu, and Alt+Q opens it anywhere in the console.
- The dialog asks for the requester (the requester list follows the technicians switch),
  site, subject and description, and raises an incident with the default incident template,
  through the same checks, rules, SLA and notices as the full form; the new incident opens.
- "Add more details »" carries what was typed to the full New incident form.

## Phase 77 — Request list: advanced filter, updated during, page sizes
- Advanced filter (the reference's custom view conditions): conditions on any request field
  or additional field with the shared condition editor (is, is not, contains, starts with,
  is empty...), matching all or any of them. They travel in the address (so "Save this
  view" keeps them, and the CSV export follows them); a broken or empty filter is ignored.
- "Updated during", as in the reference: today, yesterday, last 7 days, last 30 days, last
  month, this month or a custom range of days, on the request's last activity, in the app's
  time zone. All time stays the default here, so no open request drops out of the list
  unnoticed.
- Rows per page: 10, 25, 50, 75 or 100, the reference's choices.

## Phase 78 — Drag-and-drop attachments, hide empty fields, row reply
- Every attachment field (new and edited requests, replies and notes, the portal's new
  request and reply, solutions and their forwarding, maintenance) is a "Drag and drop files
  here" box with the file picker inside. Dropped files join the picked ones; the list under
  the box names each with its size and can take one out. Limits stay as before.
- The request's Details tab has a "Hide empty fields" switch: rows with no value drop out.
  The choice is kept in a cookie, so the next request opens the same way.
- The reply icon on a request list row opens the reply composer, as the reference's does.
- Audit rows found already built: assets on the create form, the overdue figure on the side
  panel, problem reminders and approvals.

## Phase 79 — Tech Availability Chart
- Home > Tech Availability Chart opens on a month, as in the reference: a row per technician
  (a dot shows who is online), a column per day, previous / this / next month, and site,
  group and technician filters. The week view stays behind a Month / Week switch.
- Each day shows the open requests due for that technician (as the reference counts them),
  shades weekends (non-working days of the technician's site's operational hours, Saturday
  and Sunday when none apply) and holidays of the site's holiday group, and marks
  unavailability with a bar: red for leave (a type marked leave, or no type), amber for
  other unavailability, or the type's own colour. Leave wins when a day has both. Reasons
  and type names stay visible only to the technician and to leave managers.
- A day opens "Mark unavailability" (the leave form, filled for that technician and the
  whole day: the admin leave page for leave managers, My account for your own row) and
  "View details" (the request list filtered to that technician and due day; the list keeps
  the new due-day filter as a removable chip, in saved views and the CSV export).
- Fixed: the admin leave form listed unavailability types under Technician and technicians
  under Type.

## Phase 80 — Search in columns, technician availability
- Search in columns, as in the reference: the search icon in the request list's head opens
  a row of boxes under ID, subject and the searchable columns shown (requester, technician,
  group, status, priority, category, site). Each box matches as "contains", ignoring case
  (requester by name or email; ID by number, with or without its prefix), and all filled
  boxes must match. Go applies them; Clear drops them. They travel in the address, so saved
  views and the CSV export keep them. Dates are not searched this way.
- Request settings > Configure technician availability (the reference's three choices):
  set by technician (their own mark), set by system (leave, as before and the default), or
  set by system with the technician able to override it. Technicians see their availability
  in the account menu with "Mark me unavailable / available" and "Clear my mark" when their
  mark counts. Auto-assign, when it considers availability, follows the same rule, and the
  Team page lists technicians who marked themselves unavailable. Changes are in the audit log.

## Phase 81 — Checklist item library
- Setup > Checklist items (also linked from Checklists and task templates): the items
  checklists are built from, each with an additional input, as in the reference: none, a
  text field, a numeric field or radio buttons (2 to 20 options). Items can be added one by
  one or imported from a CSV file (item name, input, options separated by "|"; names
  already in the library are skipped and bad rows reported).
- Checklists use library items by reference, up to 25 each. In the editor each line names
  an item (a new name adds one to the library, without input) and "Add existing items"
  picks more. Renaming an item or changing its choices shows in every checklist that has
  it; deleting it takes it out of them. The existing checklists' lines moved into the
  library with the migration.
- On a request the checklist is a copy taken when it is added, so later library edits leave
  it alone. An item with an input asks for its value before it can be done (a number for a
  numeric field, one of the options for radio buttons); the value shows beside the item and
  in the history, and stays if the item is undone.

## Phase 82 — Currencies and exchange rates
- Setup > Currencies, as in the reference: the base currency (from Contract, purchase and
  project settings, starred, rate 1) and the other currencies purchase orders may use, each
  with its name, symbol and exchange rate (how many units of it one unit of the base
  currency buys). Currencies come from the ISO list; the symbol defaults to the usual one.
  Rates are changed in place ("configure exchange rate"); a currency can be removed.
- A purchase order picks its currency from that list (empty: the base currency). Saving an
  order in an unlisted currency is refused, except that an order keeps a code that has since
  been removed. An order in another currency also shows its total in the base currency at
  today's rate.
- Approval limits are amounts in the base currency: an order in a listed currency is
  converted at its rate before the limit applies; one in an unlisted currency is not limited
  (as before).

## Phase 83 — Licence details and downgrade rights
- A software licence also records, as in the reference: whether it is an organisation
  licence (it then has no site), the site it is allocated to, the department it was
  purchased for, and its renewal type (monthly, quarterly, biannual, annual, custom). The
  changes show in the licence's history.
- Downgrade rights: on the licence page, other software titles the licence may also cover,
  each once and each with its own key. Keys are secrets like the licence's own: only asset
  admins set and see them, and they never reach the history.
- Compliance counts them: a title's installations use its own unexpired licences first; the
  seats left over cover installations of titles the licence has downgrade rights to, in the
  order the rights were added, so no seat counts twice. The compliance table shows how many
  installations were covered that way.

## Phase 84 — Satisfaction levels, vendor additional fields
- Setup > Satisfaction levels, as in the reference: the answers a survey rating question
  offers, from bad at the top to good at the bottom (2 to 10 named levels; very poor, poor,
  OK, good, excellent by default). Levels can be added at the good end, renamed, moved up or
  down and deleted. The survey shows them as the rating's choices.
- An answer keeps the level's name and how many levels there were, so changing the levels
  later leaves earlier answers as they were. Each rating is scored on 1 to 5 whatever the
  number of levels (the lowest level 1, the highest 5), so averages stay comparable; the
  results page shows the level's name and its place ("3 of 5").
- Additional fields for vendors (Setup > Additional fields > Vendors): shown and checked on
  the vendor form like other records' fields. Any Setup list can carry them the same way.

## Phase 85 — Instance settings
- Setup > Instance settings, as in the reference: the desk's name (shown in the top bar, on
  the sign-in page, in page titles and at the foot of the mails sent), a description, a logo
  and the start day of the week (Monday, Saturday or Sunday). The time zone (from the server
  configuration) and the currency are shown there too.
- The logo is a PNG, JPEG, GIF or WebP image of 512 KB at most, checked by its bytes (SVG
  and anything else is refused, whatever the file claims). It shows in the top bar and on
  the sign-in page, served publicly with its checked type; a new logo replaces the old file,
  and it can be removed.
- Mails mark the name in their footer, and the outbox puts in the current name when it
  sends, so a renamed desk signs every mail with its new name.
- Weeks in the scheduler, timesheets (and their CSV export) and the maintenance calendar
  start on the chosen day.

## Phase 86 — Audit log filters and export
- Setup > Audit log, as in the reference: a free-text filter over operations, record types
  and people (a record id matches whole; "system" finds automatic entries), the record type,
  and a time range (all, today, yesterday, last 7 or 30 days, this or last month, or a
  custom range of days, in the app's time zone). Newest or oldest first; entries are grouped
  under the day they happened on.
- Export CSV downloads the filtered entries (up to 50,000; times in UTC, with who, their
  email, the operation, the record and the recorded details). Same access as the page.

## Phase 87 — Export data
- Setup > Export data, as in the reference: export the records of one or more modules (the
  report data sets: requests, problems, changes, releases, assets, solutions, contracts,
  purchase orders, projects, surveys, worklogs, loans), optionally only those created within
  a range of days, as CSV or XLSX. Each module gives every column of its data set, newest
  first, at most 3,000 rows, with the exporter's own access (records they cannot see are left
  out; modules they cannot read are not offered).
- One module as CSV is one file; several are a ZIP with a CSV per module; XLSX is one
  workbook with a sheet per module (bold, frozen header row; numbers as numbers).
- Each export is a job in the list below the form: the file to download, when, who, the
  modules with their row counts and range, and its status (a failure shows its reason).
  Deleting a job removes its file. Files are served only to people who manage data.
- The ZIP and XLSX files are written by small built-in writers (no new dependency).

## Phase 88 — System log
- Setup > System log, as in the reference: what the system did on its own. Each scheduled job
  logs a line when it changed something ("Scheduled data archiving ran: archived 3.") and an
  error when it fails, with the error as the probable cause; a mail given up after every
  retry is logged as an error with the mail server's answer. Each entry has its module, sub
  module, action, type (info or error), time and who caused it (the system).
- Filters: text over the message, sub module and cause; type; module; time range (presets or
  custom days). Entries can be ticked and deleted, or every entry the filters show deleted;
  Export CSV follows the filters. Entries are kept 90 days (the hourly clean-up job drops
  older ones).
- Fixed: every Export CSV link (requests, reports, timesheets, audit log, system log) is now a
  plain download link. As a client-side navigation it left the page waiting, so the next
  action on the page (a delete, a save) never finished.

## Phase 89 — Email requests with assets, archive exclusions
- Portal settings > "Automatically include the assets of the requester when a request is
  created through email", as in the reference: a request raised from an email gets the
  requester's assets (those assigned to them, up to 20) linked, each noted in its history and
  the asset's. Off by default.
- Data archive: "Exclude requests", as in the reference: requests matching these conditions
  (any request field or additional field, all or any) are never archived, besides the
  templates already excluded.
- Settings forms now take conditions from the criteria editor (sent as JSON).

## Phase 90 — Mail server settings and mail addresses
- Setup > Mail settings > Mail server settings, as in the reference: the support address and
  the outgoing (SMTP) and incoming (IMAP) servers as the server configuration sets them
  (host, port, sign-in name; never a password), with "Test connection", which signs in to
  both and reports back without sending or reading mail.
- "Reply back name" (the sender name on the desk's mail; empty keeps the name in SMTP_FROM)
  and "Reply-To address" (one of the mail addresses), applied when mail is sent, so mail
  already queued follows the latest choice. The sending address itself stays the configured
  one, so sender checks (SPF) keep passing.
- Incoming settings: "Accept emails from unknown users" and "Disable new request creation
  through email", the same options as on Request settings (saving one page changes only
  these two of them).
- Mail addresses: the support address, addresses added in Setup (aliases or forwards that
  reach the support mailbox; at most 20) and the technician groups' addresses. Mail from an
  added address is never turned into a request and is never copied on one; the Reply-To
  address cannot be removed while it is chosen.
- Not done: routing incoming mail by the address it was sent to, and servers or passwords set
  from the UI (they stay in the server configuration). (Servers and passwords set in Setup came
  in Phase 159.)

## Phase 91 — Dashboard trend and SLA widgets
- "Requests last week", as in the reference: a line for each of requests received, requests
  whose resolution target fell that day and was missed, and requests resolved or closed, per
  day; its menu switches to this week (from the instance's first weekday), this month or last
  month, keeping the site and group filter.
- "Requests approaching SLA violation": open requests on the clock, not yet overdue, due
  within 60, 60–120 and 120–180 minutes.
- "SLA violated requests" and "Unassigned and open requests": each against all open
  requests, linking to the matching lists.
- "Requests received" now covers the last 20 days, as in the reference.
- The standard layout follows the reference's Helpdesk dashboard order, with the counters
  after it; layouts people saved are kept.

## Phase 92 — Vendor prices for products and services
- "Associated vendors" on a product and on a service, as in the reference: each vendor's
  price and tax rate, the warranty (products) or service period (services) in years and
  months, a maintenance vendor (products) and comments; one price per vendor and item. The
  vendor's page lists the products and services it sells, at their prices.
- A purchase order line whose price is left empty takes the order vendor's price for the
  item, with that vendor's tax rate unless a tax rate was entered, else the item's cost, as
  the reference fills a line it adds. An entered price is kept, with the tax entered, so
  saving an order again never changes its lines.
- Prices and costs are in the base currency; an order in another listed currency gets them
  converted with its exchange rate (before, the item cost was copied unconverted).
- Our addition: goods received from the vendor get a warranty end date that many months
  after receipt.

## Phase 93 — Report settings
- Reports > Report settings (admins with Data setup), as in the reference, with its defaults:
  - tabular column sizes: small text, large text (subjects, titles, descriptions), date and
    number columns, in pixels;
  - disable links in reports (record links, drill-down from summaries and matrices);
  - the text for empty values ("Not Assigned"), also used for records without the grouped
    value; left empty, groups keep their own word (such as Unassigned);
  - matrix cell width and height;
  - the date format and the group date format (days and weeks of reports over time), in the
    reference's symbols (d M y h H m s E a z, words in single quotes). Other letters are
    refused when saving.
- Scheduled report emails use the same dates and empty values. CSV exports stay as they were
  (ISO dates, empty cells), for spreadsheets.
- Left out: font size, title on every page and one group per page, which only shape a printed
  or PDF report; there is no print layout here.

## Phase 94 — Asset fields by product type
- An asset field can belong to one product type, as the reference's product type Fields tab
  does; without one it shows on every asset. Setup > Additional fields (assets) shows each
  field's product type, fixed once created.
- A product type's page lists its own fields and adds one for it ("New field for this type"),
  coming back to the type once saved.
- New asset: the product type is chosen first ("Type of asset to add"); the form then offers
  that type's products and shows the fields for every asset followed by the type's own. The
  asset's edit form and page show its product type's fields.
- Values are read for the type the form showed; when the asset's product is of another type,
  only the fields for every asset are taken, so a mandatory field of another type never
  blocks, and stored values are kept.
- Not done: sub-types inheriting their parent type's fields (our product types are not a tree).

## Phase 95 — Routing mail by the address it was sent to
- A request raised by email keeps the addresses the email was sent to and copied to, shown on
  the request as "Emailed to" and "Email copied to".
- Conditions gain "To (email address)" and "Cc (email address)", as the reference's business
  rule columns To and Cc: is, is not, is empty, is not empty, ignoring case. So a business rule
  routes mail sent to one support address (an added mail address, or a group's) to its group,
  and SLAs, triggers, auto-assign exclusions, the junk filter, the archive and the request
  list's conditions can use them too.
- Requests typed in, or raised before this phase, have no addresses.

## Phase 96 — Navigation menu styles
- As the reference's Layout personalization: the console's module menu can be a sidebar
  (icons and labels, as before), a lite sidebar (icons only, each named with a tooltip) or a
  bar along the top, on a charcoal black or polar white background.
- Setup > Appearance sets the organisation's choice; technicians pick their own on My account
  (or follow the organisation) when people may choose their own look. On phones every style
  is the strip along the top.

## Phase 97 — Request details page layout
- Setup > Layouts > Request details page, as the reference's technician layout: the order of
  a request's tabs and which go under a More menu (Conversations and Details stay first and in
  view), the order of the Details tab's blocks (the request itself, problem, changes, projects,
  assets) and of the side panel (properties, associations, the requester's previous requests;
  associations right after properties share its card). By order numbers, not drag and drop.
- "Allow technicians to edit their layout": each technician arranges their own from "Arrange
  this page" on a request, or goes back to the organisation's. Switched off, everyone sees the
  organisation's layout and personal ones are kept for later.
- A tab under More still opens by its link (?tab=), and the More menu then names it.
- The standard layout is the page as before.
- Not done: a requester layout (the portal's request page has only Conversations and
  Approvals) and the order of the properties inside the panel.

## Phase 98 — Date and time format
- Setup > Instance settings > "Date and time format": the reference's list of date and time
  patterns (Oct 25, 2026 11:38 AM; 25-10-2026 11:38:01; 2026-10-25 11:38:01 and others), each
  shown with the current time, or the standard form (25 Oct 2026, 11:38 am).
- Every date and time shown with the shared formatter follows it: pages, the mails sent and
  what the worker writes. Each process keeps the choice in memory and refreshes it on every
  page and worker job; saving applies at once where it is saved. Reports keep their own formats
  (Report settings); date-only labels (calendars, charts) keep theirs.
- Not done: a format per person, and the language.

## Phase 99 — Grouped lists and printed reports
- A list of records can be grouped by one of its data set's fields ("Group the list by"), as
  the reference's grouped reports: a heading with each group's name and count, groups by name
  with records lacking the value last, each newest first. Its CSV leads with the group.
- "Print preview" on every report opens it laid out for paper, as the reference does: the
  desk's logo and name, the report's title, who ran it and when, the period, then its table,
  with a Print button.
- Report settings gain the reference's print options: font size, title on every page (the
  title heads each printed page) and one group per page (each group of a grouped list starts
  a new page).

## Phase 100 — Task layouts
- Setup > Templates > Task layouts, as the reference's Task Layout: named layouts that place
  the task form's fields in up to four titled sections, or leave them out, by section and
  order number (not drag and drop). The additional fields move as one block.
- One layout is the default; until one is saved, the standard arrangement (the forms as they
  were) is the default. Making another layout the default moves it; the default cannot be
  deleted; deleting a layout sends its templates back to the default.
- A task template can name a layout ("Task layout"). A task added from the template (by hand
  or by a custom action) records the template, and its form follows that layout; every other
  request task, and the tasks of problems, changes and releases, use the default. On the add
  form every section after the first stays under "More details".
- A field a layout hides keeps its value when the task is saved: task forms send only the
  fields they show, and saving writes only those.
- Not done: project tasks and standalone tasks keep their own forms; no new fields from the
  layout page; Status and Attachments are not placed on the form.

## Phase 101 — Request form layout
- A request template has a Form layout, as the reference's template form designer (the
  technician view): the form's fields in up to six sections, each with an optional title and
  a left and right column, placed by section, column and order number (not drag and drop).
  Equal order numbers keep the standard order. A section with nothing on the right is one
  wide column. The additional fields move as one block.
- The technicians' new request and edit forms follow the layout of the request's template;
  a template without one (all of them until changed) shows the form as it was. A layout only
  arranges: every field stays on the form, the Hidden and Required columns still decide what
  shows and what must be filled in, and form rules still find the fields they show or hide.
- A layout arranged exactly as the standard form is stored as none; "Back to the standard
  form" clears a saved one. A layout naming unknown fields keeps only the known ones, and
  any field it leaves out is added to the end of the last section, so no field is lost.
- Not done: the requester portal's form is unchanged; no new fields from the designer.

## Phase 102 — Requester view of a template
- A request template has a Requester view, as the reference's template designer: the form
  requesters fill in on the portal. It picks which fields they see (request type, impact,
  impact details, urgency, priority, site, category, sub category, item, emails to notify,
  subject, description, attachments, the additional fields and the service's questions),
  places them in up to six titled sections of two columns by order number, and can leave
  any of the standard ones read-only: the template's default shows and is kept.
- Subject, the additional fields and the service's questions are always on the form (they
  check their own required fields). Request for, the Editor field and the asset a request is
  raised from stay at the top. A template without a requester view shows the portal form
  as it was; "Back to the usual portal form" clears one.
- The portal reads only the fields the requester view lets the requester fill in; anything
  else posted is ignored and the template's default stands. Required (the template's column)
  is checked for those fields only. A field the template hides stays hidden on the portal
  too and keeps its default even if a value is posted, unless a form rule shows it. This
  changes the usual portal form too: a template that hides Description for technicians now
  hides it from requesters (no template shown to requesters did, 2026-10-25).
- A template's default sub category or item that does not belong to the category the
  requester picked is dropped rather than refused, since the requester cannot change it.
- The portal page is sent only the lists its fields need; technicians, groups, statuses and
  SLAs never reach a requester's browser.
- Not done: status, mode, level, group, technician, SLA and assets are not offered to
  requesters; drag and drop; the portal's request page still shows its own set of fields.

## Phase 103 — Requester layout of the request page
- Setup > Layouts > Request details page has a Requester layout, as the reference's: the
  properties requesters see in the side panel of a request on the portal, ticked from a list
  (request ID, status, request type, technician, requester, dates, approval status,
  attachments, priority, group, site, category, sub category, item, impact, urgency, level,
  mode, SLA, due dates, created by, department, template, editor), at most 20, ordered by
  place numbers. The standard layout is the panel as it was.
- A Requester details card can be switched on and placed before or after the properties. It
  shows the requester's name and department; email, phone and job title only on the viewer's
  own requests, since colleagues in the department can open each other's requests.
- Requester and Approval status show where they apply, whatever the layout: Requester on a
  request raised for someone else, Approval status on the viewer's own request when the
  portal shows approvals and the request has them.
- Saved as a setting of its own; the technicians' layout and personal-layout switch are not
  touched. The page loads only the names it shows.
- Not done: tab order and Details blocks for requesters (the portal page has Conversations
  and Approvals only); additional fields as properties; drag and drop.

## Phase 104 — A person's own date and time format
- My account has "My date and time format", as the reference's Personalize: the same list of
  patterns as Instance settings, each shown with the current time, or the organisation's
  format (the default). Technicians and requesters both have it.
- Every page a person opens shows dates and times in their format; everyone else's pages,
  the mails sent and what the worker writes keep the organisation's. The format is held per
  request (set when the session is read), so people on different formats never see each
  other's.
- Not done: a time zone per person (date and time fields in forms are shown and read in the
  organisation's zone), the language, and the reference's separate date-only format.

## Phase 105 — Drag and drop in the layout designers
- The layout designers put their rows in order by dragging a row's handle, or with the up and
  down arrow keys on it, as the reference's designers are dragged: a template's form layout
  and requester view, task layouts, the request details page (tabs, Details blocks, side
  panel) and the requester layout (properties, cards). The rows are listed in the layout's
  order.
- After a move every row's order number is renumbered from the top, so the numbers still say
  what is saved and can still be typed (touch devices, or to place several at once).
- A dropped row takes the section and column of the row it lands by (the one above it, or
  below at the top), when that is one of its choices, so what is saved is what is shown.
  Fixed rows (Title, Conversations, Details) do not move and nothing goes above them. A
  screen reader hears where the row went.
- Not done: the reference's canvas (dragging into empty sections or between columns side by
  side); dragging on touch screens.

## Phase 106 — Properties in the request page's side panel
- The request details page layout (Setup, and a technician's own) picks the properties in the
  side panel's Properties card and their order, as the reference's Manage Fields: today's
  rows (request ID, status, life cycle, priority, technician, group and site, tasks,
  checklists, reminders, approval status, attachments, due by, SLA, response and resolution
  due, paused since, resolved, closed) and request type, category, sub category, item,
  impact, urgency, level, mode, created on, created by, department and template. Ticked and
  dragged (or numbered) on the layout page.
- Status, Priority, Technician and Group stay editable in place wherever they are put (when
  spot edit is on); a property left out is not sent, so saving never clears it. Paused
  since, Resolved and Closed show only when they apply.
- A layout saved before this shows today's properties.
- Additional fields as properties came in Phase 107, the reference's limit of 20 in Phase 138.

## Phase 107 — Additional fields as panel properties
- Both side panel layouts offer the additional fields as properties, as the reference's
  Manage Fields lists them: the technicians' panel (Setup and a technician's own layout) any
  active field, the requester layout only active fields shown in the portal, within its
  twenty.
- A property shows the field's value as the Details tab does, or a dash when empty. A field
  that is switched off later, or taken out of the portal, stops showing at once; the layout
  keeps it, and the layout page lists it again if it comes back.

## Phase 108 — Standalone activities follow the task layout
- The new and edit forms of standalone activities (Activities) are drawn from the default
  task layout, as request, problem, change and release tasks are: its sections, titles and
  field order, and the fields it leaves out. Status stays after the fields on the edit form.
- Saving reads only the fields the form showed, so a field the layout hides keeps its value.
  Someone who may edit an activity sees only the form, so a hidden field's value is not on
  the page until the layout shows it again.
- Not done: project tasks keep their own form (milestone, done %, hours); activities have no
  additional fields, so the additional fields block shows nothing for them.

## Phase 109 — Requester layout: tabs and Details blocks
- The requester layout (Setup > Layouts > Request details page) orders the tabs of a request
  on the portal, as the reference's Tab Order: Conversations always first; Details and
  Resolution when ticked; Approvals where the requester may see approvals and the request has
  them. The standard layout is today's page (Conversations and Approvals).
- The Details tab shows the reference's Details Order blocks, in the layout's order: the
  request properties (the panel's, as a grid), the description, the resource details of a
  service request and the additional fields shown in the portal.
- The Resolution tab shows the resolution once the request is resolved or completed (until
  then it may be a technician's draft), else "No resolution yet."
- Not done: Tasks, Checklists, Reminders, Announcements and History tabs for requesters; the
  help card.

## Phase 110 — Survey translations and preview
- Setup > Survey translations lists the survey's translations, one per language, with who
  created and last updated each and when; each can be enabled, disabled or deleted. The form
  has a box for each active question, each satisfaction level and each page message (heading,
  welcome, comment box, Yes, No, send button, thanks, and the messages for missing answers, an
  answered survey, an expired link and a link that is not valid), with the default text beside
  it. A blank box shows the default text.
- Level translations are kept by the level's default name, so moving a level keeps its
  translation, even while the form is open; a renamed or new level shows its default name
  until translated again. Saving keeps the texts of questions that are inactive at the time.
- The survey page shows the language picked on the page, else the first of the browser's
  languages that an enabled translation has (an English preference keeps the default texts).
  Links at the top switch languages. Arabic and Hebrew read right to left.
- Answers are always stored with the default question texts and level names, so results,
  scores and reports are the same whatever language the survey was answered in.
- Setup > Survey preview shows the survey read-only, in the default texts or any translation,
  a disabled one too, so it can be checked before it is enabled.
- Not done: a personal language (it would come before the browser's); the survey email in
  the requester's language.

## Phase 111 — Requester layout: every tab, and More
- The requester layout offers the reference's nine tabs in its order: Conversations (always
  first), Details, Tasks, Checklists, Resolution, Reminders, Approvals, Announcements and
  History. A ticked tab shows; any but Conversations can be put under a More menu.
- Approvals shows where requesters see approvals and the request has them; Reminders on the
  requester's own requests when the portal allows reminders (the tab and the actions menu
  share the same form and list).
- Tasks: each task's title, status, owner, scheduled start and end and how far done; no
  descriptions, costs, estimates or additional fields. Checklists: each checklist's items and
  whether they are done, read-only.
- Announcements: those made from the request that the requester may read on the portal and
  that are running now, each linking to its portal page.
- History: an allow-list of events (raised, updates, replies, the requester's messages, asking
  to cancel and the answer, the editor's events, resource details, and approval events where
  requesters see approvals). An update shows only changes to the subject, the description and
  the properties the requester layout shows; status names read as on the portal ("Waiting"),
  Resolved as itself.
  Notes, time spent, automation, SLA escalations, links, the resolution, closure details and
  the like never show; an update with nothing left to show is left out.
- Not done: requesters do not act on tasks or checklists from these tabs. History keeps the
  status names recorded at the time, so a status renamed since shows its old name as it was.

## Phase 112 — Task layouts: copies, and project tasks
- Setup > Task layouts has "Copy a layout": the source (the standard arrangement while no
  default is saved, else any saved layout) and a name. A blank name gives "<source> copy",
  numbered when that is taken. The copy keeps the sections, fields and comments and is never
  the default. "Copy" goes back to the list; "Copy and edit" opens the copy.
- Project task forms (the project's Tasks tab and a task's own page) follow the default task
  layout, as every other task form does. The project task's own fields stand in: Due is its
  due date, Scheduled start its start date, % completed its progress ("Done (%)"), Estimated
  effort its estimate in hours; Milestone always follows the Title; Scheduled end is not
  shown (a project task has none). The add form folds the later sections under "More
  details".
- Saving a project task from a form that hides a field keeps that field's value: the edit
  starts from the task as it is and takes only what the form sent. A new task without a
  progress field starts at 0%.
- Not done: a layout per project task (they have no template). Additional fields on project
  tasks came in Phase 124, new fields from the layout page in Phase 117.

## Phase 113 — Requester view: status, mode, level, group, technician and assets
- A template's Requester view (Setup > Templates) also offers Status, Mode, Level, Group,
  Technician and Assets, as the reference's Requester View does. Each but Assets can be left
  read-only (the template's default shows and anything posted for it is ignored).
- The portal form offers the open statuses only (never a completed one), and sends the
  status, group and technician lists to the browser only when the view shows them. The Assets
  field lists the requester's own assets (those in their name); each picked one is checked to
  be theirs before it is linked, as a request raised from an asset already was.
- What a requester fills in is taken as on the technicians' form: a group or technician they
  pick stays, a category's default group or technician fills only what is empty, template
  approvals and an editor still set the status they need. The service checks what was posted,
  since the browser's lists are no guard: each id must be an active row, a status an open one,
  a technician an active technician of the group when one is set; otherwise the field is
  refused. A read-only field's list holds only the template's default, and only the shown
  fields' defaults go to the browser.
- Not done: the SLA and the date fields (Created, Due by, Responded, Completed) for
  requesters; the reference's "New" tab that adds fields from the designer.

## Phase 114 — Form layouts place additional fields one by one
- A template's form layout (the technicians' form) and its requester view (the portal form)
  list each active additional field as a designer row of its own ("<label> (additional
  field)"; the requester view lists those shown in the portal). Placed in a section, the
  field sits there like any other; "With the additional fields" (the default) leaves it in
  the Additional fields block, which shows the ones not placed on their own.
- A placed field keeps everything it had: its required mark and template overrides, the
  form rules that show or hide it, its value when a request is edited. A field that is
  switched off later is dropped before the sections are drawn, so no empty section or column
  shows. The form, a client component, gets only what its inputs need of each field.
- Stored as "cf.<key>" items among the layout's fields, so an old layout reads as before.
- Not done: service questions move as a block (task layouts place their additional fields
  one by one since Phase 115).

## Phase 115 — Task layouts place additional fields one by one
- A task layout (Setup > Task layouts) lists each additional field of tasks as a row of its
  own ("<label> (additional field)"). Placed in a section it sits there like any other field;
  "With the additional fields" (the default) leaves it in the block, which shows the ones not
  placed on their own. Stored as "cf.<key>" among the layout's fields.
- Every task form that follows a layout shows a placed field where the layout puts it, with
  its required mark and help, and saves its value as before (the form marks that it showed
  additional fields, as the block does). Standalone activities and project tasks have no
  additional fields, so a placed field is simply not drawn there.

## Phase 116 — Requester view: Request for and the Editor field placed like any field
- A template's requester view lists "Request for" and "Editor" as rows of their own, as the
  reference's Requester Details section does. Both are pinned: they cannot be left out, only
  moved to another section, column or place. Request for shows where the portal allows raising
  for others; the Editor field where the template has it (required when it says so).
- The usual portal form keeps them at the top, and a requester view saved before they could be
  placed shows them at the top too. An asset the request is raised from is named where the
  Assets field sits, or at the top when the view has no Assets field (the hidden asset id
  travels with it either way).

## Phase 117 — New additional fields from the designers
- Under a template's designers and under a task layout's fields, "New additional field" makes
  a field without leaving the page, as the reference's "New" tab does: a label, a type (single
  line, multi line, number, date, pick list, multi-select, checkbox), the options of a pick
  list one per line, and for request fields whether requesters see it. The key comes from the
  label, numbered when taken.
- The field is created in Setup > Additional fields (a request field) or as a task field, the
  page reloads and the field is listed as a designer row to place; unsaved layout changes are
  lost, as the card says. A pick list without options, or a blank label, is refused.

## Phase 118 — Mails to one person in their own date and time format
- A mail sent to one person alone shows its dates in that person's own format (My account),
  else the organisation's: personal reminders ("Set for", "Due"), and the task start and end
  reminders sent to a task's owner. A format no longer offered falls back to the organisation's.
- Mails to several people (request notifications, announcements, downtimes, scheduled reports)
  keep the organisation's format, since one mail goes to all of them.

## Phase 119 — A person's own time zone
- My account offers "My time zone" (any zone the runtime knows, or the organisation's). On
  that person's pages every date and time shows in their zone, and the date-and-time fields
  they fill in (reminders, leave, announcements, task schedules, change and release plans,
  CI downtimes, problem due dates, delegations) are read in it; the mails sent to them alone
  show their zone too.
- Server actions parse with the zone of the signed-in person they load, not the request's
  render cache, so a value typed in one zone is never read in another.
- Working hours, SLAs, week and day boundaries, schedules and calendars keep the organisation's
  or the site's zone, as the reference's business logic does; mails to several people keep the
  organisation's zone. `User.timeZone` (migration phase119_personal_time_zone).

## Phase 120 — The request's dates on the form
- The technicians' form layout offers the request's five date fields, as the reference's
  designer does: Created date, Due by date and Response due date to set by hand, Responded
  time and Completed time only shown. The standard form has them in a section of their own
  after the subject, description and attachments; a layout stored earlier gets them at its end.
- They show on the edit form only (a new request has no dates), as date-and-time fields in
  the viewer's zone (Phase 119); one posted back as it was shown stays as it was. A typed due
  date wins over the SLA's computed one and clears the overdue flag; a stopped clock keeps the
  time left to it. The history records "Due by", "Response due by" and "Created date".
- Not done: the reference's requester view offers the same fields for the requester's edit
  form, which the portal does not have.

## Phase 121 — Mails to several people, each in their own format and zone
- A mail to several people goes out once per date format and time zone among its readers
  (My account): the addresses are grouped by what their people chose, each copy is rendered
  for its group, and people who chose nothing share the organisation's copy with any
  addresses of nobody known. The cc and bcc ride with that first copy only
  (`src/lib/mail/personal.ts`: `groupByPersonal`, `enqueueEmailFor`).
- Rendered this way: request notifications (the due date, in the person's zone, else the
  site's), the generic event mails (CI downtimes), record announcements and a request
  forwarded by mail; a scheduled report, sent to one person, follows them too.
- Not done: no language choice; a copy's HTML and subject are the same words for everyone.

## Phase 122 — Requesters edit on the requester view
- "Edit" on a requester's own open request (when Portal settings allow it for its kind) opens
  `/portal/requests/<n>/edit`: the template's requester view, as the reference's requester
  edit form. The fields the view lets the requester change are read, a read-only field shows
  the request's own value and keeps it, additional fields shown in the portal are edited,
  and the request's dates (Created, Due by, Response due, Responded, Completed) only show.
- The requester view offers those five date fields like any other; the usual portal form has
  them in a section of their own, which the new-request form skips.
- The edit is held to the view as a new request is: a hidden field keeps its value, choices are
  checked (an active row, an open status, a technician of the group), required fields and form
  rules apply; the history notes "Edited by the requester".
- Service questions and attachments joined the edit form in Phase 126.

## Phase 123 — The Downtimes tab's period and Downtime Summary
- A CI's Downtimes tab shows a period, as the reference's time filter: last 7, 30 or 90 days
  (back from now), last week (starting on the instance's day), last month, quarter or year,
  all, or a custom range of dates in the viewer's zone. Only the downtimes that touch it are
  listed and counted in the views, by their actual times once known, else the planned ones;
  a change's planned downtime follows the same rule.
- "Downtime summary" adds the period up: total time, uptime and downtime as bars with their
  share and length. The time down is the union of the downtimes' windows clipped to the
  period, so an hour two downtimes share counts once; "All" runs from the earliest downtime,
  and a period that runs on into the future stops now (`src/lib/cmdb/downtime-summary.ts`).

## Phase 124 — Additional fields on project tasks
- A project task's form (the project's Tasks tab and the task's own page) shows the task
  module's additional fields as any task form does: placed by the default task layout on
  their own, the rest in the Additional fields block. What is typed there is saved with the
  task (required ones checked), and a form that did not show them (a layout that hides them)
  keeps what the task had; `ProjectTask.customFields` already held them.
- Not done: a layout per project task (they have no template).

## Phase 125 — Time sheets exported as PDF
- A project's Time tab and a milestone's Time sheet tab carry "Export as PDF", as the
  reference's do: a print page (`/print/projects/<id>/time-sheet`,
  `/print/projects/<id>/milestones/<m>/time-sheet`) with the same summary per member and the
  totals, headed by the project (and milestone), dated, with a Print button. It opens for the
  people who may see the project or the milestone and sums the same time as the tab: the
  project's sheet all of the project's time, the milestone's the time on the tasks the person
  may see.

## Phase 126 — The requester's edit form: answers and files
- The portal's edit form shows the service's questions with the answers given, to answer
  again (required ones still required, the same checks as on a new request), and the
  attachment box where the requester view places Attachments; files added join the
  request's, which the form names.
- The update records each changed answer in the history under the question's label, and the
  files added under "Attachments"; an edit that changes nothing writes nothing. Files are
  removed from storage when the update is refused.

## Phase 127 — Projects and milestones that started a release
- A release's Associations gain the reference's "Projects that initiated release" and
  "Milestones that initiated release": a Projects section links a project by its number
  (one the person may see), a Milestones section picks a milestone of the linked projects;
  both list owner, status and schedule, unlink, and count in the properties panel.
- The project's Associations tab lists the releases it or its milestones started (read-only:
  the link is made from the release). Linking and unlinking go into the history of both
  records, and the notification rules "Project / Milestone associated with (detached from) a
  release" tell the release engineer and the project's or milestone's owner, nobody of their
  own action. Migration phase127_release_projects: `ReleaseProjectLink`, `ReleaseMilestoneLink`.

## Phase 128 — Requests on a release: started it, or caused by it
- A request's link to a release carries the reference's relation: "Started this release"
  (the default) or "Caused by this release". The release's Requests section attaches a
  request by its number with the relation, lists it and unlinks it; the panel counts the two
  kinds apart, as the reference's "Requests that initiated" and "Requests caused by" rows.
- The request's Associations panel picks the relation when it adds a release and shows it on
  each release listed. Linking the same pair again only changes the relation.
  Migration phase128_release_request_kind: `RequestRelease.kind`.

## Phase 129 — Create a service request from an incident
- An incident's Actions menu has the reference's "Create service request": pick an active
  service template and the new request form opens with it, the incident's requester filled
  in and a note naming the incident. The request created there is linked under the incident
  (or under the incident's parent, as links go), with the comment "Created from this request".
- The form accepts `?from=<id>` only for a request the person may see; the link is made only
  when the request still is.

## Phase 130 — A new release from a request
- A request's Releases row offers "New release started by this request" (the reference's
  "New" on Releases caused by request) to people who may create releases. The new release
  form opens with the request's subject and description, says which request it starts from
  and keeps it when another template is picked; the release created there is linked to the
  request as one the request started, as "Raise a change" and "New problem" already do for
  changes and problems.
- The link is made only for a request the person may still see.

## Phase 131 — When the survey is sent
- The survey settings offer the reference's three schedules: every time a request is
  completed, after every N requests completed across the desk, or after every N requests of
  a requester completed (the only way before, so installations keep it). N is the request
  count for the two counted ones; completed means resolved or closed, cancelled ones aside.
- A request still gets one survey at most, and only while the survey is switched on.
- The reference's survey translations have no survey email, so the survey email stays in the
  default language, as there.

## Phase 132 — A release's downtimes
- A release's Planning has the reference's Downtime list: the release's own downtimes
  (description, type, scheduled start and end, and the CIs involved, picked among the
  release's CIs or none) and, read-only, the downtimes planned in its changes; an Origin
  column says Release or Change. The people who may edit the Planning stage add, change and
  delete them; the history notes it.
- A release's downtime is kept with the CIs' downtimes, so each CI involved lists it on its
  Downtimes tab (origin "Release", linked to the release, without Edit or Delete there), counts
  it in the period and the Downtime summary, and its owner and manager get the usual
  downtime mails. A trashed release's downtimes leave the CIs' tabs and the reminders; deleting
  the release removes them.
- Notification rule "Downtime planned in a change approved in its release": when the release
  moves on from Planning (after the stage's sign-off, where a release role must give one),
  the owner of each of its changes with a planned downtime is told. Since Phase 134 the stage
  cannot be left before its approval levels are approved, so that is the reference's moment.
- The reference form's "Services affected" and "Associated changes" came in Phase 136.
  Migration phase132_release_downtimes: `CiDowntime.releaseId`.

## Phase 133 — Who may play a change or release role
- A change or release role, built-in or custom, has the reference's "Filter users based on
  criteria": departments, sites and organization roles (any of those picked) and VIP users
  only; every criterion set must hold. Ticked off, the criteria go.
- They are checked when someone is newly given the role: the built-in role fields when a
  change or release is created or edited, and the custom roles on the record. Whoever already
  holds the role keeps it, through any other edit. The pickers still list everyone; a person
  outside the criteria is refused with the role's name.
- Not done: the reference's "Login user" and "Request approver" criteria.
  Migration phase133_role_user_filter: `StageRole.userFilter`.

## Phase 134 — Approvals on a release's stages
- Each release stage before Closure has the reference's Approvals: "Add approval level" takes
  a name, a rule (Anyone, Everyone, First response, as on problems) and approvers (active
  technicians), and "Save and send". A stage's levels go out one after another while the
  release is in that stage; levels added to a later stage wait until the release gets there.
- The release cannot move on from a stage while any of its levels waits or was rejected; a
  rejection stops the stage (no new level) until the rejected level is deleted. Sending the
  release back keeps the levels' decisions (the sign-offs it goes back over are cleared).
- Approvers and their delegates decide on the stage card or under My approvals, which counts
  release approvals in its badge. Approvers are emailed when their level is sent; the release
  manager and engineer hear of every decision through the rule "Approval action on a release"
  (off unless switched on, as before). Each step is in
  the release's history. The rule outcome is shared with problem approvals.
- Who adds and deletes levels: the people who may edit that stage (Setup > Release roles), on
  the current stage or a later one; since Phase 135 their role must allow it as well.
  Migration phase134_release_approvals: `ReleaseApprovalLevel`, `ReleaseApproval`.

## Phase 135 — Release roles: who adds and deletes approvals
- A release role has the reference's "Allow to add or edit approvals" and "Allow to delete
  approvals". Someone holding release roles adds approval levels on a stage they edit only
  when one of those roles allows it, and deletes levels likewise; the stage card offers only
  what they may do, and the server checks the same.
- People with full release edit rights, and people holding no role on the release, keep both,
  as they keep editing every stage. The release manager and engineer allow both (set by the
  migration, so nobody loses what Phase 134 gave them); other roles start without. Change
  roles have no such switches (changes have no approval levels).
  Migration phase135_release_role_approvals: `StageRole.addApprovals`, `deleteApprovals`.

## Phase 136 — A release downtime's services and changes
- A release's downtime takes the reference form's last two fields: "Services affected", as
  text (as the release's own field is), and "Associated changes", picked among the release's
  changes the person may see. The Downtime list shows both under the description; an edit
  replaces the changes picked, and a change taken off the release can no longer be picked.
  Migration phase136_release_downtime_changes: `CiDowntime.servicesAffected`, `CiDowntimeChange`.

## Phase 137 — Approvals on a change's stages
- A change's stages get the reference's Approvals, as release stages did in Phase 134: levels
  with a rule and approvers, sent one after another while the change is in that stage (levels
  for a later stage wait until it gets there), holding the stage until approved; a rejection
  stops it until the rejected level is deleted, and sending the change back keeps decisions.
- CAB evaluation keeps CAB voting, so it has no levels, and Close has none. The stages the
  change's workflow skips are not offered.
- Approvers and their delegates decide on the stage card or under My approvals, which counts
  them; approvers are emailed when their level is sent, and each decision is told through
  "Approval action on a change" (as sign-offs and CAB decisions are). The people who may edit
  the stage add and delete levels (change roles have no approval switches here). The stage
  card is shared with releases. Migration phase137_change_approvals: `ChangeApprovalLevel`,
  `ChangeApproval`.

## Phase 138 — At most twenty properties in the technicians' panel
- The technicians' side panel shows at most 20 properties, as the reference's Manage Fields
  allows (the requester layout already had its twenty): the layout page (Setup, and a
  technician's own) says so and refuses more when saving, and a layout saved with more keeps
  its first twenty.

## Phase 139 — A problem's Associations tab
- The problem page gets the reference's Associations tab, which takes the place of the Requests
  tab (old `?tab=requests` links land on it). It lists, in the reference's order:
  - Associated incidents: linked and unlinked by number, as before.
  - Associated changes: attached by number and detached. "New change" opens a blank change form
    that keeps the problem when the template changes, and the change made there is linked to
    the problem.
  - Releases caused by problem (the releases the problem started): attached by number and
    detached. "New release" opens a blank release form, and the release made there is linked
    as one the problem started.
  - Release that initiated problem: one release at most, as the reference's single-choice
    picker. Setting it from the problem replaces the release named before. A release page that
    tries to mark the problem as caused by a second release is refused and pointed to the
    problem, since replacing it there would change another release.
- The person edits the problem and sees the change or release, as on the change and release
  pages. History is written on both records, and the release engineer is told when a link is
  added or taken off.
- The side panel's association counts lead to the tab.

## Phase 140 — Parent and child changes
- Linked changes become the reference's parent and child changes. A change with no links
  offers "Attach parent change" (one change) and "Attach child changes" (one or more numbers at
  once). Both take an optional comment, which goes into the history of both changes.
- A child has one parent, and a change is a parent or a child, never both (one level, as in
  the reference). Once a change has a parent, it shows that one change with Detach and offers
  nothing more. Once it has children, it lists them, each with Detach, and takes more. A link
  that would break these rules is refused with the reason. Either end may detach.
- The record header shows a "Parent change" or "Child change" badge. The side panel count
  reads "Linked parent change", "Linked child changes", or "Linked changes" when there are
  none.
- The side panel also counts projects apart: "Projects caused by change" (projects the change
  started) and "Project that initiated the change".
- Migration phase140_parent_child_changes: a link's from-change is the parent and its
  to-change the child, so links made before keep their direction (the change they were made
  from is the parent). A child linked to more than one change keeps only its earliest link,
  then `ChangeLink.toId` becomes unique. Older chains, if any, are left as they are; new ones
  are refused.

## Phase 141 — Release calendar
- The release list's layout switch gets the reference's calendar (`/releases/calendar`), by
  month (whole weeks from the instance's first day of the week) or by week. Previous and next
  buttons, Today and a month picker move it.
- Each release with a schedule is a bar from its scheduled start to its scheduled end, in the
  viewer's time zone. A release with only one of the two dates is drawn on that day. Bars that
  overlap stack, and a bar running on past the week shows « or ». Hovering or focusing a bar
  shows a card with the template, reference, title, status and stage, schedule, created time
  and type. The bar opens the release.
- Bars take their release type's colour, with grey for releases with no type. A legend of the
  types sits under the calendar. Release types get a colour in Setup, and the four default
  types take the change types' colours (migration phase141_release_type_colors).
- The calendar filters by site and by services affected, which matches the release's text,
  since services affected is free text here. "Reset all filters" clears both.
- On small screens the period's releases show as a list.

## Phase 142 — Change calendar by month and week
- The change calendar becomes the reference's month and week grid, the same as the release
  calendar (Phase 141). The two now share the grid, the navigation and the period rules.
  Earlier `?days=` links still open it, on the current month.
- "Showing" picks the scheduled changes, or the freeze and maintenance windows:
  - Changes are bars in their change type's colour. The hover card shows the template,
    reference, title, status and stage, the start of the description, the schedule, the
    created time, the approval status (CAB's decision, or "Pre-approved" for a standard
    change that skips CAB) and the change type.
  - Windows are red (freeze) or green (maintenance) bars for each time they recur. The card
    says which change types the window applies to, and people who manage Setup can open it.
- Filters: site and services affected, as on the release calendar. "Release schedule" draws the
  releases of the period over the changes, with a dashed border.
- The Approved changes panel lists the approved and pre-approved changes scheduled in a period.
  The periods are the reference's: today, this week, next week, this month, next month, and the
  next 7, 15 or 30 days.
- The change page's Scheduler button opens the calendar on the change's week.

## Phase 143 — Workflow execution view; release Scheduler and Workflow
- Changes and releases get the reference's read-only workflow execution view
  (`/changes/N/workflow`, `/releases/N/workflow`), opened from the Workflow menu. It shows
  Start, then each stage of the record's workflow with its statuses, then End. The current
  stage and status are marked. Releases run the standard stages, as releases have no workflows
  of their own here.
- "Highlight executed path" fades the stages and statuses the record has not been through. The
  path is read back from the record's history: it starts in the first stage on that stage's
  default status, follows each status change, and takes each stage's default status on a move
  or a send-back. Changes made before this phase follow the same history, so their path shows
  too.
- The release page gets the Scheduler and Workflow buttons the change page has. Scheduler
  opens the release calendar on the release's week. Workflow lists the stages, with the current
  one marked, and links to the execution view.
- The reference's drag-and-drop workflow designer is still not built (see the audit).

## Phase 144 — Actions on the solution list
- The solution list gets the reference's row checkboxes and toolbar actions on the selected
  solutions:
  - Share: the technician groups that see them (none ticked: all technicians).
  - Approve actions: Approve, or Reject with a reason, for those waiting for approval.
  - Move: to a topic, or out of any topic.
  - Delete: to the trash. In the trash view, Restore.
- Each solution is checked as on its own page. Share and Move need the right to edit it (an
  author may edit their own until it is published). Approve and Reject need the approve
  permission, and Delete and Restore the delete permission. The person must be able to see the
  solution. Those that cannot be changed are skipped and counted.
- Share and Move apply at once, like the reference, also on published solutions: sharing and
  the topic only file the article, so they are not sent for approval. A proposal waiting for
  approval moves with its article. Both write a history entry, and neither touches a solution
  in the trash.
- Each row shows who the solution is shared with ("Shared to").
- On every list with actions on selected rows, a toolbar menu (Share, Assign and the like)
  closes once its action is done. The solution list's menus open one at a time.

## Phase 145 — Project Gantt chart
- The project list has a Gantt view (/projects/gantt), the reference's Project Gantt Chart: every
  project of the view is a row that opens to its milestones, and each milestone to its tasks.
  Tasks outside a milestone sit under the project. Columns: Title, Start date, Duration. Expand
  all and Collapse all open or close every row.
- Bars: projects in green with their % done (the manager's own figure, else the tasks'
  progress), milestones in orange with theirs, tasks in blue. A row with a missing start or end
  says "Not scheduled". Hovering or focusing a bar shows its card: status, priority, scheduled
  and actual dates, owner and % done; the bar opens the record.
- The toolbar picks the projects shown (all, open, mine, closed), the projects and milestones to
  narrow to, and the tasks: all, overdue, pending or completed.
- Time settings: the chart follows scheduled time, actual time or both (two bars per row,
  actual below and lighter); a date range; zoom by day, week or month (the reference also has
  hours and years); "Exclude holidays and weekends" leaves those days out of the timeline, as in
  the reference, using the default holiday list. Duration stays in calendar days, from the
  earliest start to the latest end. Weekends are shaded by day.
- The settings live in the address (the reference keeps them per person).
- Each row's gear menu adds under it or edits it: a project adds a milestone or a task or is
  edited, a milestone adds a task or is edited, a task is edited. Deleting stays on the record.
- Who sees what: the projects of the list's scope, and inside each the milestones and tasks the
  person's project role shows them (a team leader their own milestones and their tasks, a
  member limited to tasks only their own), as on the project. A task of theirs under a
  milestone they are not shown hangs under the project. At most 100 projects are drawn; the
  page says when there are more.
- The chart opens scrolled to today's line, as the reference does. A range longer than the zoom
  draws (400 days by day, about three years by week, ten by month) keeps today in view unless a
  start date was typed, and says how many earlier and later days are left out.
- Scheduled dates are calendar days as the project pages show them; actual dates are moments,
  read in the person's time zone, as is today's line.

## Phase 146 — Delete, import and feeds on the project list
- Rows of the project list can be ticked (one at a time or all) for Delete, as in the reference.
  Delete with nothing ticked says to select a project; otherwise it asks first, then deletes
  each selected project the person may delete (as on the project) and counts the others. Any
  list's bulk actions now ask their question only when something is ticked.
- Import projects (for those who manage data) opens the import wizard on its new Projects
  module, as the reference's Import Project(s) opens Setup > Import Data. The columns are the
  reference's: Project ID, Title, Description, Project Code, Project Requester, Owner, Priority,
  Status, Project Type, Scheduled Start / End Time, Actual Start / End Time, Estimated Hours,
  Estimated Cost, Projected End Time, Percentage Completion, Site, Department, Project Template.
  Its column names are read as the reference writes them; its sample's people, types and
  Project IDs are its own, so that file only fits a desk that has them.
  - A row whose Project ID is an existing project's number (with or without its prefix)
    updates it, changing only the cells filled in; any other row adds a project with the next
    number. The owner must be a technician and becomes the project manager; with no owner the
    importer is. People are matched by email or name, statuses, priorities, types, sites,
    departments and templates by name ("Onhold" finds "On hold"); "N/A" and "-" are empty.
  - Scheduled and projected dates are calendar days; actual dates are moments in the desk's
    time zone. Actual hours and cost (from the work logged), Created By, Created Time and
    Deleted Time are not read. Each row is checked first and nothing is written unless all are
    fine; the history of each project says which file it came from.
  - The reference's import modes (update only, delete and add, ignore duplicates) and its xls,
    xlsx and Microsoft Project files are not offered: CSV, added or updated.
- Project feeds opens a panel of the latest 50 happenings across the projects the person may
  see (the projects' and milestones' history): what happened, its detail, the project (or
  milestone) linked, and who did it when. A search narrows it to projects by title or number.
  In a project where the person's role shows only some milestones or tasks, entries about
  milestones and tasks are left out. Project comments are not in the feed (they keep no
  history here); the reference lists comments added and deleted.

## Phase 147 — A project's own schedule and closure rules
- Each project has a Settings tab, as in the reference, with nine switches (all off for a new
  project; a copy keeps them). Anyone who may edit the project turns them on or off; each change
  is in the project's history ("Settings changed") and its feed. The rules are applied by the
  project, milestone and task saves, not by the forms.
- Schedule settings:
  - Strict project management: milestones and tasks need both a scheduled start and end, inside
    the project's schedule (compared by day). It cannot be turned on while the project has no
    schedule or anything lies outside it or misses a date (the reference refuses it the same
    way); while on, the project keeps a start and end and cannot shrink past its milestones and
    tasks.
  - Auto-schedule child entities: a new scheduled start of the project moves its milestones and
    tasks by as much (each task once); a new start of a milestone moves its tasks. With Strict
    on, a move that would take tasks outside the project is refused and nothing moves. Moved
    items send no notices.
  - Aggregate estimated effort: a milestone's estimated hours are the sum of its tasks', the
    project's the sum of all its tasks' (none given: empty), worked out when it is turned on and
    after every task or milestone save and task deletion. The project and milestone forms show
    the field read-only with a note, as the reference greys it out.
- Closure settings ("closing" is a completed status other than Canceled):
  - Restrict operations on a completed entity: a completed project or milestone, or a task at
    100 %, or anything under a completed project or milestone, takes only a status (for tasks,
    progress) change; nothing new is added under a completed project or milestone. Deleting,
    comments, members and time logging are not restricted (the reference still offers Delete).
  - Auto-close child entities: closing a project closes its open milestones (the Closed status)
    and tasks (100 %); closing a milestone completes its open tasks. Each gets the closing moment
    as its actual end where it had none (its actual start, if that is later). They are written
    directly: no notices, no task closure rules, no actual time of their own.
  - Prevent closure with open child entities: a project cannot close while a milestone or task
    is open, nor a milestone while one of its tasks is. Turning it on turns auto-close off and
    the other way round, after a question, as in the reference.
  - Calculate actual time from child entities: on closing, a project takes the earliest actual
    start and latest actual end of its milestones and tasks, a milestone those of its tasks and
    its actual hours from the time logged on them. The project's actual hours stay the time
    logged on it. Auto-close runs first, so closed children count.
  - Calculate actual cost on closure: on closing, the project's actual cost becomes its tasks'
    additional cost plus the cost of the time logged on it, kept on the project (shown in place
    of the cost logged) until the next closing works it out again.
  - Clear actual end time on re-open: reopening a project, milestone or task clears its actual
    end. Otherwise a reopened project keeps its actual end, as in the reference (until now it
    was always cleared); closing again sets a new one. The details page and the Gantt chart's
    actual bars show the kept end.
- With Restrict on, a completed item is reopened from its edit form, saved as shown. To make
  that work, field history now compares a stored decimal (estimated cost) by value: before, a
  project with a cost logged an "Estimated cost" change on every save.
- Projects updated by the import wizard (Phase 146) are written as imported: the rules above
  do not check them.

## Phase 148 — A project's Summary tab and side panel
- A project opens on its Plan tab as before; a Summary tab comes first, as in the reference,
  with six cards: tasks and milestones by due date (on track, overdue), tasks and milestones
  completed (on time, late), tasks by status and milestones by status. They count what the
  person sees of the project (a role limited to its own milestones or tasks counts those).
  - Overdue: open, and the day of its scheduled end has passed (due today is on track; no end
    counts as on track). Late: completed after the day it was due, the actual end read in the
    viewer's time zone. Completing a task or closing a milestone now records its actual end
    (now, or its actual start if later) unless one was given, as the reference's closed items
    all carry one; items completed earlier without one count as on time.
  - The reference draws pies; each card here is one split bar with a legend naming every part
    with its count and share, as the dashboard widgets do (the dataviz rules: a two-part whole
    reads better as a bar, and colour never stands alone). On track and on time are green,
    overdue red, late orange; task statuses take the first categorical colours; milestones wear
    their project status's colour.
- The side panel gains a Progress card under Properties: due date (the scheduled end), the days
  ahead of it or late past it while the project is open, milestones and tasks completed out of
  all with their share; My tasks (the person's own tasks in the project: total, pending,
  completed); and the association counts (requests, the change that started it, changes it
  caused, releases it started, releases its milestones started), each linking to the
  Associations tab.

## Phase 149 — A project's tasks as a board
- The project's Tasks tab switches between List and Board, as the reference opens a Kanban of
  the project's tasks. The board takes the reference's settings (kept in the address):
  - View: all tasks, my tasks, my pending tasks, my completed tasks, or one milestone's tasks.
  - Group by: priority (the default; Unassigned first, then the active priorities in order,
    with their colour), status (Open, In progress, Completed) or owner (Unassigned, then the
    project's members). A task whose priority is no longer active, or whose owner left the
    project, shows in a column of its own ("High (inactive)", "Ravi (not a member)") that is
    not offered as a place to move to. Overdue on a card is counted as on the Summary tab.
  - Sort by task order (the default), title, scheduled start or end, % completed, actual start
    or end, additional cost, created date, owner or priority, ascending or descending; empty
    values go last.
- A card names its milestone, title (to the task's page), status, scheduled end (marked when
  overdue), progress and owner. Those who may edit tasks move a card with its "Move to" choice,
  as on the other boards (no dragging; it works from the keyboard): moving sets the priority,
  the owner, or the progress (Open 0 %, Completed 100 %, In progress keeps a progress between,
  else 1 %, since a project task's status follows its progress). The move goes through the
  task's own save: the project's rules (Phase 147), closure rules, history and notices apply.
  A move to an inactive priority or to someone outside the project is refused, and a role that
  sees only its own tasks cannot hand a card to someone else.
- It shows what the person sees of the project. The reference's display density and its
  column filters are not offered.

## Phase 150 — A project's resource timeline
- The project's Resources tab opens with the reference's Resource Management: a row per
  project member (then anyone else owning a task here, as "(not a member)"), each with the
  open tasks they own as bars on a timeline. Completed and canceled tasks take no time, as in
  the reference. The settings are kept in the address:
  - Zoom: Hours (one day by the hour; the default), Days (seven days), Weeks (the four weeks
    from the start of the week, as the instance's first weekday sets it) or Months (two months
    by the day), from a chosen day or today; the arrows move a whole window.
  - Bar colour: priority (the priority's own colour, "Not assigned" grey), status, task type
    (the five categorical colours in the types' order, the rest as "Other task types") or none.
    Bar text keeps the ink colour; the colour is on the bar.
  - Project members: up to ten, else everyone. Unassigned adds a row of the tasks without an
    owner, headed by their count. Unscheduled lists each row's tasks that lack a scheduled start
    or a later scheduled end (the reference's demo had none to show).
- Working time is the project site's calendar (its operational hours, special days and
  holidays), else the desk's default one, as the SLA clock uses. A row shows "Load – used/
  available h" for the window. Each day (Days) or week (Weeks) has a flag with the time left
  free, or the time over when a person's tasks overlap beyond the working time; a fully used
  day has none. The reference's demo gives the oracle the tests use: a task from Tuesday 11:20
  to Thursday 11:20 on 09:00–18:00 days is 18 of 45 hours, leaving 2h 20m and 6h 40m free.
- The cells are shaded as working time, non-working hours, weekends and holidays, with a legend
  of the flags, the shading and the bar colours. A bar is cut at the window's edge (marked ‹ or
  ›), opens the task, and its tooltip names the status, priority, scheduled and actual times,
  owner and milestone. The old per-person table follows as "Open work by person".
- It counts only what the person sees of the project: a role limited to its own tasks sees
  only their load. The reference's drag-and-drop rescheduling is not offered.

## Phase 151 — The Activities queue
- Activities becomes the reference's queue of a technician's work: the requests they are the
  technician of and the tasks they own (on requests, problems, changes, releases, projects and
  standalone activities), in one list. Its views are the reference's: My Pending Activities (the
  default), All My Activities, My Group Pending Activities (pending work of the person's
  technician groups, whoever has it) and My Pending & Group Unassigned (theirs, and their groups'
  pending work nobody has); All Pending Activities is ours, everything pending they may see.
  Pending means a request in an in-progress status, or a task open, in progress or on hold.
  Earlier links (`?view=mine-any`) still open.
- Showing: all activities, only requests or only tasks. The time filter is on the time each was
  created, with the reference's eleven choices (last 30 days by default; last 24 hours, this or
  last week, month, quarter or year, the last 90 or 365 days); weeks start on the instance's
  first weekday and days follow the person's time zone. The reference's tooltips on 3 November
  2026 are the tests' oracle (last 30 days is 4 October to 3 November).
- The list shows each activity with its reference (requests), who created it ("System" for a
  task with no creator), when, the task's Associated Module (Request, Problem, Change, Release,
  Milestone, Project or General), its status and priority, and the record a task belongs to; the
  Due By column shows the date as a small calendar leaf with the weekday and time (on the 24-hour
  clock when the date format chosen uses one), red when late (a request by its SLA, paused
  clocks included).
- The board groups the same activities by status, priority, owner or module. Status columns are
  every status the shown kinds can take, by name; a completed task sits under Closed, as in the
  reference, while its card keeps "Completed". Cards carry the reference's heading ("Incident
  Request ID: INC-33", "Milestone Task"), the creator and time, priority and owner, and more in
  the Comfort density. Both layouts sort by any of the reference's twelve columns, either way.
- Each kind of record keeps its own module's scoping; archived and deleted requests are left
  out. Each kind shows its newest 500 in the period, and the page says when one was cut. The
  reference's drag-and-drop between columns, its Manage Status pinning and its list column
  chooser are not offered: moving a request card would change its status outside the request's
  life cycle and closure rules. (All three came in Phase 156, each move through the record's own
  checks.)

## Phase 152 — Maintenance as the reference lists and shows it
- Each maintenance schedule has an ID numbered per kind, as the reference's: RQM- for requests,
  CHM- for changes and TKM- for tasks (read from the reference by making a task maintenance and
  deleting it again). Existing schedules are numbered in the order they were made; a schedule
  moved to another kind takes the next number of that kind.
- Every run is logged: when, whether scheduled or by Generate now, and the record it raised or
  why it raised nothing. A schedule whose last run raised nothing shows as Failed until a run
  succeeds or the schedule is saved again. Earlier runs are taken from the schedules' history
  when the migration runs: requests and changes by their number, a task by its title among the
  activities made within two minutes of the run; a task that cannot be matched keeps its run
  without a link.
- States, one per schedule: Suspended (turned off), Failed, Completed (no run left), Active.
  Suspend and Activate turn a schedule off and on from the list or the record; activating works
  out the next run from now, so a run missed while suspended does not fire at once.
- The list follows the reference: one module at a time (Requests, Changes, Tasks), filtered by
  state, by site (the site a request schedule sets, else its group's) and, for requests, by
  incident or service. Its columns are the reference's for each module (ID, subject, created
  time, schedule type, next schedule and state; change owner, priority and change type for
  changes; priority, owner and group for tasks). Each row has a menu (Edit, Suspend or
  Activate, Delete) and a Generate now button; ticked rows are deleted together. The calendar
  layout is unchanged.
- The record has the reference's tabs: Details (the schedule's form for those who may change
  it, its fields for the others), Generated Requests, Changes or Tasks, and History. The
  generated records show their ID, subject, requester, technician or owner, due date, status
  and creation, filtered by All, Today, the last 7 or 30 days, this month or last month; each is
  shown only to those who may see it in its own module, and the rest are counted. Beside it, a
  month calendar marks the days a record was raised and the runs still to come, in the viewer's
  time zone, with the schedule's frequency, next schedule, last run and run count.
- Not built: the reference's Template View and column chooser on the list, row colours, the
  custom date range on the Generated tab, the Yearly frequency, and the record's Tasks tab
  (tasks added to each request raised). (All built since: Phases 154, 155 and 158.)

## Phase 153 — Draft contracts, the reference's contract views and the trash
- The new contract form has the reference's Save Draft beside the save button. A draft shows a
  DRAFT tag and the Draft status, and triggers nothing: no expiry reminder, no request before
  expiry, no auto-renewal; it cannot be renewed or canceled (delete it instead). Mark as Active
  (on the record) or a plain save of the draft's form makes it an ordinary contract. A draft
  whose end date has already passed is refused until its end date is moved ahead, so its
  renewal and request do not fire the moment it becomes active.
- Statuses read as the reference's: Draft, Yet to be Active, Active, Expired, Canceled; our
  "Ending soon" stays for a contract inside its own reminder period.
- The list has the reference's views, read from its own sample contracts on 4 November 2026:
  All Contracts (the default; contracts since renewed are left out), Open Contracts (active ones
  only), Expired Contracts, All Contracts (Including Renewed), contracts expired in the last 7
  days, expiring in the next 7 or 30 days, Yet To Be Active, Draft and Canceled. Earlier links
  (`current`, `ending`, `ended`) still open. Every view is a database filter, so the list pages
  and counts correctly; contracts are listed newest first with the reference's columns
  (Contract ID, Name, Active From, Active Till or Indefinite, Status, Contract Vendor).
- Ticked contracts are deleted to the trash together. Trashed Contracts (for those who may
  delete contracts, within their own scope) lists them with when each was deleted; Restore puts
  them back and Delete removes them for good. As the reference's trash says, a contract left
  there for 30 days is deleted for good by a daily job; those already in the trash count from
  their last change.
- Not built: the reference's list column chooser.

## Phase 154 — Yearly maintenance, the record's Tasks tab and a custom period
Built from the gaps Phase 152 left; the reference could not be opened this time, so the details
below are ours where the reference was not read.
- Repeats: Yearly (same date) joins Once, Daily, Weekly and Monthly, every 1 to 10 years. A run
  keeps the first run's time in the schedule's zone; a schedule started on 29 February runs in
  leap years only, as a monthly one skips months without its day. The list's Schedule Type and
  the record's Frequency read Yearly; the frequency says "every 2 years" and so on.
- A request maintenance has a Tasks tab: the tasks added to each request it raises, in order
  (up to 20). Each has a title, description, group, owner (an active technician, of the group
  when one is set), priority, task type, estimated effort and a due time counted in hours from
  the run. Tasks are added, edited, moved up or down and removed there, or copied from a task
  template offered for requests (its title, group, priority, type, effort and due time; the
  request's task then keeps the template, for its task layout). Adding, changing and removing a
  task are on the schedule's History.
- Each request raised gets the tasks through the normal task service, so owners are told and
  the request's history lists them. An owner no longer active is left out and the task goes to
  its group; a task that still cannot be added is noted on the schedule's History, and the
  request stands. A schedule moved from requests to changes or tasks drops its task list.
- The Generated tab has a Custom period with From and To days (the viewer's days, either one
  may be left open; days the wrong way round are swapped). It lives in the address, so it can
  be reloaded and shared.
- Not built: the reference's Template View, column chooser and row colours on the list.
  (The chooser came in Phase 155, the Template View and row colours in Phase 158.)

## Phase 155 — Column chooser on the contract and maintenance lists
Built from the gaps Phases 152 and 153 left; the reference could not be opened this time, so which
extra columns are offered is our choice, from each record's own fields.
- The contract list and each of the maintenance modules have a Columns menu on the toolbar. It
  is open to everyone who can see the list, as it changes only what they see.
- The record's ID and name are always shown. Contracts also offer Owner, Contract Type, Value and
  Created Time. Maintenance also offers Technician (Change Owner on changes, Owner on tasks), Group,
  Priority, Created Time, Last run and Runs, Requester on requests and changes, and Change Type on
  changes; whichever of these a module did not show before starts switched off. A list nobody has
  chosen for looks as it did.
- The choice is the person's own and is kept on their user record, per list, so it stays on every
  view of that list and on later visits; each maintenance module keeps its own. Reset puts one
  list back to its standard columns. Columns keep a fixed order. Trashed Contracts keeps its own
  fixed columns.
- Not built: dragging columns into another order, Template View and row colours on the
  maintenance list, and a chooser on Activities, whose list is one Activity column and Due By.
  (Column order and the Activities chooser came in Phase 156, the Template View and row colours
  in Phase 158.)

## Phase 156 — Moving cards on the Activities board, its columns and the list's details
Seen in the reference on 7 November 2026 (its board, Manage panel and list column chooser were
tried and put back as they were).
- Board cards are dragged to another column, or moved with each card's "Move to" choice (the
  keyboard way). By status a card takes that status; by priority, that priority (Unassigned
  clears it); by owner, that technician (Unassigned clears it). By module nothing moves, and the
  board says so. Each move says what changed ("Status updated to In Progress") or why it could
  not be made, and the card stays where it was.
- Phase 151 left drag out because a move could bypass a request's life cycle and closure rules.
  It cannot: every move goes through the record's own code with the checks its page makes. A
  request needs its edit right, the assign right to change the technician and the close right to
  complete it; the life cycle, the closure rules and the status reason apply as on the request;
  a request with a group goes only to a technician of that group (the reference refuses the
  same). A task needs its record's task rights, and the task closure rules apply.
- A request moved to a status that completes it, or that asks for a reason in the request
  settings, opens that status's dialog first ("Status - Closed"): resolution (used when the
  request has none yet), closure code and comments, the requester's acknowledgement when the
  closure rules ask for it, and the reason. Cancel leaves the request as it was.
- Tasks keep their own five statuses: one moved to a status only requests have (Resolved,
  Pending Verification and the like) is refused, where the reference's shared statuses take it.
  A project task's status follows its % complete, so it moves only to Open (0%) or Closed (100%).
- The columns follow the reference: by priority, Unassigned first and then the priorities by
  name; by owner, Unassigned first and then every active technician by name, empty ones too; by
  module just Requests and Tasks. Priority and owner columns are keyed by id.
- Each person arranges the board's columns, per grouping, kept on their user record: a column is
  pinned from its header or the Manage panel ("Manage Status", "Manage Priority" and so on),
  which also searches, puts the columns in order (drag or the arrow keys) and, for owners,
  removes a column and adds it back (also from the column's own Remove). Pinned columns come
  first and stay in view while the others scroll; an unpinned column keeps its place, as in the
  reference, until "Sort by name" or Reset.
- The list has the reference's column chooser for the details under each activity: Status and
  Priority at first, and Group, Owner/Technician, Scheduled End Time, Scheduled Start Time and
  Site to add, each shown as "Label : value" ("-" when blank), in the order the person puts them.
  The column choosers of contracts and maintenance now keep that order too.
- Not built: the reference's First Call Resolution box and "Schedule status change" in the status
  dialog (requests have neither), the Online Technicians filter when adding an owner column, a
  time filter of the board's own, and a page size and refresh setting for the list.

## Phase 157 — The status dialog's Status Scheduler and First Call Resolution
Seen in the reference on 7 November 2026: its request status dialog ("Status - On Hold") has a
Status Scheduler (Comments, "Schedule status change", To and On), and its closing dialog a First
Call Resolution (FCR) box. Nothing was saved there.
- A request's status change can set a later one: tick "Schedule status change", pick the status
  To and the date and time On (the person's own time zone, in the future). It is offered with
  the status change in the request's properties and in the Activities board's status dialog,
  which now opens for any request status move, as the reference's does.
- A request has one scheduled change at a time; setting another replaces it. It needs the rights
  the change itself needs (the close right for a completing status). The request shows it in a
  band ("Status change scheduled: to On Hold on 8 Nov 2026, 9:00 am (set by ...)") with Cancel
  schedule, and its history records it being set and cancelled.
- The worker makes it within a minute of the time, as the person who set it, so the life cycle,
  the closure rules and the status mails apply as if they had made it then. A change the request
  already has is just cleared; one on a request deleted or archived since is dropped. One the
  request's rules refuse is not made, nor one whose author is no longer active (the system never
  makes it in their place): the band says so and why, the history records it, and it waits to be
  cancelled or set again. The schedule is checked before the status change it comes with is
  saved, so a refused schedule leaves the request as it was.
- Closing a request asks First Call Resolution: in the Close action, in the properties' status
  change (it counts when the new status closes the request) and in the board's closing dialog.
  It is ticked at first when the request was never reopened or reassigned (what was worked out
  before), and the person's answer is what reports count. Bulk close from the list, the portal
  and the system's own closes keep working it out.
- Built in Phase 269: the reference's free "Comments" on a status change beyond the reason that
  the request settings ask for.

## Phase 158 — The maintenance list's Template View and row colours
Seen in the reference on 7 November 2026: its maintenance list's Template View, and its Row Color
Settings menu and editor on each module (a default colour was tried in the editor's preview and
cancelled; nothing was saved there).
- The list has the reference's three layouts: List View, Template View and the calendar. In the
  Template View each schedule takes two lines: its ID and name, then what the module's record
  says first (requests: Created Time and Requester Name; changes: Created Time, Priority and
  Change Type; tasks: Created Time, Priority and Owner), with the fixed columns Schedule Type,
  Next Schedule and Maintenance State (State on changes and tasks). The column chooser is for the
  List View; the Template View keeps its own columns. The layout is in the address and is kept
  when switching modules, filtering and paging. (This is not the requests list's "By template" grouping of Phase 14.)
- Row colours, as the reference's Row Color Settings: a menu on the toolbar with two switches
  (row colours in the list, and in the Template View too, which only turns on while the first is
  on) and a summary of what is set, and an editor with a preview. The rows are coloured by one
  field: requests by Status, Priority, Category or Level; changes by Change Type; tasks by
  Priority. Each value may have its own colour; the default colour goes on every other row. The
  colour fills the background of the columns picked under Applies to (none picked: every column,
  the box and the actions included) at the chosen opacity; the text keeps its colour unless the
  colour is strong (60% or more), when it turns dark or white, whichever reads better.
- A schedule is coloured by the value it sets itself, as its cells show: a status, category or
  level left to its template counts as none and takes the default colour. A value turned off since
  keeps its colour and is offered in the editor marked inactive; one deleted is ignored.
- The colours are each person's own, per module, kept on their user record (our choice: the
  reference does not say). Saving the editor turns row colours on; Reset forgets the module's
  colours. Anyone who can open the list may set them, as they change only what that person sees.
- Not built: the reference's other colour fields on changes (Workflow, Template and Change Risk)
  and tasks (Status and Task Type), which our maintenance schedules do not set; and its separate
  colours for the light and dark display modes (ours show the same in both).

## Phase 159 — Mail servers set in Setup
Asked for to test email-to-request locally. The reference's own page offers its built-in mailbox
with "Deactivate Account" to set up another server (its confirmation was read and answered No);
its admin guide lists IMAP, POP, Exchange Web Services and Microsoft Graph for incoming mail,
SMTP, Exchange Web Services and Graph for outgoing, each with a password or OAuth.
- Setup > Mail server settings has a form for the outgoing (SMTP) and the incoming (IMAP) server:
  server name or IP address, port, security (SSL/TLS, STARTTLS or None), user name and password;
  the outgoing server's email address (the support address mail is sent from; an outgoing server
  may take mail without signing in) and the incoming server's folder. A saved server is used
  instead of the server configuration's (SMTP_* and IMAP_*), which stays as the fallback: "Use
  the server configuration" forgets the saved one and its password. The summary says which one is
  in use ("Saved here" or "Server configuration").
- Test connection on each form signs in with what was typed, saving nothing, and reports why it
  failed; the page-wide Test connection checks the two servers in use. A server that does not
  answer is given up after 15 seconds.
- Passwords are sealed (AES-256-GCM) under SETTINGS_SECRET_KEY, a key kept only in the server
  configuration (32 random bytes as base64); they are never sent to the browser and never shown
  again. Without the key passwords cannot be saved (the page says so; servers can still be tested,
  and an outgoing server without sign-in saved), and the servers warn at start; a key that is not
  32 bytes stops them. If the key changes, saved passwords have to be entered again: the page,
  Test connection and the worker say so, and no queued mail loses a try meanwhile.
- A saved password is kept when its field is left empty only for the same server, port, security
  and user name: changing any of them needs the password typed again, so a saved password is never
  sent to a server someone has just typed in, nor over a less protected connection (for Test
  connection too). Saves are in the audit log with
  whether the password changed, never the password.
- Sending, fetching, the "is it our own mail" checks (the support address and the incoming user
  name are the desk's own: mail from them never becomes a request) and `npm run mail:check` all
  use the servers in use, so a save takes effect at once, without restarting the worker.
- For development, docker-compose.mail.yml runs a local test mail server (GreenMail) and a
  webmail (Roundcube); docs/LOCAL-MAIL.md says how to raise requests by mail with it.
- Not built: POP, Exchange Web Services and Microsoft Graph, OAuth sign-in (Microsoft 365 and
  Google no longer take a password for IMAP), a fetch interval of the admin's choice (mail is read
  every minute), an alternate outgoing server, and the reference's built-in mailbox. (Microsoft
  365 through Graph came in Phase 160.)

## Phase 160 — Microsoft 365 mail through Microsoft Graph
Asked for by the user. The reference's admin guide offers Microsoft Graph for incoming and
outgoing mail, signing in as an app (application access) by default; this follows that.
- Each side of Setup > Mail server settings has a Server type: an SMTP (outgoing) or IMAP
  (incoming) server as in Phase 159, or **Microsoft 365**: the directory (tenant) ID or domain,
  the application (client) ID, the client secret and the mailbox, and for incoming mail the folder
  (Inbox, or a folder's name at the top of the mailbox or inside the Inbox). The desk signs in as
  that app registered in Microsoft Entra (client credentials); no person signs in. Servers saved
  in Phase 159 read back as SMTP and IMAP.
- Sending posts each mail as MIME to the mailbox's sendMail, from the mailbox (kept in its Sent
  Items); Bcc stays in the MIME, as Graph takes the recipients from it. Reading takes the
  folder's unread mail as MIME, oldest first, into the same pipeline as IMAP (attachments,
  threading, loop checks), and marks each read only once it is kept. The mailbox is the desk's own
  address: mail from it never becomes a request.
- Test connection signs the app in (and names Mail.Send when Entra put it in the token; with
  Exchange's RBAC for Applications it is not there and is checked when the first mail goes) and,
  for reading, opens the folder and counts its unread mail. Entra's and Graph's reasons are shown
  as they come (AADSTS codes for a wrong or expired secret; "folder not found").
- The client secret is sealed like a password (SETTINGS_SECRET_KEY) and never shown again. Left
  empty it is kept only for the same tenant, application and mailbox, so it only goes to the app
  it was made for; switching a side between Microsoft 365 and a server never reuses the other's
  password or secret. The secret only ever goes to Microsoft's sign-in address; the addresses can
  be moved (MICROSOFT_LOGIN_URL, MICROSOFT_GRAPH_URL) only in the server configuration, for tests.
- A mail over Graph's 4 MB per request (about 3 MB before encoding) fails at once, with the reason
  in the System log, instead of being retried. When Graph asks to slow down, reading stops and
  the rest waits for the next run. Tokens are kept until a minute before they expire and dropped
  when a side is saved or cleared.
- docs/MICROSOFT-365.md gives the Entra and Exchange steps: register the app, a client secret
  (and its expiry), and the mailbox limited with RBAC for Applications (Application Mail.Send and
  Application Mail.ReadWrite on a scope holding the support mailbox), not tenant-wide Entra grants.
- Tested against a stand-in for Microsoft's sign-in and Graph only; not yet against a real tenant.
- Not built: national clouds (US Government, China), certificate sign-in instead of a secret,
  delegated (a person's) sign-in, mail over 4 MB through Graph's upload sessions, Exchange Web
  Services, and Gmail.

## Phase 161 — Security hardening
From the security review and local penetration test of 2026-11-08
(docs/security/2026-11-08-review.md, kept inside the team). Each line names its finding.
- Webhooks (SEC-01): a custom action's URL may not point at this server or the internal network
  (loopback, private, link-local, carrier-grade NAT, unique-local, multicast, and the IPv4-mapped
  and numeric forms of them). Host names are checked by the addresses they resolve to as the
  connection is made, so a public name pointing inside, or a DNS answer that changes after the
  check, is refused too. Credentials in the URL are refused (they belong in a header). Whoever runs
  the server may allow internal hosts and ranges with WEBHOOK_ALLOWED_HOSTS (names and CIDR
  ranges); Setup cannot. The mail server tests still reach internal hosts, as mail servers often
  are (SEC-16 stays as it is). Each call is capped at 10 seconds in all and ends at the answer's
  status, so a slow or endless endpoint cannot hold up the calls queued behind it.
- Webhook header values (SEC-14) are sealed with SETTINGS_SECRET_KEY in the action, its audit
  entry and each logged call, and opened only to make the call or for the admin editing the
  action. Without the key they are kept as before. Rows written before Phase 161 (actions not
  saved since, earlier logged calls and audit entries) stay as they were; an action is sealed
  when next saved. A header that can no longer be opened fails that call with its reason and
  never stops a request from saving.
- Received mail (SEC-02): when a mail is stored, the verdict of the receiving server's top
  Authentication-Results header is kept with it: Microsoft 365's composite verdict (compauth)
  when there is one, which passes forwarded mail it trusts; else DMARC; else DKIM or SPF. Setup > Mail
  server settings > Sender check: "Refuse mail that failed the sender checks" (the default),
  "Accept only mail that passed", or "Off". A refused mail is listed as ignored with its reason
  and never becomes a request, a reply or a technician's note; Setup > Mailbox lists it with the
  reason. The strict choice can refuse unsigned mail from the desk's own organisation. "Trusted
  mail server" names the
  authserv-id whose header counts, so one a sender adds lower down is never read. Mail servers
  that add no results (such as the local test server, or a bare IMAP host) are not checked at
  all: the protection needs a receiving server that writes Authentication-Results.
- Mail libraries (SEC-03): nodemailer 10.2.1 and mailparser 3.12.4 (the address parser
  advisories), and fast-uri 3.1.9 through an override; npm audit of what ships finds nothing.
- Sign-in (SEC-08): five failures from one address hold sign-in to that account back from that
  address for 15 minutes; the account itself is locked only after twenty failures from anywhere
  in 15 minutes, and its owner is told by mail. Every failed sign-in, whatever the reason, gets
  one answer, so the page no longer tells which accounts exist. A successful sign-in or a new
  password forgets the failures. Audit entries: login.failed, login.held_back, login.locked.
  Holding back by address needs the real client address behind the proxy: on go-live, after one
  failed sign-in through Caddy, check the address on the audit entry.
- Client address (SEC-10, SEC-11): sessions record the address our proxy saw, not the first
  X-Forwarded-For entry. With TRUSTED_PROXY_COUNT empty the app trusts one proxy in production
  and none elsewhere, so a client of `next dev` can no longer choose the address it is throttled
  by.
- The console's request export (SEC-09) answers technicians only.
- Uploads and mail attachments (SEC-12) also refuse web pages (.html, .htm, .mht...), more
  script and installer types (.vbe, .reg, .url, .msix...) and disk images (.iso, .img, .vhd).
- The development database (SEC-05) is published on 127.0.0.1 only. Its default password
  stays, now reachable from this machine alone.
- Deferred to the go-live configuration: per-container secrets (SEC-13, it changes the deploy
  commands), HTTPS with HSTS (SEC-06), SETTINGS_SECRET_KEY in .env.deploy (SEC-07). Two-factor
  sign-in (SEC-04) is its own phase.
- e2e/security.spec.ts holds the review's signed-in checks as regression tests.

## Phase 162 — Sign in with Microsoft (Microsoft Entra ID)
Asked for by the owner for go-live: the organisation uses Microsoft 365. Single sign-on, one
tenant; user sync from Entra is Phase 163.
- Setup > Users & permissions > Sign in with Microsoft:
  - the directory (tenant) ID and the application (client) ID, both GUIDs (a domain name, `common` or `organizations` is refused, so the issuer and tenant can be checked exactly);
  - the client secret, sealed with SETTINGS_SECRET_KEY, never shown again, and kept when left empty only for the same tenant and application;
  - "Offer Sign in with Microsoft";
  - "Create a requester account for someone of the organisation who has none" (off by default);
  - Password sign-in: everyone (the default), or only administrators (Setup rights). Administrators always keep their password, so Setup stays reachable.

  The page shows the redirect URI to register, built from APP_URL. Saving needs every field when the feature is turned on; a secret is required again when the tenant or application changes.
- The sign-in page shows "Sign in with Microsoft" when the feature is on and complete. It is a plain link to /auth/entra/start, which redirects to Microsoft (a form post would meet the CSP's form-action rule). The flow is the authorization code flow with the client secret and PKCE (S256), with state and nonce. A short sealed cookie (10 minutes, path /auth/entra, HttpOnly, SameSite=Lax) carries them, and is read once by /auth/entra/callback. The default query response mode is used, since form_post would arrive as a cross-site POST without the cookie.
- The ID token is checked:
  - RS256 only, against the tenant's published keys (fetched again once for an unknown key, and daily);
  - the exact v2.0 issuer, the application as audience, the tenant, the expiry and not-before times (with five minutes of clock leeway), and the nonce;
  - an object ID present.

  Guests (an idp other than the issuer) are refused.
- Accounts are linked by the Entra object ID (User.entraOid, unique). The first sign-in links an account whose email equals the token's user name (preferred_username, the UPN the tenant's administrators set). The email claim is never used, as Microsoft advises. An account already linked to another Entra user, or turned off, is refused. Created accounts are requesters with the Requester role and no password.
- Any failure returns to /login?sso=<code> with one of the desk's own messages (cancelled, state, config, token, guest, no_account, disabled, linked_elsewhere, unavailable). Microsoft's own text never reaches the page. It goes to the audit log, with entries login.entra, user.entra_linked, user.entra_created, login.entra_refused, login.entra_failed and login.password_refused.
- Signing out ends the desk's session only. docs/MICROSOFT-ENTRA-SIGN-IN.md gives the Entra steps (including "Assignment required"), with Microsoft's pages as sources.
- Tested against a stand-in for Microsoft's token and key endpoints only; not yet against a real tenant.
- Not built: user sync from Entra (Phase 163), sign-in to several tenants, certificate credentials instead of a secret, single sign-out, SAML.

## Phase 163 — Sync users from Microsoft Entra ID
Second half of the Entra work (Phase 162 was sign-in).
- Setup > Sign in with Microsoft > Sync users from Entra. It uses the same app (tenant, client ID, sealed secret), even while sign-in is off, through Microsoft Graph with application permissions: User.Read.All, and GroupMember.Read.All for one group. The options:
  - a group by its object ID (members of nested groups too; empty is the whole tenant);
  - add Entra users without an account, as requesters with the Requester role and no password (off at first: a first run with no group would add every member of the tenant);
  - update profiles;
  - turn off leavers;
  - a nightly run (job users.entra-sync, 02:45 UTC).

  "Sync now" runs it at once. The page shows the last run: when, what it did, the accounts it could not match, and Microsoft's reason when refused (a 403 names the permissions to grant).
- Graph is read page by page (999 a page; the next link is followed only on Graph's own address). The group's members are read with `ConsistencyLevel: eventual` and `$count`. Everything is read before anything changes, so a refused, unreachable or throttled fetch changes nothing. A failure while the changes are written leaves that run partly applied; the next run finishes it. When most users come back without a user name (the app may read the group but not users), the run stops and names User.Read.All.
- Matching is as at sign-in: by the Entra object ID once linked, else once by user name (UPN) equal to the desk email. A desk account linked to another Entra user is left alone and listed. Guests (userType Guest, #EXT# names) and users without a name are skipped. Disabled Entra users are not added.
- Profiles: the name, job title, first business phone, mobile and employee ID are copied, and a department the desk already has, matched by name (a name used in more than one site matches none). An empty Entra value clears nothing. Email addresses are never changed.
- Leavers: a linked, active account whose Entra user is disabled is turned off at once. One that is deleted or out of the group is turned off only when two runs in a row miss it, because a group read through Graph's advanced queries can lag behind recent changes. The misses are kept between runs. A turned-off account's sessions end, and an audit entry is written (user.entra_turned_off). A user Graph returned is never read as missing, even one the sync skips. Accounts with Setup rights are never turned off by a sync. A run that would turn off more than a quarter of the linked active accounts (at least 5) turns off none and says so. Nobody is turned back on by a sync.
- The plan (planSync) is pure and unit-tested; the run is tested against a stand-in for Microsoft's sign-in and Graph, not yet against a real tenant.
- Not built: turning accounts back on, technicians or roles from Entra groups, managers (reporting to), photos, delta queries.

## Phase 164 — Two-factor sign-in
After the right password, a person who uses two-factor sign-in types a six-digit code from an authenticator app (Microsoft Authenticator, Google Authenticator and others), so a stolen password alone does not open the account.
- Codes follow RFC 6238 as the apps make them: HMAC-SHA1, six digits, a new code every 30 seconds. One step either side is accepted, for a phone clock a little off. Each code works once: the last accepted step is kept, and only a later step passes. Two sign-ins sent at once with the same code cannot both pass. Tested against the RFC's own test vectors.
- The secret is 160 random bits, sealed with SETTINGS_SECRET_KEY. Without that key, two-factor sign-in cannot be set up.
- Recovery codes: ten one-time codes (10 characters each), shown once when it is turned on, to copy or save as a file. Only their SHA-256 hashes are kept, so they still work if the server's key is lost. Using one mails the owner with how many are left. New ones can be made in My account; the old set then stops working.
- Sign-in: with the right password and two-factor on, the person is not signed in yet. A sealed cookie, sent only to the sign-in pages (path /login), holds the half-finished sign-in for 10 minutes. It is tied to the account as it was: a new password, or two-factor turned on, off or reset since, and it no longer works. The code page (/login/two-factor) asks for a code from the app or a recovery code. The session starts, and the sign-in is recorded, only after the code. What to ask is read from the account each time, never from the cookie.
- Wrong codes: five for one account in 15 minutes, from anywhere, stop code checks for that account until the window passes. App codes and recovery codes count together, at sign-in and in My account. Each wrong code also counts towards the address's sign-in limit and writes an audit entry (two_factor.code_failed).
- My account > Two-factor sign-in:
  - set it up: a QR code and the key to type by hand, then the current password (when the account has one, so an open session alone cannot bind another phone) and the first code from the app. A second submit of the same setup changes nothing. The desk's name is cut to 30 characters in the app, so the link always fits a QR code; should it not, only the key is shown;
  - turning it on signs out the person's other sessions;
  - make new recovery codes, with a code from the app or a recovery code;
  - turn it off, with a code (not while a Setup rule requires it for that person).

  The owner is mailed when it is turned on or off.
- Setup > Two-factor sign-in (Users & permissions): who must use it. The choices are nobody (the default), people with Setup rights, all technicians, or everyone. The page shows how many use it and how many the rule covers who have not set it up. Someone covered who has not set it up is asked to set the app up right after the password, at their next sign-in, and is signed in once the first code is accepted; the recovery codes are shown then. Whoever first signs in with the password then binds the app, so administrators should set up their own app in My account before choosing a rule. A rule is refused while SETTINGS_SECRET_KEY is missing. If the key goes missing later, people still to set up are let in with an audit entry (login.two_factor_unavailable) rather than locked out.
- "Setup rights" means a role that manages any part of Setup. One shared test now serves three places: passwords kept for administrators beside Microsoft sign-in, the Entra sync never turning them off, and this rule.
- Reset: on a technician's or requester's page in Setup, "Reset two-factor sign-in" turns it off for someone who lost their phone and recovery codes. It signs them out everywhere, mails them and writes an audit entry (two_factor.reset). The page says when two-factor sign-in is on.
- Sign in with Microsoft does not ask for this code: Microsoft's own multi-factor rules (Conditional Access) apply there.
- Not built: passkeys (WebAuthn), codes by mail or text message, remembering a device, a code for API keys.

## Phase 165 — Go-live hardening
The configuration and build changes the security review left for go-live (SEC-06, 07, 13 and 16), and two causes of failed builds. docs/GO-LIVE-PLAN.md lists what remains.
- **HTTPS only (SEC-06).** Caddy serves the site over HTTPS only and redirects `http://` (308). The app refuses to start in production with an `http://` APP_URL, except on this machine (localhost, 127.0.0.1, [::1] and `*.localhost`); a name that only contains "localhost" does not count. With an https APP_URL, the app sends HSTS (Phase 161).
- **Required settings (SEC-07).** In production the app does not start without a valid SETTINGS_SECRET_KEY, since mail passwords, Microsoft secrets and two-factor secrets all depend on it. Elsewhere it is a warning. Production warns at every start while SEED_ADMIN_PASSWORD is still set.
- **Each container gets only its own secrets (SEC-13).** The database container receives only its user, database name and password; Caddy only DOMAIN; the app containers (web, worker, migrate) the whole `.env.deploy`. Compose reads the values with `--env-file .env.deploy` and stops with a message when it is missing. The backup and restore scripts pass it.
- **Unsent mail is not "Sent".** In production, with no outgoing server (Setup or SMTP_HOST), the outbox claims nothing: mail waits, queued, and goes out once a server is set. Setup > Mail server settings says so in an alert, the worker logs the reason once, and the start-up warning names it. Development still logs the mail and marks it sent, to work offline.
- **Fonts in the repository.** Plus Jakarta Sans (the Studio look's face, from the redesign) and Geist Mono, latin, are kept in `src/app/fonts` with their SIL Open Font License texts, and loaded with `next/font/local`. The build no longer downloads from Google Fonts, which had failed builds.
- **OpenSSL in the image.** Every stage installs it, so Prisma no longer warns that it cannot find it.
- **Lock-file check.** `scripts/check-lockfile.sh` runs `npm ci --dry-run` on Linux with only package.json and package-lock.json. A lock file written by npm on Windows without Linux-only packages fails it before the image build would.
- **Mail servers in Setup (SEC-16).** In production, "Test connection" and saving refuse an SMTP or IMAP server on this machine (loopback, `*.localhost`) or at a link-local address (169.254.0.0/16, fe80::/10: cloud metadata), checking every address a name resolves to. Internal addresses stay allowed, since an on-site mail server is common. WEBHOOK_ALLOWED_HOSTS can allow a host. Development allows everything, for a local test mail server.

## Phase 166 — Watching the running desk

The desk now says when it stops working quietly: a stopped worker, mail that does not go out or come in, a failed Entra sync, old backups or a full disk. docs/GO-LIVE-PLAN.md listed it before launch.

- **Job status and heartbeat.** Every scheduled job run is recorded per job (`JobStatus`), with its start, last success, last failure, last error and failed runs in a row. The newest start is the worker's heartbeat. A mailbox read whose saved settings cannot be used returns without an error, so it counts as a failed run in the status but writes no System log line every minute.
- **Checks** (`src/lib/monitoring/checks.ts`, pure rules; `gather.ts` reads the facts):
  - **Background worker:** a problem when no job started in 10 minutes.
  - **Outgoing mail:** a problem when mail has waited more than 30 minutes (since it was due, or since it was queued if it is being retried), or mail was given up on in the last 24 hours. Mail set to go later is not waiting.
  - **Incoming mailbox:** a problem after 3 failed reads in a row, or when its settings cannot be used. Not watched without an incoming server.
  - **Microsoft Entra sync:** a problem when the last run failed, or the nightly run is more than 48 hours old. Not watched when the sync is not used.
  - **Backups:** a problem when the newest is more than 2 days old. In production, none recorded counts once the check has been running for 2 days (from the Phase 166 migration). Elsewhere, not watched until one is recorded.
  - **Attachment storage disk:** a problem from 85% full; unknown when it cannot be read.
- **The system watch** (job `system.watch`, every 5 minutes):
  - A problem seen on two runs in a row is announced once to the active people who can sign in and whose role may manage Setup > Data, and once more when it clears. Each check's state (`MonitorState`) keeps it to one notice each way, claimed atomically.
  - Announcements come by mail, which leaves the same notice in the bell, and open with the problem itself. Outgoing mail problems come in the bell alone. The worker check is never announced: the worker cannot report its own absence.
  - Both announcements are written to the System log. "Unknown" changes nothing.
- **Setup > Data > System status:**
  - the checks, with the time a problem started and was announced, and who hears;
  - every job's last run and error;
  - the version (`APP_VERSION`, from the image build, else package.json), Node.js, applied, pending and failed migrations;
  - the 5 newest backups;
  - the outside health address.
  - "Check now" runs one round of the watch.
- **Backups recorded.** `scripts/backup.sh` writes a `BackupRun` row (name, database and attachment sizes) with psql after checking the dump. A backup that cannot be recorded is still kept, with a warning.
- **`/api/health`** adds `"worker": "ok" | "late" | "unknown"` and still answers 200 while the database answers, so the container health check is unchanged. `?worker=required`, for an outside uptime monitor, answers 503 when the worker is late or has never run. Nothing else is told to the public.
- **Image version.** The Dockerfile takes `APP_VERSION` as a build argument (last, so the other layers are reused), and `docker-compose.prod.yml` passes it to all three app services.
- **Tests:** unit tests for every rule, the health answer and the mailbox failure; an integration test for job status, the heartbeat, one announcement each way, bell-only and silent checks, recorded backups, migrations and the health route; a browser test of the page, a stale backup announced once and resolved, and the health answers.

## Phase 167 — Load test kit

A kit that tests the desk with many people at once before launch. docs/GO-LIVE-PLAN.md listed it as a check before people use the desk; docs/LOAD-TEST.md says how to run it.

- **The copy** (`docker-compose.load.yml`, project `servicedesk-load`):
  - production's image as built, with its own database, migrations, web server and worker, and its own volumes;
  - the web server on 127.0.0.1:3300, the database on 127.0.0.1:55433;
  - never builds the image or fetches one of that name (`pull_policy: never`);
  - settings in `.env.load`, made once by the kit with fresh secrets and gitignored; `.env.load.example` shows its shape.
- **`npm run load -- up | prepare | run | cleanup | down`** (`scripts/load/cli.ts`). The kit reads only `.env.load` (or `LOAD_ENV_FILE`), never `.env` or `.env.deploy`.
- **The mark.** Every database change the kit makes first checks a Setting row (`loadTest.copy`). Only `up` writes it, right after seeding an empty copy. A copy that holds people but has no mark is refused, so a restored production backup is never touched.
- **People and history** (`prepare`, `src/lib/load/kit.ts`):
  - technicians (Technician role, a "Load test" group) and requesters, under `@load.test`, with no password;
  - requests raised through `createRequest`, spread over the past 365 days, seven in every ten closed by position (so even a few leave some open);
  - running it again tops up to the numbers asked for.
- **The run** (`scripts/load/runner.ts`):
  - **People at once.** Each simulated person has a session the kit opens; only its hash is stored, and it is closed at the end. They open weighted pages (technicians: list, request, home, search, solutions, assets, reports; requesters: portal home, their requests, one request, catalog, solutions) with a pause of half to one and a half times `--think`. A ramp adds people step by step and keeps the technicians' share.
  - **Real pages only.** Redirects are not followed: a redirect to sign-in, an error, or a page without the account menu is a failure, never a fast success. Failed pages are counted, not timed.
  - **Writing** (`scripts/load/writers.ts`): headless Chromium contexts, signed in by cookie, raise a request from the portal's "Something not working" tile and add a note to an open request in the group, alternately.
  - **Mail coming in.** Test mails (with a passing Authentication-Results header) go through `storeInbound` at `--mail-per-minute`. The time to become a request is the request's creation minus the mail's arrival. At the end the run waits up to `--drain` seconds for the worker.
- **The report** (`src/lib/load/plan.ts`, pure). Percentiles by nearest rank, per step and per page; writing per action; mail counts and times. The verdict uses the targets: 95 in 100 pages within 1.5 s, under 1 in 100 failing, writing within 5 s, mail within 3 minutes. It names the most people at once that met the page targets, and lists the run's limits. `load-results/<time>/report.md` and `results.json`; the command ends with 2 when the run did not pass.
- **Clean-up** removes the kit's people (sessions, roles, group memberships and bell notifications go with them) and every request they raised or worked, with the audit, notification, recent-item and mail rows that point at those requests by id. It also removes the test mails, mail to the kit's people, and the group.
- **Tests:** unit tests for page choice, the signed-in check, percentiles, steps, the verdict, the report, options, the test mail and the settings file. An integration test covers the refusal without the mark, prepare (twice), real sessions, test mail into requests and a clean-up that leaves every count as it was. A browser test runs the command line against the development server: prepare, readers and a writer with no failed page, the report, and clean-up.

## Phase 168 — Restore drill

Proves a backup really restores, without touching the live desk, and keeps a record. docs/GO-LIVE-PLAN.md (setup step 7) asks for one before launch; docs/DEPLOYMENT.md (section 5) says how.

- **`scripts/restore-drill.sh [db-*.dump storage-*.tar.gz]`**, the newest backup in `BACKUP_DIR` by default.
- **The copy** (`docker-compose.drill.yml`, project `servicedesk-drill`, always called by that fixed name):
  - production's image (`DRILL_IMAGE` for another build), its own database (no published port) and volumes;
  - a web server on 127.0.0.1:3400;
  - no worker, because a restored desk holds the live desk's mail servers, webhooks and Microsoft settings;
  - removed in the script's exit trap, also after a failure, and any copy left from an earlier run is removed at the start. There is no option to keep it.
- **Settings.** A temporary file (`umask 077`) holds:
  - the copy's own random database password;
  - `TRUSTED_PROXY_COUNT=0` and the time zone;
  - `SETTINGS_SECRET_KEY`, read from `DRILL_KEY_FILE` (default `.env.deploy`) and never printed. With no key, the copy gets a made-up one (production will not start without one), and the report says no key was given.
  - Under Git Bash the file's Windows path is passed to Docker.
- **Steps, timed:**
  1. Check the archive (`gzip -t`) and the dump (`pg_restore --list`).
  2. Restore the database in one transaction, stopping at the first error, into an empty database.
  3. Extract the attachments into the copy's storage.
  4. Run `migrate deploy`, which brings an older backup to this version.
  5. Start the web server and wait for `/api/health`, then check `/login`.
  6. Run the checks inside the copy (`src/lib/drill/cli.ts`).
- **Checks** (`src/lib/drill/check.ts`, read only):
  - counts, kept for the record and never a failure;
  - migrations applied, pending and failed;
  - every `Attachment` row's file is present, and the storage holds as many files as the archive;
  - every sealed value (`v1:` and at least 29 bytes of base64) in Setting rows, two-factor secrets, custom actions' webhook headers and logged webhook calls opens with the key given. Only how many is counted, never the content.
- **Verdict** (`src/lib/drill/verdict.ts`, pure). A drill fails on:
  - failed or pending migrations;
  - a health check or sign-in page that did not answer;
  - missing files;
  - sealed values that do not open, or no key given while some exist.

  When the backup holds no sealed value, a note says the key was not tested. A key that did not open adds a note to keep the key with the backups.
- **Report and record.** The script writes `drill-<backup>-<time>.md` beside the backups. It records a `RestoreDrill` row (numbered by the database, like `BackupRun`) on the live desk with psql through `PROD_COMPOSE`, which is used for nothing else. The INSERT comes from the copy with its quotes doubled, and a failure before the copy can check itself writes a short one; `DRILL_RECORD=0` skips it. The script ends with 0 when the drill passed, 1 when not.
- **Setup > System status** lists the newest five drills: when, backup, Passed or Failed, restore time and the one-line detail.
- **Tests:**
  - unit tests for the sealed-value finder, the verdict, the summary, the report, the record's SQL and the timings;
  - an integration test with a planted attachment with its file and one without, and two sealed values (one sealed with the key, one with another), counted exactly; the record's INSERT runs in Postgres;
  - a browser test of the status page's drills, newest first;
  - a real drill on a backup of the load test copy: it passed in 20 s, brought the backup from 115 to 116 migrations, found the attachment and opened the sealed value. With a wrong key it failed, naming the value it could not open.

## Phase 169 — Rich-text editor

Formatted text where the reference offers it on requests and articles: a request's description and resolution, replies and notes (console and portal), solutions and announcements. Problems, changes, releases, tasks and templates keep plain text for now.

- **The editor** (`src/components/rich-text-editor.tsx`, TipTap 3, MIT, pinned):
  - bold, italic, underline, strikethrough, bulleted and numbered lists, quotes, inline code, links (web and mail addresses only) and Clear formatting, from a toolbar ("Formatting") and the usual shortcuts; headings (two sizes) by typing `## ` or `### ` at the start of a line;
  - @ mentions in notes, as before: the person's id goes with the note, and the text carries the same `@[Name]` token the server checks;
  - pasted text keeps what the editor knows and loses the rest. Pasted images are dropped: inline images are not built (attachments carry files).
- **What it posts.** The plain text under the field's own name, and `<name>Html` with the formatting. Form rules, required checks, set-value actions and the reply and resolution templates work as with a text box. A form reset (after sending) empties it again.
- **Storage.** Each field keeps its plain text and gains a nullable `…Html` column: `Request.descriptionHtml` and `resolutionHtml`, `RequestComment.bodyHtml`, `Solution.contentHtml`, `SolutionRevision.contentHtml` and `Announcement.bodyHtml`. Search, conditions, business rules, exports, history, notification variables and reports read the plain text, as before. Old rows have no HTML and show as before.
- **Safety** (`src/lib/rich-text/sanitize.ts`):
  - The server cleans the HTML with sanitize-html and derives the plain text from it; the browser's own text is never kept. Allowed: the editor's tags, `href` with http, https or mailto (other schemes, entity-spelled ones included, are removed), and `rel="noopener noreferrer nofollow"` with `target="_blank"` set on every link. Scripts, styles, frames, drawings, images, event handlers and style attributes go.
  - The formatting is kept only when its text is the stored text (`htmlFor`), so a form rule or business rule that sets another text drops it.
  - Pages show it through one component (`src/components/rich-text.tsx`), which cleans it again; the sanitizer never reaches the browser.
- **Stale formatting.** A database trigger clears a field's HTML whenever its plain text is written without it: inbound mail, email commands, business rules, imports, raw SQL. An edit that only changes the formatting is saved (with no history entry), and an edit that leaves the text as it was keeps it.
- **Where it shows:** the request's conversation, details, portal page and print page; the resolution in the console and the portal; solutions in the console, the portal and print; announcements. Previews (request preview, approvals, lists) stay plain text.
- **Mail.** A template paragraph that is only `{{comment.body}}`, `{{request.description}}` or `{{request.resolution}}` carries that field's formatting in the HTML part of the mail; the text part, and every other paragraph, stay plain. An announcement mailed from a record carries its formatting too. Inbound mail stays plain text.
- **Carried along:** a solution's revision carries its formatting, approving it publishes it, and restoring a version brings it back; "Save this resolution as a solution", a solution added to the resolution, and an announcement made from a request start from the formatted text. "Add more details" from Quick incident carries the text only.
- **Not built:** inline images, tables, text colours, rich text in the request editor's Details box, the approval and need-more-info boxes, and on problems, changes, releases, tasks and templates.
- Migration `phase169_rich_text`: the six columns and the triggers.
- **Tests:** unit tests for the sanitizer (script, style, svg, frame, `onerror`, `javascript:` in several spellings, protocol-relative links), plain text from HTML and back, `htmlFor`, mail paragraphs and mention marking; an integration test for each save path, formatting-only edits, formatting that does not match its text, the trigger through the service, Prisma and raw SQL, a formatted reply's mail, and a solution revision approved with its formatting; browser tests for a formatted description and reply seen by the requester in the portal, HTML forged around the editor and cleaned by the server, and a solution's numbered steps.

## Phase 170 — CMDB business views

Saved diagrams of the CIs around one CI, as the reference's CMDB > Business Views: everything a service depends on, drawn once and opened again.

- **Where:** CMDB's tree has "Business views" under All CIs (`/cmdb/business-views`), and a CI's Actions menu has "New business view", which starts from that CI.
- **The list:** name (with the description under it), base CI with its type, last modified and by whom; search by name; List and Cards layouts. A card draws the view as saved (names only on views of four CIs or fewer) with its counts of linked records, open / all. Edit and Delete on each row, for people who may make views.
- **New:** base CI (searchable picker of the CIs the person can see), name (unique, any case) and description; Next makes the view and opens it, with the base CI's relationships shown. Edit changes the name and description only; another base CI means a new view.
- **The diagram** (`src/app/(console)/cmdb/business-views/[id]/canvas.tsx`):
  - The base CI is highlighted and always shows its relationships. Every other CI with relationships has a button with their count that shows or hides them; a CI is drawn when it can be reached from the base through CIs that show theirs. Lines carry the relationship's name read from its source ("runs on"), with the arrow towards its target. End-of-life CIs are dashed.
  - Layouts: Free (the default: CIs fan out around the base CI, and each can be moved by dragging or with the arrow keys, Shift for bigger steps), Left to right and Top down (tidy trees). New CIs in the free layout open beside the CI they were reached from.
  - Zoom out, zoom in, the zoom level and Fit; Ctrl (or Cmd) and the wheel zoom, dragging the background pans. When fitting would go below half size (a phone), the base CI is centred at half size instead.
  - Clicking a CI (or Enter on it) opens its details beside the diagram: type, state, owner, managed by, site, asset, description, open problems, changes and releases, "Down now" during a downtime, Open the CI, show or hide its relationships, Add a relationship.
  - "+" on a CI (on hover and on keyboard focus) opens Add a relationship: one relationship type, offered in both directions as read from this CI ("hosts", "runs on"), to one or more CIs picked by name. They are added in one transaction (`addRelationships`); ones already there are skipped and named; end-of-life CIs, a CI related to itself and CIs the person cannot see are refused. It needs the right to change the CI, and real relationships are made, recorded in both CIs' history. New relationship types stay in Setup > CMDB (the reference's inline "custom" type is not built).
  - Save keeps the layout, which CIs show their relationships and where each CI sits in the free layout; Discard changes goes back to the saved view; leaving with unsaved changes (Close, another view, Edit, or the browser) asks first.
  - At most 200 CIs in a view and 100 relationships read per CI; the view says when the first limit is reached.
  - "Relationships shown" under the diagram lists them as a table (From, Relationship, To), for reading without the drawing.
- **Business view details** (⋮ menu): name, base CI, created by and when, last updated by and when, description; the base CI's type, state and owner; Associations, each as open / all records linked to the CIs the saved view shows the person: requests (open: an in-progress status), problems (not resolved, closed or cancelled), changes and releases (not completed) and contracts (active today). Requests and contracts link to assets, so they come through the CIs' assets. Each record counts once however many of the view's CIs it touches; a module the person cannot see shows "Not available to you". The reference's help describes its counts as pending items against the CIs; open / all is our reading of its "x / y". CI distribution: each CI type with its count, and All CIs.
- **Exports** (⋮ menu): CSV of the saved view (From CI, From CI type, Relationship, To CI, To CI type; a CI drawn without a relationship gets a row of its own) and PNG of the diagram as on screen (drawn in the browser, in the current theme; the add and show buttons are left out).
- **Access:** the "assets" permission module, as for CIs. A view is listed and opened only by people who can see its base CI, and each person sees only the CIs their CMDB access allows: the walk from the base CI never passes through a CI they cannot see, and counts follow the same rule. Making, arranging, renaming and deleting views needs the right to change CIs. A save changes only CIs the saver was shown and can see (the server checks the list the browser sends against their access); entries for every other CI, such as those out of their access or behind one, are kept as they were, so a person with narrower access cannot undo another's arrangement.
- **Deleting a CI** deletes the business views built on it (they cannot be opened without their base CI), with a line in the audit log for each; the CI's delete confirmation says so.
- Model `BusinessView` (name, description, base CI, layout, expanded CI ids, places as JSON, created and updated by); migration `phase170_business_views`. History rows are `businessView.created`, `.updated`, `.arranged` and `.deleted`. CI lookup for pickers: `/api/cmdb/search` (CIs the person can see; `linkable=1` leaves out end-of-life ones). The CI page's history now names release links too.
- **Tests:** unit tests for the walk (direction, expanded CIs nothing leads to, the cap), the three layouts (no overlaps in the trees, saved places kept, new CIs beside their parent), line ends at box edges, the save merge and stored places read defensively; an integration test for making and renaming views, the walk under OWN access (a CI behind a hidden one stays out), a narrower person's save (also with a forged list of CIs shown), open / all counts and modules without access, several relationships at once (skipped, self, end of life) and views deleted with their base CI; a browser test from a CI's Actions menu through expanding, discarding, moving a CI with the keyboard, adding a relationship from "+", Top down saved and reloaded, a CI's details, the view's details, the CSV, Cards, and deleting the view.

## Phase 171 — CMDB baselines

Captures of a set of CIs at one moment, as the reference's CMDB > Baseline Configurations: take one before a change, another after, and see what moved.

- **Where:** CMDB's tree has "Baseline configurations" after Business views (`/cmdb/baselines`); a CI's page has a Baselines tab.
- **The list:** name (with the description under it), baseline type, created (when and by whom), how many baselines, and the Baseline creation switch; search by name; Edit and Delete on each row for people who may change CIs. Deleting asks first and names how many baselines go with the configuration; the CIs are not touched.
- **A configuration** says which CIs a baseline captures:
  - *Configuration based:* one or more blocks (up to ten), each a CI type with, optionally, a state, a site and "name contains". A CI is in when it matches any block, its type counting the types under it (the reference's preview counted virtual machines, hosts and workstations under Computer). The reference's blocks take free criteria (column, operator, value); ours take those three, which cover what the CMDB form holds.
  - *Business view based:* the CIs a business view draws when the baseline is taken. A view that is deleted leaves the configuration in place, unable to take baselines until another view is picked.
  - "Preview CIs" on the form (for the unsaved choices) and on the configuration's page: each CI type with its count, and all CIs, of the CIs the reader can see.
  - Baseline creation is on for a new configuration; while it is off, Create baseline explains why and takes nothing.
- **The configuration's page:** Create baseline (name, prefilled "Baseline N", and description) and Edit; Delete in the Actions menu. Details: description, type, what it applies to in words, the switch, last updated; Preview CIs below. The Baselines tab lists each baseline (version, name, when, by whom, how many of its CIs the reader can see) and, with two or more, a "Compare … with …" picker; the History tab shows the configuration's audit rows.
- **Taking a baseline** copies, for every matching CI that is not deleted, its fields and its relationships as they are: name, CI type, state, description, owned by, managed by, site, asset, and the additional fields of its type and the types above it, each under its type's name (CMDB, then Hardware, then Server); relationships are read from the CI's side ("runs on", "hosts"), up to 300 per CI. Each field keeps the stored value (an id for state, owner, site, type and asset, the raw value for additional fields) to compare, and the text to show, so renaming a state or a site is not a change. Versions count up within the configuration. The reference builds a baseline in the background ("creation is in progress"); ours is taken at once (written in batches, in one transaction of up to a minute), refused above 1000 CIs or 100,000 relationships among them (narrow the conditions or split the configuration; cutting the list would drop relationships the next comparison would then call added) and when nothing matches. Two people taking a baseline at the same moment get distinct versions or, rarely, "try again".
- **A baseline's page** (`/cmdb/baselines/[id]/versions/[n]`): who took it and when, its description, and its CIs (search, 50 a page), each with Compare against its current values, the previous version and the latest version. A CI deleted since is marked "Deleted since" and stays listed.
- **Comparing one CI** (`…/versions/[n]/cis/[ciId]`): the earlier capture on the left ("Before"), the later or the current values on the right ("After"); "Compare version n with" picks any other version or the current values (the reference's Previous, Latest, Select version and Current CI values). Tabs: Configuration (fields by section, changed rows marked "Changed" in words and with a tint; All fields or Modified fields), Added relationships and Removed relationships, each with its count. A CI missing from the other version, or deleted, says so.
- **Comparing two baselines** (`/cmdb/baselines/[id]/compare?a=&b=`): counts of changed, added, removed and unchanged CIs, then tables: changed CIs with how many fields changed and relationships added and removed (each opening the CI's comparison between the two versions), added CIs and removed CIs ("deleted, or no longer matching"). Both versions must belong to the configuration.
- **Access:** the "assets" permission module, as for CIs and business views. A baseline captures every matching CI whoever takes it, so it does not depend on the taker's access; everything read back follows the reader's: the CIs listed and counted (a line says when some are left out), and the CI at the far end of each relationship. Deleted CIs follow their owner and site as they were left, so a CI deleted since a baseline still shows to those who could see it. Configurations built on a business view are listed only to people who can see the view. Making, changing, switching, deleting configurations and taking baselines needs the right to change CIs.
- **A CI's Baselines tab:** the baselines that captured it, newest first, each with "Compare with now".
- Models `BaselineConfiguration` (name, description, kind, conditions as JSON, business view, the switch, created and updated by), `Baseline` (configuration, version, name, description, taken by) and `BaselineCi` (the CI's name, type name, fields and relationships as JSON); migration `phase171_cmdb_baselines`. History rows (entity `BaselineConfiguration`): `baselineConfig.created`, `.updated`, `.enabled`, `.disabled`, `.deleted` and `baseline.created`. A baseline itself cannot be deleted on its own (the reference offers no delete for one either); it goes with its configuration.
- **Tests:** unit tests for the captured fields (ids and names, sections by type), field comparison (a renamed state is not a change, fields one side lacks, sections kept together), relationships read from each side and their added and removed sets, the baseline comparison, the type tree both ways (with a loop), the words for a block and stored fields read defensively; an integration test for saving (every block needs a type, choices that no longer exist, a view to see, a unique name, several errors at once), the preview (types under a type, a SITE-limited reader, a name limit), capturing (whoever takes it, fields and relationships, the switch), a renamed state, two baselines compared with a CI deleted since, the same seen by a SITE-limited reader (a hidden CI neither listed nor counted, nor a relationship to it), a business view's CIs and a deleted view, and deleting a configuration; a browser test from the CMDB tree through the form (errors, adding and removing a block, Preview), two baselines around an edit and a deleted CI, the two-baseline comparison, one CI's comparison (Modified fields, Removed relationships), the CI's Baselines tab against now, the switch, and deleting the configuration.

## Phase 172 — The change and release lists as the reference has them

Seen in the reference on 11 November 2026: its change and release lists' views, List View and Template View, Table Settings and Close (the Close dialog was opened and cancelled; nothing was changed).

- **Views.** Changes: Open changes, My open changes (was "My changes"), All my changes, Open changes assigned to me (the person is the change owner), Unassigned changes (open, no change owner), Approved open changes, My approved changes, My unapproved changes (open), My closed changes, Changes from maintenance (raised by a maintenance schedule), Closed changes, All changes and Trash; ours keep Waiting for CAB and Scheduled changes too. "My" means any of the person's roles on it: owner, manager, implementer, reviewer, UAT owner or requester. *Approved* is our reading: the CAB approved it or an approval level did, with no rejection by either and no level waiting now (levels of later stages wait inactive and do not count). Releases: Open releases, My open releases (was "My releases"), All my releases, Unassigned releases (open, no release engineer: our reading), Scheduled and Unscheduled releases (open, with or without a scheduled start), Cancelled releases, Closed releases (completed or cancelled, as before), All releases and Trash. The reference's Deployed and Failed releases need close statuses we do not have, so they are not built. The older view keys in the address stay as they were. The views live in `src/lib/changes/list.ts` and `src/lib/releases/list.ts` (pure).
- **Layouts.** The cards the lists had are the reference's Template view and stay the default (no `layout` in the address). The new List view (`layout=table`) is a table: ID and title always, then the person's columns (the column chooser of Phase 155, kept per person and per list). Changes start with the reference's Change owner, Category, Priority, Change type, Stage, Status and Workflow, and offer Change requester, Change manager, Group, Site, Risk, Impact, Urgency, Template, Scheduled start and end, Created and Completed time. Releases start with Type, Stage, Status, Priority, Release engineer and Scheduled end, and offer Release manager, Release requester, Category, Group, Site, Risk, Impact, Urgency, Template, Scheduled start, Created and Completed time (the reference's Emergency column has no field behind it here). The board (changes) and the calendars stay.
- **Table settings** (the sliders icon): sort by Change or Release ID, Title, Created time, Last updated time, Scheduled start or end, or Completed time, either way (empty dates last, ties by number); records per page 10, 25, 50, 75 or 100. Both stay in the address and through views, search and layouts. Without a column picked each view keeps its own order (scheduled ones soonest first, the rest newest first).
- **Close on the list** (next to Assign, for people who may edit and close): Completed or Cancelled, a status comment, a closure code (or keep each record's) and closure comments. Each selected record goes through its own page's checks: its edit scope, the change or release roles for its stage, and the close permission. Completed closes only records already in their Close (changes) or Closure (releases) stage, with every task done, the closure code when required and the closure rules met; Cancelled closes any open record and needs the comment. The closure code and comments are written in the same step as the status, so a record that is not closed keeps them as they were. The result names each record that was not closed and why ("CH-5: it is not in its Close stage yet; move it there from its page"). The reference offers Close on a change still in Submission; we keep the stages, as on the record's page.
- After a list action, every box of the list's form goes back to its default, so "Select all" clears with the rows (before, it could stay ticked while the rows were cleared).
- Not built: pinned views, row colours, and Print. Saved views came in Phase 173 as custom views; favourites came in Phase 218; row colours on the release list in Phase 232 (the change list in the reference showed none).
- **Tests:** unit tests for the page sizes, sort columns and order, every view's filter, the approved rule and the column sets; an integration test for completing with a closure code that a setting requires (and nothing written when the close is refused), an inactive code, cancelling with a code and without a reason, the same for releases, the cancelled releases view, and the approved and my-unapproved views against CAB and approval-level fixtures; a browser test for the List view and its column chooser, sort and page size kept in the address, a new view, Close with one change refused by name, and Cancelled needing a comment, then the release List view and a release view.

## Phase 173 — Custom views on the change and release lists

Seen in the reference on 12 November 2026: the filter icon next to its change and release list titles ("New Custom View"), its columns, operators and date periods, and where a saved view is listed (a private test view was made there to see it).

- **The builder** (the filter icon after the list's title): a view name, rows of column, operator and value, a "−" and "+" on each row, "Make this view private (only you see it)", and Apply, Save and Cancel. Apply shows the result without saving: the conditions travel in the address (`cv`, JSON), with the layout, rows per page and order kept. Save keeps the view and opens it (`saved=<id>`). The builder opens on the conditions shown, so a view can be refined and saved again; a mistake is named by row ("Row 2: pick both dates.") before anything is sent.
- **AND and OR:** one choice for the whole view ("all of the conditions (AND)" or "any of them (OR)"), shown on each row after the first. The reference sets AND or OR row by row and evaluates them in order; one choice for all rows is our reading, as in the request list's advanced filter.
- **Columns.** Changes: Title, Description, Status (listed as "Status « Stage", as the reference does), Stage, Approval status (Approved or Not approved, the Phase 172 rule), Change type, Priority, Impact, Urgency, Change risk, Reason for change, Category, Sub category, Item, Site, Group, Change owner, Change manager, Change requester (by name), Template, Workflow, Closure code, Retrospective, Scheduled start and end, Created and Completed time, and the module's active additional fields. Releases: the same where they apply, with Release type, Release manager, Release engineer and Release requester. The reference's Emergency, Freeze conflicted, Freezed, Maintenance, Region, Workflow execution and its grouped detail fields have nothing behind them here and are not offered; Emergency is not read from a change type of that name.
- **Operators,** by the kind of column, in plain words: text has is, is not, contains, does not contain, starts with, ends with, is empty and is not empty; pick lists have is and is not (any of the picked values) and, when the column can be empty, is empty and is not empty; dates have is, is not, after, before, on or after, on or before, between, not between, is empty and is not empty; Retrospective is yes or no. Additional fields go by how their value is kept: text, text areas and dates (kept as yyyy-mm-dd text) take the text operators; a pick list, a multi-select (it holds the option) and a number (compared as a number) take is, is not, is empty and is not empty; a check box is ticked or not ticked (an unticked box keeps no value). As for the other columns, "is not" keeps records where the field is empty.
- **Dates:** a day, or one of the reference's periods: Today, Yesterday, This week, Last week, This month, Last month, This quarter, Last quarter, This year, Last year, Last 7, 30 or 90 days. A period is kept as its name, so a saved view moves with the calendar. Days are whole days in the desk's time zone; weeks start on the desk's first weekday; "Last N days" are today and the N − 1 days before it, as the request list counts them. "After a day" starts when the day ends and "before" ends when it starts; "between" takes both days whole, in either order. "Is not" and "not between" keep records with no date, as "is not" does elsewhere.
- **A custom view is the view:** it starts from every change or release the person may see (their view scope, never the trash) and filters by its conditions; the list's own view filter steps aside while it is open, and search, layout, rows per page and order work on it as on any view.
- **Public and private.** A view is public unless "private" is ticked, as in the reference: everyone who sees the list finds it under **Public views** in the view menu, with its owner's name when it is someone else's (two people may each keep a public view of the same name). Private views are under **My views**. Only the owner sees Edit (it reopens the builder with the view's name, conditions and privacy; Save changes keeps its link) and Delete (confirmed; it goes back to the list's first view). Names are unique per person and list, whatever the case; a person keeps up to 30 views per list. Anyone who may see the list may make a public view.
- **Read with care:** a view's conditions are checked every time they are read, from the address or from a saved view: an unknown column, a removed additional field, a wrong operator or a broken value is left out and the list says how many were ("One condition of this view no longer applies and is left out."); a view that is gone, or someone else's private view, shows "That view is no longer available" and the list's own view. At most 20 conditions, 50 values per condition and 200 characters per value.
- **Data:** `SavedView.isPublic` (new, false by default, so the request list's saved views stay private) and an index on module and `isPublic`. Custom views are `SavedView` rows of module `changes` or `releases`, with the conditions in `params` as `cv=<json>`. The conditions are in `src/lib/record-criteria.ts` (browser safe) and `src/lib/record-criteria-where.ts` (the database filter); the columns in `src/lib/custom-view-catalogues.ts`.
- Not built: pinned quick links, per-row AND/OR, and conditions for the request list (it keeps its own advanced filter). Favourites (the reference's star) and the search box in the view menu came in Phase 218.
- **Tests:** unit tests for every period (weeks from the desk's first weekday, months, quarters and years across the year's turn, the last N days), the operators each column takes, the checks on conditions read from outside (unknown columns, removed additional fields, both dates for a range, a number or a tick where one is needed, size limits), and the filter each operator builds; an integration test on real changes and releases for text in any case, empty values, people by name, a yes-or-no column, days and periods in the desk's time zone, a range given either way, additional fields of text, number, check box and multi-select as they are stored, and the release list's own columns, then saved views: private and public visibility for two people, only the owner editing or deleting, names unique per person and list, opening a public view as the view and someone else's private one as gone, conditions from the address with a broken one left out, and the request list's views left private; browser tests for the builder (a missing value named by row, Apply in the address, OR and a second row, Save for everyone, the List view keeping the view), the view menu's Public views with Edit and Delete for the owner only, another technician opening it read-only, editing it to private with a date period, deleting it, and on the release list the builder at phone width and a view that cannot be opened.

## Phase 174 — The problem list as the reference has it

Seen in the reference on 13 November 2026: its problem list's views, List View and Template View, Column Chooser, Table Settings and New Custom View, and the statuses a new problem offers (nothing was saved there).

- **Views,** grouped as the reference groups problem statuses by type: Open (Open, In progress), Pending (Pending) and Completed (Resolved, Closed, Cancelled); its Closed views are the Closed status alone. Open problems, Pending problems, My open problems (was "Assigned to me"), My pending problems, Unassigned problems (no technician and not completed: our reading), Known errors (ours), Completed problems, Closed problems (was every completed problem; now the Closed status, as the reference has it), All my problems, My completed problems, My closed problems, All problems and Trash. "My" is the problem's technician. The older view keys in the address stay. The dashboard's Open problems and Unassigned problems counts use the same filters as the views they link to, so Open problems no longer counts pending ones. The views live in `src/lib/problems/list.ts` (pure).
- **Layouts:** the cards stay the default and are now called Template view (no `layout`; older `layout=list` links still show them). The new List view (`layout=table`) shows Problem ID and Title, then the person's columns: the reference's Reported by, Technician, Category, Priority and Status first, and Approval status, Closed date, Closure code, Created date, Due by date, Group, Impact, Item, Known error, Life cycle, Site, Sub category, Template, Updated date, Urgency and Resolved date to choose from (the column chooser of Phase 155, kept per person). The board stays.
- **Table settings:** sort by Problem ID, Title, Created date, Updated date, Due by date, Resolved date or Closed date, either way (empty dates last); 10, 25, 50, 75 or 100 to a page; both kept in the address. Before it was always 25, newest first.
- **Custom views,** the Phase 173 builder and view menu with the problem's own columns: Title, Description, Status and Approval status (the problem's own lists), Known error (yes or no), Priority, Impact, Urgency, Category, Sub category, Item, Site, Group, Technician, Reported by (by name), Template, Life cycle, Closure code, Root cause, Workaround, Created, Updated, Due by, Resolved and Closed dates, and the problem's additional fields. Saved views are kept per list, so a problem view is not offered on the change list, and saving one needs the problem view permission. The custom view code now names each list's columns, scope and additional fields explicitly, so a list it does not know is a type error rather than another list's settings. The reference's Reported Date and Region have no field here and are not offered.
- Additional fields are matched as they are stored, case included ("North" finds "North wing", "north" does not); the record's own text columns ignore case. This was already so for the change and release lists and for the request conditions.
- Not built: pinned views, and a Close action (the reference's problem list has none either). Favourites came in Phase 218. The reference's Refresh frequency in Table settings came in Phase 193.
- **Tests:** unit tests for the views' status groups (every status in exactly one), each view's filter, the order and sort columns, the default columns, and the problem catalogue (its own status, approval state and known error; a change column refused; each list's columns and additional-field module); an integration test on real problems for every view, the List view columns per person and per list, the module's own additional fields, conditions on status, approval, reporter, known error, an additional field and any-of, a saved view kept to its list, and the builder offering problem columns; a browser test for the views, the List view with the column chooser, sorting by title, and a custom view on status.

## Phase 175 — The project list as the reference has it

Seen in the reference on 14 November 2026: its project list's views and Trashed Projects, List View and Template View, Column Chooser, Table Settings (sort column and rows per page) and New Custom View (nothing was saved there).

- **Views:** All projects, Canceled projects, Closed projects, Completed projects, On hold projects, Open projects and Pending projects, as the reference has them, then My projects (ours: the project manager or a member) and Trash. Open, On hold, Closed and Canceled are the built-in statuses of those names (by their system key); Pending and Completed are the status types, as in the reference, where Pending lists Open and In Progress together. A status added in Setup has no system key, so it shows in All, Pending or Completed by its type. With no view in the address the list opens on Pending projects, the same projects as before. The older `view=open` and `view=closed` were the two status types and now mean the Open and Closed statuses; `mine` and `all` are unchanged. The views live in `src/lib/projects/list.ts` (pure).
- **Layouts:** the reference's Template view is the default: each project as a card (number, title, then Status, Priority, Project manager and Created by) with Milestones ("17% (1/6)"), Tasks (the progress ring), Project code and Schedule end with the days late. The List view (`layout=table`) shows Project ID and Title, then the person's columns: the reference's Status, Priority, Project manager and Project code first, and % completed, Actual end, Actual start, Created by, Created time, Department, Estimated cost, Estimated hours, Milestones, Projected end, Project requester, Project template, Project type, Schedule end, Schedule start, Site, Tasks and Updated time to choose from (kept per person). % completed is the figure entered on the project, else the tasks' progress. Gantt view, Resources and Project feeds stay; opening or searching the feeds keeps the list's view, search, layout and settings.
- **Search** over the title, the project code and the number. **Table settings:** sort by Project ID, Title, Project code, Schedule start or end, Actual start or end, Projected end, Estimated hours, Estimated cost, Created time or Updated time, either way (empty values last); 10, 25, 50, 75 or 100 to a page. Before it was always 25, soonest schedule end first, which stays the order when no column is picked.
- **Custom views,** the Phase 173 builder and view menu with the project's columns: Title, Description, Project code, Status (the project status list), Priority, Project type, Project template, Project manager and Project requester (by name: anyone can be either), Department, Site, Created by, Schedule start and end, Actual start and end, Projected end, Created and Updated time, and the project's additional fields. Saved views are kept to the project list, and saving one needs the project view permission.
- **Trash:** Delete on the list (Phase 146) already moved projects to a trash nobody could see. Trash, for people who may delete projects, lists them; Restore brings the selected ones back, each checked against the person's delete scope on the trash itself, and the project's history says "Restored from the trash" (Project feeds: "Project restored").
- Deleting from the trash for good, the purge after 30 days and the Deleted time column came in Phase 189, and Refresh frequency in Phase 193. Conditions on the estimated hours and cost came in Phase 223, sorting on % completed, actual hours and actual cost in Phase 211, and conditions on them in Phase 227. Pinned views are not built here either; favourites came in Phase 218.
- **Tests:** unit tests for the views (the reference's names and order, every older key, the default), each view's filter, the order and sort columns, the default columns, and the project catalogue (the status list, the manager by name, a schedule day in the desk's time zone, another list's column refused); an integration test on real projects for every view, a status added in Setup in Pending, My projects for the manager and for a member, Restore within the delete scope only with its history entry, conditions on status, manager, code, schedule end, an additional field and any-of, the builder's columns and statuses, a saved view kept to its list, and the List view columns per person and per list; a browser test for the views, the List view with the column chooser, sorting by title, the feeds keeping the layout, a custom view on status, and Delete then Restore from the Trash.

## Phase 176 — A project's Milestones tab

Seen in the reference on 14 November 2026: a project's Milestones tab, its views, the Template and List views, Quick Add and the toolbar (nothing was saved there).

- **The tab** sits after Plan and lists the project's milestones in their milestone order, narrowed to the person's own ones when their project role sees only those. Plan keeps its Gantt chart, task table and quick milestone list as they were.
- **Views:** All milestones, On track, Overdue, Completed on time and Completed with delay, each with its count, as the reference has them. They read the schedule as the Summary tab's charts do (`src/lib/projects/milestone-list.ts`, pure): an open milestone is overdue once the day of its schedule end has passed; a completed one was late when it ended, in the desk's time zone, after the day it was due; one with no schedule end, or completed before actual ends were recorded, counts as on track or on time.
- **Template view** (the default): each milestone as a card with Status, Priority, Owned by, Projected end and Milestone order, its schedule end with "(On schedule)" or "(2 days delay)" (an open one counts to today, a completed one to the day it ended), and its tasks' progress ring. The gear edits it. **List view** (`mlayout=table`): Title, Status, Priority, Owned by, Schedule end and Tasks. A search box narrows by title.
- **Toolbar:** Add milestone (the full form), Quick add (a title only; someone who sees only their own milestones owns what they add), and on the selected milestones Close, Pick up (for project members), Assign owner (a member, or nobody) and Delete (asks first; the tasks stay on the project without a milestone). Each one goes through the same save as on its own page, so the project's rules (prevent closure with open tasks, actual time from the tasks, and so on), the notification rules and the history all apply; the result names how many were done and the first reason one could not be. Close leaves milestones already closed as they are.
- **Milestone order:** arrows on the cards move a milestone one place up or down (the reference's Organize), on All milestones without a search, for people who see every milestone.
- Not built: the reference's drag-to-reorder dialog. Trashed Milestones came in Phase 190 (Delete now moves milestones to the trash with their tasks), and the column chooser and table settings in Phase 191.
- **Tests:** unit tests for the views, the delay counted for open and completed milestones (in the desk's time zone), the schedule note and the bulk messages; an integration test on real milestones for every view, then the bulk actions: a selection needed, the edit and delete permissions (a team member, a view-only person, someone outside the project), Pick up and Assign for members only and to nobody, Close keeping the "prevent closure with open items" rule and recording the actual end, and Delete leaving the tasks and closing up the order; a browser test for the views and their counts, the schedule notes, Quick add, Close into Completed with delay, Pick up, moving a milestone up, the List view and Delete.

## Phase 177 — A project's task dependency diagram

Seen in the reference on 14 November 2026: the Task Dependency view a project opens from its header (Horizontal View and Vertical View, Save As PDF).

- **The diagram** (`/projects/[id]/dependencies`, from "Task dependency" on the project page): the project first, its milestones next, then their tasks. A task that waits on nothing hangs from its milestone (or the project) by a dashed line; a task with preceding tasks comes after them, with a solid arrow from each one, so a chain of tasks reads along one line. Completed milestones and tasks are struck through with a green dot. Every box links to its page: the project, the milestone, or the task (where the preceding tasks are added and removed, as since Phase 56).
- **Layout** (`src/lib/projects/dependency-graph.ts`, pure): columns go by depth (a task one past the latest of its preceding tasks), rows by a tree in which each task sits under the preceding task right before it; a loop (refused when links are made) and links to tasks the person cannot see are left out.
- **Horizontal view** across the page (the default) or **Vertical view** down it (`?dir=vertical`). The drawing scrolls inside its card when it is wider than the page.
- **What it shows:** what the person's project role lets them see: someone who sees only their own milestones gets those and their tasks, and a task of a milestone they cannot see hangs from the project. Under the drawing, "Which task waits on which" says the same in words.
- **Save as PDF:** a printable copy (`/print/projects/[id]/dependencies`, in the direction chosen) with the Print button, as the time sheet has.
- Not built: dragging boxes, zoom, Reload (the page shows the latest on each visit), and adding dependencies from the diagram itself.
- **Tests:** unit tests for the layout (columns by milestone and by preceding tasks, a chain on one row, a parent centred on its children, hidden and self links and a loop left out, an empty project, boxes across and down); an integration test on a real project for the columns, the arrows and the dashed lines, a milestone lead's narrower diagram, and nobody else's; a browser test from the project page to the diagram, its boxes and arrow, the list in words, the horizontal and vertical directions, and the printable copy.

## Phase 178 — A project page's header

Seen in the reference on 14 November 2026: a project page's Edit and Close, its four view icons, the Actions menu (Add Milestone, Add Task, Add Task from Template, Add Comment, Copy Project, Copy as Project Template, Delete Project), the Add Task from Template dialog and the previous and next arrows. Nothing was saved there (the Close dialog was answered No).

- **Close** beside Edit asks "Do you want to close the project?" and moves the project to the Closed status (the first active completed status when Closed is switched off); once complete, **Reopen** moves it to the status projects start in. Both go through the project's own save, so its closure rules (prevent closure with open items, close the children, actual time from them, actual cost on closure), the actual dates, the notifications and the history apply as when the status is changed on the form. For people who may edit the project.
- **View icons**, as the reference has them: Gantt view (the Gantt chart with this project open), Kanban view (its task board), Resource management (its Resources tab) and Task dependency (Phase 177's diagram).
- **Previous and Next** go to the newer and the older project by number, among the projects the person may see.
- **Actions menu:** Add milestone (the milestone form), Add task (the Tasks tab's form), Add task from template, Add comment (the Comments tab), Copy project, Copy as project template (the copy page's template form, for people who may also change Setup's templates), and Delete, each as the person's project role allows.
- **Add task from template** (`/projects/[id]/tasks/from-template`): the task templates switched on for projects or for every module, ticked one or more at a time, and optionally a milestone. Each becomes a task through the project's own task save, with the template's title, description, task type, group, priority, cost and reminder, its estimate in started hours (projects count hours) and its due day that many hours from now in the desk's time zone. Someone who sees only their own milestones or tasks owns the tasks they add, so they still see them. The Tasks tab then says how many were added.
- Not built: dragging between the views, and the reference's printing of the project.
- **Tests:** unit tests for a task made from a template (fields, started hours, the due day across midnight in the desk's zone, empty fields) and which templates projects offer; an integration test for Close refused by the "prevent closure with open items" rule and then closing with an actual end and history, Reopen, Previous and Next for someone who sees every project and someone who sees their own, and Add task from template (the offered templates, none ticked, templates no longer offered, two tasks under a milestone with the estimate and due day, another project's milestone refused, the add permission); a browser test for Previous and Next, the view icons, the Actions menu, Add task from template, and Close then Reopen.

## Phase 179 — Attachments on problems, changes, releases and projects

Seen in the reference on 14 November 2026: a project's side panel lists its attachments, with a confirmation before one is deleted and a limit per record. Our audit had marked attachments present on problems and changes; they were not (only requests and solutions had them).

- **Where:** the side panel of a problem, change, release and project page has an Attachments section with the count, each file (to download, its size, who added it and when), Remove (asks "Do you want to delete the attachment?") and a drop box with Attach.
- **Storage:** the same Attachment table as request and solution files, with a column for each of the four records (migration `20261214080000_phase179_record_attachments`: four nullable columns, their indexes and foreign keys; no rows change). A file belongs to one record and goes with it when the record is deleted for good. The same limits as everywhere (10 MB a file, 25 MB and 10 files an upload, programs and web pages refused), and at most 50 files on one record.
- **Who:** only technicians. Downloading needs the record's view permission (`src/lib/record-attachments.ts`, `recordAttachmentAccess`, used by the download route); attaching and removing need the record page's own edit rights: the edit scope, and for changes and releases the stage roles too (at any stage, closed ones included). A completed project under "Restrict completed" still takes files: they are not project fields. A trashed record's files are out of reach until it is restored. A file whose owner is unclear (none, or more than one record) is nobody's to download. Remove goes by the file alone: the record comes from the file, never from the request, so the rights on one record never reach another record's files; request and solution files are not removed there.
- **History:** "File attached" and "Attachment removed", with the file names, on each record's History tab (and in Project feeds). Removing a file deletes it from the disk too.
- Attaching on the new and edit forms of these records came in Phase 194. Not built: cloud attachments, and removing request or solution files (request files built in Phase 316, solution files in Phase 317).
- **Tests:** an integration test for who owns a file (one record, a request or solution, none, two), attaching on all four kinds with the uploader and the history, download rights for an editor, a viewer, someone without the module and a requester, the limits (no edit right, no file, a refused type, the 50-file cap), removing by id (a viewer refused, the row and the file gone, the history, a request's file and an unknown id refused), and a trashed project; a browser test for attaching on a project, the download (200, always a download), a refused program, the history, a requester's 404 on the same address, removing, and the same panel on a problem.

## Phase 180 — The purchase order list as the reference has it

Seen in the reference on 14 November 2026: its purchase order list's views, List View and Template View, Column Chooser, Table Settings and New Custom View, and an "Open" sample order (whose Actions offer Submit for Approval). Nothing was saved there.

- **Views,** the reference's (`src/lib/purchases/list.ts`, pure): Draft purchase orders (the reference's "Open": not yet sent for approval), Approval pending, Approved, Rejected, Ordered, Partially received, Received, Invoice received, Payment done, Overdue, Due in the next 7 days, Due in the next 30 days, Closed and Cancelled purchase orders, and All. Ours stay: Open purchase orders (everything not received, closed or cancelled, the default) and Purchase orders to receive (ordered or partly received). Closed was every finished order and is now the Closed status alone, as the reference has it; the older keys in the address still work.
- **Overdue** reads the required-by date as the overdue notice does: approved, ordered or partly received, and the date passed. **Due in the next 7 or 30 days** are those orders due from now to the end of the 7th or 30th day in the desk's time zone.
- **Invoice received and Payment done** read each order's billing as its page does: paid in full when the payments cover the order's total (worked out from its lines, discount, taxes, shipping and adjustment). Payment done is paid in full; Invoice received has an invoice and is not yet paid in full, so an order is in one or the other. The totals are not stored, so these two views look through the matching orders (up to 5,000) and keep the right ones.
- **Layouts:** the List view stays the default and shows PO # and Name, then the person's columns: the reference's Requested by, Vendor, Created date, Required by (with the days late), Status and Total cost first, and Approved by, Closed date, Cost center, Expected date, GL code, Ordered date, Owner, Service request, Site and Updated date to choose from (kept per person). The **Template view** (`layout=template`) shows each order as a card with Status, Vendor, Requested by and Created, its total and its required-by date. The total now counts each line's tax, as the order page does (the list left it out before).
- **Search** over the name, the PO number and the vendor. **Table settings:** sort by PO #, Name, Created date, Required by, Expected date, Ordered date, Closed date or Updated date, either way (empty dates last); 10, 25, 50, 75 or 100 to a page.
- **Custom views,** the Phase 173 builder with the order's columns: Name, Status (the order's own list), Vendor, Requested by, Owner and Approved by (by name), Cost center, GL code, Site, Required by, Expected, Ordered, Closed, Created and Updated dates, and the order's additional fields. Saved views are kept to the purchase list.
- The status labels moved to `src/lib/purchases/labels.ts` (pure), still exported from the purchase service as before.
- Delete and Trashed Purchase Orders came in Phase 192, the list's export in Phase 195, sorting on the total cost (and on status, vendor, owner and requester) in Phase 196. Not built: filtering on the total cost (custom view conditions on it came in Phase 226), and the reference's item-level cost center and GL code (built in Phase 266).
- **Tests:** unit tests for the views (every older key, Draft for the reference's Open, the overdue and next-days windows), paid in full against the order's total (a payment matching an invoice short of the total is not), the two billing views never both, the sort columns, the default columns and the catalogue; an integration test on real orders for every status view, overdue and the next 7 and 30 days, the billing views with real invoices and payments, conditions on status, vendor, owner and requester by name, an empty date and an additional field, a saved view kept to its list, and the List view columns per person; a browser test for the views, the List view with the column chooser and the total with tax, sorting by name, the Template view, and a custom view on status.

## Phase 181 — Attachments on each milestone and each project task

Seen in the reference on 14 November 2026: a project's milestone page and a project task's page each have their own Attachments in the side panel. The user asked for a file option on each milestone and task, apart from the project's own files.

- **Where:** the side panel of a milestone's page (`/projects/<id>/milestones/<milestone>`) and of a project task's page (`/tasks/project/<task>`) has the Phase 179 Attachments section: the count, each file to download (size, who added it, when), Remove after asking, and the drop box with Attach. The project's panel keeps the project's own files only; nothing is shared between the three. Request, problem, change and release tasks have no files yet (their task page shows no panel).
- **Storage:** the same Attachment table, with a column for a milestone and one for a project task (migration `20261214090000_phase181_milestone_task_attachments`: two nullable columns, their indexes and foreign keys; no rows change). A file still belongs to exactly one record; one with two owners is nobody's to download. The same limits as everywhere, and at most 50 files on one milestone or task.
- **Who:** checked as the milestone's or task's own page is (`src/lib/record-attachments.ts`): the person must see it in the project (a role limited to its own milestones sees those and their tasks; a role limited to its own tasks sees those, and the milestones), downloading needs that, and attaching and removing need the project role's milestone or task edit right. Editing the project is not editing its tasks: a coordinator with the project edit right but no task edit right reads a task's files and cannot add any. Only technicians, as before; a trashed project's milestone and task files are out of reach until it is restored. A closed milestone or task still takes files (they are not fields, as Phase 179 decided for completed projects).
- **History:** "File attached" and "Attachment removed" with the file names, on the milestone's and the task's History tabs.
- **Deletes:** deleting a milestone or a task (its page, the Milestones tab's bulk Delete, or the project's Tasks tab) removes its files, rows and stored files; the confirmations say so. A deleted milestone's tasks keep their own files.
- The Phase 179 panel's file line had lost a space before the uploader's name; fixed.
- Files on request, problem, change and release tasks came in Phase 188, attaching on the milestone and task forms in Phase 194. Not built: files in project templates.
- **Tests:** an integration test for who owns a file (a milestone's, a task's, never also the project's), attaching on two milestones and three tasks with the history on the right page and the project's list untouched, access by role (a milestone lead edits their milestone's files and reads its tasks', a doer edits their own task's and reads milestones', a coordinator attaches to the project but not to a task or milestone, an outsider, a requester and a missing task get nothing), removing (another's task file refused, one's own removed from disk with the history), a closed task still taking a file, a deleted task and milestone taking their stored files with them while the milestone's tasks keep theirs, and a trashed project; a browser test for attaching on a milestone and a task, the downloads, both History tabs, the project's panel staying empty, a requester's 404s, removing, and deleting the milestone with its file.

## Phase 182 — A project's Tasks tab as the reference has it

Seen in the reference on 14 November 2026: a project's Tasks tab with its views (All Tasks, My Tasks, My Pending Tasks, My Completed Tasks, then each milestone), Quick Add, Add Task, Delete, Close, Trigger, Pick up, Assign Owner and Assign Milestone on the selected tasks, the Template view's cards (Status, Priority, Owner, Scheduled End Time, then Milestone and Progress), the List View with its Column Chooser (Status, Priority, Owner shown; % Completed, Actual End and Start Time, Additional Cost, Created By, Created Date, Group, ID, Maintenance, Milestone, Scheduled End and Start Time, Task Template, Task Type and WorkLog Timer to choose), and Table Settings (sort by column, 10 to 100 records a page). Nothing was saved there.

- **Views** (`src/lib/projects/board.ts`, shared with the task board): All tasks, My tasks, My pending tasks and My completed tasks, each with its count, and "Tasks of" a milestone the person sees. The view, the sort and the order stay in the address and follow the person between the layouts.
- **Layouts** (`src/app/(console)/projects/[id]/tasks-tab.tsx`): the **Template view** (the default) shows each task as a card with its status, priority, owner and scheduled end (red when overdue), its milestone and its progress; the card opens to the task's own form as before. The **List view** (`layout=table`) shows the title and each person's columns (the reference's three first; % completed, actual end, actual start, additional cost, created by, created date, group, milestone, scheduled end, scheduled start and task type to choose; kept per person as on the other lists). The **Board** is the Phase 149 task board.
- **Quick add:** a title only, added through the task form's own save. Someone whose role shows only their own tasks or milestones owns what they add; in a milestone's view the task goes to that milestone.
- **On the selected tasks** (`src/lib/projects/task-bulk.ts`), each task going through its own page's or the board's code (closure rules, the project's rules, notices, history, its files on delete): **Close** (completed, 100 %), **Pick up** (for members of the project), **Assign owner** (a member, or nobody; not offered to a role that sees only its own tasks, and refused if it would hand one away), **Assign milestone** (one of the project's milestones the person sees, or none; someone limited to their own milestones cannot move a task out of them), and **Delete** (asks first; needs the delete right). Tasks of another project, or that the role does not show, are left out. The message says how many were done and why the others were not ("1 task(s) moved. 1 could not be moved: This task is complete ..."); closing a closed task or picking up one's own changes nothing and is not counted.
- **Table settings:** sort by title, scheduled end or start, % completed, actual start or end, additional cost, created date, owner, priority, status (in its workflow order) or task type, either way (empty values last); without a choice the tab keeps its own order (scheduled start, then task order). 10, 25 (the default), 50, 75 or 100 to a page, with paging.
- The column chooser's save now refreshes a list inside a record page (its route pattern with the page type).
- Not built: Trigger (custom actions on tasks), the reference's ID, Maintenance and WorkLog Timer columns and sorts (WorkLog Timer came in Phase 235), sorting on the task template (its column came in Phase 187, its sort in Phase 217), Add Task as a dialog (the tab keeps its "Add a task" form), and the 10-row default page. Refresh frequency came in Phase 193.
- **Tests:** unit tests for the sorts (status in its workflow order, task type, empty values last, no sort for the tab's own order), the layouts, the page bounds and the bulk messages; an integration test on real tasks and project roles for the rights needed (task edit or delete, a watcher and an outsider refused), Close with another project's task and an unknown id left out and a closed task not counted, Pick up for members only and within what the role shows, Assign owner to members only and never away from a doer, Assign milestone within the project and the person's milestones, a project rule's refusal reported in the message, and Delete; a browser test for Quick add, the view counts, Assign milestone and a milestone's view, Pick up, Assign owner, Close, the completed and pending views, the List view keeping the view, the column chooser, sorting by title in both views, Delete after asking, and the board layout.

## Phase 183 — The task dependency rule

Seen in the reference on 14 November 2026: its task pages carry the message "Due to task dependency, task status can not be Closed. Please review task dependency." and, for a bulk close, "Task closure partially successful". Our task dependencies (Phase 56) only told the owner when the tasks it waits on were finished; closing a task before them was allowed.

- **The rule** (`src/lib/tasks/dependency.ts`): a task cannot be closed while any task it waits on is still open (not completed or canceled). The message names the open ones, three at most: "This task waits on "Order racks", which is still open. Close it first, or remove it from the task's dependencies." Starting the task early (in progress, or some % done) stays allowed.
- **Where:** in each kind of task's own save, where the task closure rules are checked: request tasks, problem, change and release tasks, and project tasks. So it holds for the task page's Close, a task's form (status, or 100 % on a project task, the message under the field), the task board and the Activities board, and the project Tasks tab's Close. As with the closure rules, it holds back people, not the system (automation, and a project or milestone closing its tasks under "Auto-close child entities").
- **Bulk Close on a project's Tasks tab** goes round again while it gets somewhere: a task selected along with the tasks it waits on closes once they have, so a whole chain closes whatever the order picked; the others are reported ("1 task(s) closed. 1 could not be closed: This task waits on ...").
- The task page's Task dependency tab now says so ("It cannot be closed until every task it waits on is closed or canceled").
- Not built: a check when a task it waits on is reopened after this one closed (the reference does not either, as far as seen).
- **Tests:** a unit test for the message (one, two, three and more open tasks); an integration test on request, change and project tasks for Close refused while both tasks it waits on are open, then while one is, and allowed once the other is canceled; starting early, and the system not held back; a project task's form (the message on its % complete), the board's move to Completed, and the Tasks tab's Close with the dependent task selected first (one closed, one reported) and a whole chain (both closed); a browser test for the refusal on the task page with its reason, the status staying Open, and the chain closing from the Tasks tab.

## Phase 184 — A milestone's page as the reference has it

Seen in the reference on 14 November 2026: a milestone's page with Edit, Close and Delete Milestone, an Actions menu with Add Task, Add Task from Template and Add Comment, Previous and Next, and a side panel with the milestone's ID, status, priority, order, owner, attachments, due date, progress ("18 days delay"), tasks, My Tasks (total, pending, completed), Associated Project and Associated Release (Detach). The "Follow" button on its pages (and on every page) is the announcement banner's (Phase 35), not a follow of the project, milestone or task, so there is nothing to build for it.

- **Actions** (`src/app/(console)/projects/[id]/milestones/[milestoneId]/page.tsx`): **Add task** opens the project's Tasks tab in this milestone's view, its "Add a task" form with this milestone chosen; **Add task from template** opens that page with this milestone chosen; **Add comment** opens the milestone's Comments. The first two for people who may add tasks. Delete milestone stays in the menu.
- **Previous and Next** go through the milestones the person sees, in the project's milestone order.
- **Side panel:** **Progress** (the Milestones tab's note: "On schedule" or "3 days delay"); a **My tasks** card with the person's own tasks in the milestone (total, pending, completed); **Associated project**; and **Associated release**: the releases the milestone started that the person may see (linked from the release's page, Phase 127), each with **Detach** for people who may edit the milestone (`src/lib/projects/milestone-release.ts`; the release's history and the project's notes record it, and the people concerned are told, as when the release unlinks it).
- The project Tasks tab's "Add a task" form takes the milestone of the view it is in (a milestone's view).
- The Milestones tab's Close, Pick up and Delete are named apart from the project page's own Close and Delete ("Close selected milestones"), as the Tasks tab's are.
- Delete Milestone as its own header button came in Phase 197. Attaching a release is done from the release's page; the reference's milestone page has no Attach either (checked in Phase 196).
- **Tests:** an integration test for Detach (refused without the milestone edit right, without seeing the release, and on a milestone the person's role does not show; then done, with the release's history, the other milestone's link kept, and refused once gone); a browser test for Previous and Next through three milestones (none before the first or after the last), the delay and On schedule, the side panel's cards, Add task with the milestone chosen and the task under the milestone, Add task from template with the milestone chosen, and Add comment.

## Phase 185 — A project's Members tab as the reference has it

Seen in the reference on 14 November 2026: a project's Members tab listing Name, Role, Email and User Status (Active), with Add Member, Delete, Assign Project Role and Assign User Status (Active, InActive) on the selected members. Its help says an inactive member is "kept in the bench": their milestones and tasks can be given to other members, and they can be reinstated by making them active again.

- **User status** (migration `20261214100000_phase185_project_member_status`: one column, every existing member active): an inactive member stays on the project with their role but is on the bench. Their project role gives them nothing (the project is not theirs to see or work on through it, and "My projects" leaves it out), they are not offered as the owner of a new task or milestone, and they cannot be made one (the task board, the Tasks and Milestones tabs' Assign owner, the milestone form). A task or milestone they own keeps them (shown "(inactive)" on its form) until someone else takes it over. Status change notices go to active members only. The project manager stays active, and a member who becomes the manager is made active (`setMemberStatus`, `src/lib/projects/service.ts`). The history records each change.
- **The Members tab** (`src/app/(console)/projects/[id]/members-tab.tsx`): Name (the manager marked), Role, Email and User status, and on the selected members **Delete** (asks first), **Assign project role** and **Assign user status**, for people who may manage the members (`src/lib/projects/members.ts`). Only the project's members are taken; the manager is never removed or made inactive, and the message says why ("1 member(s) removed. 1 could not be removed: The project manager stays a member ..."). The form that adds a member or changes one's role stays below.
- Removing a member whose account has been switched off is now allowed (it was refused as "Choose an active person"); adding one, or changing a role, still needs an active account.
- Not built: the reference's Member Hierarchy Diagram, and unassigning an inactive member's open tasks automatically. (Phase 323 hands them over in one step, when someone chooses to.)
- **Tests:** unit tests for the bulk actions and their messages and the owners offered (active first, then those on the bench, marked); an integration test for the bench (no access through the role, back when active, the history), the manager kept active, a new owner refused while an existing owner is kept, the manager made active again, and the bulk actions (rights, a role given only to members, the status never the manager's, removing members including one whose account is off, never the manager); a browser test for the columns, setting a member inactive and the owner list without them, active again, another role, and Delete with the manager kept.

## Phase 186 — A project template's members, settings and task dependencies

Seen in the reference on 15 November 2026: a project template is edited like a project, with Details, Milestones, Tasks, Members and Settings tabs and a Task Dependency view. Members are people with a project role (Add Member with a role, Delete and Assign Project Role on the selected ones; Name and Role listed). Settings are the project's nine schedule and closure switches. Template tasks have an owner. A project made from the template got the template's members in their roles and its settings as they were, Strict included, although the template's tasks had no dates. "Copy as Project Template" carried every member of the project across in their role, the manager too.

- **Storage** (migration `20261215090000_phase186_project_template_members`: a `settings` column, every template's rules off, and a `ProjectTemplateMember` table, empty): members by person with a project role, gone with the template or the account; a project role held by a template member cannot be deleted (Setup > Project roles lists how many template members hold each role under its project members, the role's Delete warns that it is in use, and the refusal says how many hold it). Two switches turned on at the same moment both stay on (the template row is locked, as a project's is). A template task may name its owner (a member, by user id) and the tasks it waits on (their positions in the template's list, so two tasks may share a title).
- **The template page** (`src/app/(console)/admin/operations-templates/[id]/page.tsx`): the Tasks box takes an owner as a sixth field, by the member's email (or a name no other member has); naming someone who is not a member is refused, and a new template says to save it and add members first. A new **Task dependencies** box takes "task; the task it waits on", one per line, by title or by "#3" (the line in the Tasks box as the admin sees it, blank lines counted) when two tasks share a title or a title reads like "#3"; unknown titles, a shared title, an empty line, a task waiting on itself, more than two names on a line and tasks that would wait on each other are refused (`src/lib/projects/templates.ts`). The box shows the waits back the same way, so saving a template unchanged keeps them. Once the template is saved, **Members** (Name, Role, Email; Delete and Assign project role on the selected members; the form that adds a member or changes one's role; a removed member no longer owns the template's tasks) and **Settings** (the project Settings tab's switches, saved at once, Auto-close and Prevent closure excluding each other) follow (`src/lib/projects/template-members.ts`). A **Task dependency** button opens the template's diagram, across or down, as a project's (Phase 177).
- **A project made from the template** (`applyTemplate`, `src/lib/projects/service.ts`): the template's members join in their roles and are told, as when added on the Members tab; the project manager chosen on the form keeps the manager role; people whose accounts are switched off are left out, and a role switched off since gives way to the default member role. The rules are copied as they are (Strict too, as the reference does, even onto undated tasks). Tasks take the owner the template names when that person is a member of the new project, and the same waits; Aggregate effort is worked out once the tasks are in. The New project page says how many members join.
- **Copy as project template** (`src/lib/copy-records.ts`) now carries the active members in their roles (the manager too; not those on the bench or whose account or role is switched off), the task owners among them, which task waits on which, and the project's rules.
- The project Settings tab's switches moved into a shared panel (`src/components/project-rules-panel.tsx`) that both pages use.
- Not built: tabs on the template page (it stays one page with sections), saving the template's diagram as PDF, and editing a template task's priority, type or other task fields (the Tasks box keeps its six).
- **Tests:** unit tests for owners by email or unique name, the refusals, the dependencies box both ways (titles and "#n", blank lines counted, a title reading like "#2"), loops, stored waits that point outside the list or loop, and the diagram's input; an integration test for template members (roles, an active person and role needed, removal clearing their tasks' ownership, the bulk actions, a role held not deletable), the settings (one at a time, the exclusive pair, two at the same moment), the project made from the template (roles, the manager kept, switched-off people left out, the default role, the notices, the rules with Strict, the effort, owners only when members, the waits) and the copy back as a template (members on the bench, with a switched-off account or role left out, an owner carried); a browser test that builds a template with a refused loop, a refused owner, a member, an owner and a rule, checks its diagram, and makes a project from it with the member, the rule, the waits and the owner.

## Phase 187 — A task's page as the reference has it

Seen in the reference on 15 November 2026 (a project task and a request task): the task page's side panel lists the ID, Task Template ("Default Task"), Status, Owner, Priority, Task Type, Attachments, Progress ("12 days 5 hrs 57 mins delay", or "No due date set" without a scheduled end, open or closed), Task Order, % Completed, the WorkLog Timer (project tasks) and the Associated Project and Milestone, or the Associated Request. Its Task Details add Additional Cost, Task Type, Notify Before Schedule Start and Estimated Effort. Its Edit Task form starts with the task template.

- **Storage** (migration `20261215100000_phase187_project_task_template`: one nullable column with its index, no rows change): a project task remembers the task template it was added from (the project's and the milestone's Add task from template). A copy of the project with its plan names the same templates; deleting a task template only clears the name from its tasks, and one deleted while its tasks are being added is held until each is in, or not named once gone. Request tasks already kept theirs; problem, change and release tasks came only from their record's templates then, and keep the task template they are added from since Phase 198.
- **The side panel** (`src/app/(console)/tasks/[kind]/[id]/page.tsx`): Task template (request and project tasks; "—" when added by hand), Status, Owner, Group, Priority, Task type, Due by (request and work tasks, "—" when empty), **Progress** (`src/lib/tasks/progress.ts`: how far ahead of the scheduled end, or the due date when there is no scheduled end, or a "delay" past it, in days, hrs and mins; a project task's due date is a calendar day, so it is on time until that day ends where the person is, as the project's Summary and Milestones count it; a finished task is measured at its actual end, else when it was completed, else, a task canceled with neither, when it was last changed, so it stops ageing; the reference was not seen for finished tasks), **Task order** (`taskPosition`, `src/lib/tasks/order.ts`: its place among the record's tasks as the record keeps them, a change's or release's within its stage, a project's by task order), % completed, **Worklog timer** (the person's own timer, for people who may work on the task), and the **Associated** project and milestone (the milestone a link only for someone whose project role shows it), or the associated request, problem, change or release.
- **Task Details:** scheduled and actual dates, Due by, Owner, Group, Priority, Status, Additional cost (in the desk's currency), Task type, Notify before scheduled start and end ("Never" when off), % completed and Estimated effort.
- The project Tasks tab's List view has a **Task template** column (not shown by default).
- Not built: the reference's numeric task ID (tasks here have no number), choosing or changing a task's template on its edit form, and the project task form following the template's task layout (project task forms keep the default layout).
- **Tests:** unit tests for the progress text (days, hrs, mins, singular, ahead, delay, on schedule, no date, a finished task, a project task's due day in two time zones, the scheduled end before the due date, a canceled task that stops ageing); an integration test for the template remembered, not settable by a form, read by the task page, carried by a copy, cleared with the template and not named when deleted before the task is added, and for the task order of request tasks (after a move), a change's stages and a project's ties; a browser test for a project task added from a template in a milestone (the panel's rows, links, the timer, the details, the List view column) and for a request task's associated request and order.

## Phase 188 — Files on request, problem, change and release tasks

The reference's task page lists the task's Attachments on every kind of task (seen on a request task in Phase 187). Phase 181 gave project milestones and tasks their own files; this phase does the same for request tasks and for the tasks of problems, changes and releases.

- **Storage** (migration `20261216090000_phase188_task_attachments`: two nullable columns with their indexes, no rows change): a file in the shared Attachment table may belong to one request task or one problem, change or release task, still one owner per file; a file that names a task and anything else is nobody's to download.
- **Access** (`src/lib/record-attachments.ts`): the task's files are reached as its page is: someone who may view the record sees the task and downloads its files, someone who may edit the record (a change or release also by its stage roles, and only while it is open, as its tasks are) attaches and removes them. Technicians only: a request's requester never gets a task's file, whatever the address. A closed task still takes files, as a project task does.
- **The task page** shows the Attachments panel on every kind of task, with the history on the task's History tab ("File attached", "Attachment removed"); deleting a task asks about its files too.
- **Deleting a task** (from its record's Tasks tab or its own page) removes its files, the stored files once the delete is done. Requests, problems, changes and releases are moved to the trash, not deleted, so their tasks' files stay with them, as the records' own files do. The one place records are deleted for good, Setup's Remove sample data, leaves stored files on disk for the records' own files as for their tasks' (not changed here).
- **Tests:** an integration test for whose file it is, attaching on each kind with the history, access by view and edit rights, a requester refused, a gone task or the wrong kind refused, removal only by editors, a closed task taking files, and the stored files going with a task deleted from the request, the problem and the task's own page; a browser test for a request task's file (attach, download, history, the request's own files apart, a requester refused, remove) and a problem task's file going with the task deleted from its page.

## Phase 189 — Deleting projects for good

Seen in the reference on 16 November 2026: its Trashed Projects view has Restore and Delete, says "Projects in the trash will be deleted automatically after 30 days.", and lists each project's Deleted Time. Delete asks "Do you want to delete selected project(s)?" and the projects are gone for good. Phase 175 built the trash with Restore only.

- **Storage** (migration `20261216100000_phase189_project_trash_time`: one nullable column; no rows are deleted by it): a project records when it went to the trash, and Restore clears it. Projects already in the trash when the migration runs get that moment, so they keep the full 30 days.
- **Delete on the Trash** (`deleteProjectsForGood`, `src/lib/projects/service.ts`): the selected trashed projects the person may delete (their delete scope, checked on the trash as Restore is) go for good, after asking, with their milestones, tasks, members, links, comments and the time logged on them (people's time sheets lose that time), the stored files of the project, its milestones and its tasks, and the task timers. Each project's row is locked first, so one restored at the same moment is left alone. A "Deleted for good" history row outlives the project in Setup's audit log. The bulk action does nothing for an unknown operation.
- **The purge** (`purgeTrashedProjects`, the worker's daily `projects.purge-trash`, as contracts have had): projects trashed more than 30 days ago go the same way, by the system. A project trashed without a time (by hand) is never purged.
- **The Trash view** says the trash empties itself after 30 days and has a Deleted time column ("—" for none), in the Template and List views.
- **Tests:** an integration test for the trash time set and cleared, Delete refused for a live project, for someone without delete rights and for a project restored meanwhile, everything a deleted project takes with it (milestones, tasks, logged time, timers, every stored file) with the history row, and the purge taking a project trashed 31 days ago but not 29 days ago or without a time; a browser test for the note, the Deleted time column, Delete with nothing selected, then for good after asking, and the project's page gone.

## Phase 190 — Trashed milestones

Seen in the reference while checking this phase: a project's Milestones tab has a Trashed Milestones view next to its other views, with Restore and Delete, a filter on when the milestones were deleted (All, Last 24 hours, This week, Last week), the note "Milestones in the trash will be deleted automatically after 30 days.", and each milestone's tasks and Deleted Time. Deleting a milestone warns that its dependencies and its association with releases are removed. Until now a deleted milestone went for good at once and its tasks stayed on the project without one.

- **Storage** (migration `20261216110000_phase190_milestone_trash`: two nullable columns; no rows change): a milestone records when it went to the trash, and each of its tasks is marked with the same moment.
- **Delete** (the Milestones tab's bulk Delete and Delete on the milestone's page, `deleteMilestone` in `src/lib/projects/milestones.ts`) now moves the milestone to the trash with its tasks, after asking. Their comments, files and logged time stay for a restore. What ties them to the rest of the desk goes: dependencies between its tasks and tasks outside it (those inside it stay), its links to releases, and the timers running on its tasks. The live milestones close up their order, added-up effort is worked out again when that rule is on, and the project's history says "Milestone moved to the trash". The milestone row is locked before its tasks are marked, and a task saved into it at the same moment holds the same row, so the task either goes with it or is refused; a task moved out at the same moment stays out.
- **Trashed milestones** (`mview=trash`, for people whose project role may delete milestones, narrowed to their own milestones when the role sees only those): the milestones in the trash, newest first, with Owned by, Tasks and Deleted time, the period filter (weeks start on the desk's first weekday, in the viewer's time zone) and the 30-day note. Their pages are gone while they are in the trash, so they are not links. **Restore** brings each back with the tasks that went with it, last in the milestone order ("Milestone restored from the trash"). **Delete** asks, then removes them for good with their tasks (and those tasks' dependencies, timers and files), comments and files; time logged on their tasks stays on the project, as when a task is deleted ("Milestone deleted for good", which outlives the milestone).
- **The purge** (`purgeTrashedMilestones`, the worker's daily `projects.purge-milestone-trash`, listed in Setup's system log): milestones trashed more than 30 days ago go the same way, by the system.
- **While in the trash** a milestone and its tasks are left out of everything else, through the shared filters `LIVE_MILESTONE` and `LIVE_TASK` (`src/lib/projects/trash.ts`) on every reader: the project page and its tabs (plan, milestones, tasks, board, summary, Gantt chart, dependencies, resources), the project list's counts and progress, the Gantt and resources pages, My Tasks and the Activities queue, Project feeds (the project's own lines stay), a task's page, its order and its files, the milestone page, its edit form and time sheet, release pages and their milestone pickers, the start, end and overdue reminders, the project rules (strict schedule checks, auto-schedule, auto-close, "prevent closure", actual time and cost, added-up effort), the open-task count behind "all tasks completed", copying a project and Save as template. Nothing can be added to, moved into, linked to or logged on a trashed milestone or task.
- **Tests:** unit tests for the periods and the 30-day cut-off; an integration test for Delete (tasks marked, inside dependencies kept, outside ones, release links and timers dropped, files kept, the order closed up, the bulk message), the trash list and its period, the trash refused to a role without the delete right, Restore (last in the order, the task's page back), Delete for good (tasks, comments and files gone, logged time kept on the project, the history row) and the purge (31 days ago, not 29), and a guard test that runs every reader above against one live and one trashed milestone with tasks and checks the trashed ones never come back; the Phase 49, 72, 176 and 181 tests now expect the trash instead of a hard delete. A browser test for Delete asking and moving a milestone with its task to the trash, the trash view with its count, columns, periods and note, Restore, Delete from the milestone's page, and Delete for good after asking.

## Phase 191 — The Milestones tab's columns and table settings

Seen in the reference while checking this phase (nothing was saved there): a project's Milestones tab in its List View keeps Title, Status and Priority and has a Column Chooser offering Owned by (on), Actual End, Actual Hours, Actual Start, Created By, Created Time, Estimated Hours, Milestone ID, Milestone Order, Projected End, Schedule End and Schedule Start. Its Table Settings set Records Per Page (10 to 100), Sort By Column (Title, Status, Priority, Owned by, Created By and Time, Milestone Order and ID, the schedule, actual and projected dates, estimated and actual hours) and a Refresh Frequency.

- **Created by** (migration `20261216120000_phase191_milestone_created_by`: one nullable column, filled for existing milestones from the "milestone created" line of their history; no rows are deleted): the person who added a milestone on its form or by Quick add, made the project from a template, or copied the project. Template and copy milestones made before this phase have no history line and stay empty; a deleted account leaves it empty.
- **Column chooser** on the List view (`src/lib/list-columns.ts`, list `projectMilestones`, kept per person like the other lists): Title, Status and Priority always, then Owned by, Schedule end and Tasks (on by default, as the List view showed them since Phase 176), and Actual end, Actual hours, Actual start, Created by, Created time, Estimated hours, Milestone order, Projected end and Schedule start to choose and order. Milestones here have no number, so the reference's Milestone ID is not offered.
- **Table settings** on both layouts, as the Tasks tab has them: sort by any of the reference's columns that have a field here, either way, empty values last (`MILESTONE_SORT_COLUMNS` and `sortMilestones` in `src/lib/projects/milestone-list.ts`, pure), and 10, 25, 50, 75 or 100 milestones to a page with paging (25 by default, as elsewhere here). With no column picked the tab keeps the milestone order. The settings live in the address (`msort`, `mdir`, `msize`, `mpage`), named apart from the Tasks tab's on the same page, and follow the views, search and layouts; Table settings takes the names it is given. The milestone order's arrows show only in that order (all milestones, no search, no sort), and work across pages.
- **Actual start and end** show their day in the viewer's time zone, in the List view and on the milestone's Details tab: closing a milestone records the moment it closed, and those dates came out as the UTC day before, so a milestone closed early in the morning in India showed the day before, beside a delay note that already counted in the desk's zone. Schedule and projected dates stay calendar days as entered.
- Not built: the reference's Milestone ID (milestones have no number) and its 10-row default page. Refresh frequency came in Phase 193.
- **Tests:** unit tests for the sorts (both ways, empty values last, status and priority by their own order, people by name, ties kept), the page kept in range, and the column set with its defaults; an integration test for Created by from the form, Quick add, a template and a copy, unchanged by an edit, filled for older milestones from their history, emptied with a deleted account, and the columns per person with the defaults and Reset; a browser test for the default columns, choosing Actual end, Created by and Milestone order, a milestone closed today showing today's date, sorting by title in both layouts with the arrows gone, sorting by schedule end both ways, the arrows back in the milestone order, and Reset.

## Phase 192 — Trashed purchase orders

Seen in the reference while checking this phase: its purchase order list has Delete beside New Purchase Order, and an order's page has Delete beside Edit; both ask "Are you sure you want to delete the Purchase Order(s)?", for orders in any status (an Open and a Pending Approval one were tried). The Trashed Purchase Orders view, last among the list's views, has Restore ("Are you sure you want to restore the selected Purchase Order(s)?") and Delete (asked the same way), says "Purchase Orders in Trash will be automatically deleted after 30 days from the time of deletion", and lists PO #, Name, Deleted Time, Requested by, Vendor, Created Date, Required By and Status. The four sample orders deleted while checking were restored. Until now orders here could only be cancelled.

- **Storage** (migration `20261216130000_phase192_purchase_trash`: one nullable column; no rows change): an order records when it went to the trash, and Restore clears it.
- **Delete** (the list's toolbar on the selected orders, and the order page's header): after asking, the orders the person may delete (their purchases delete scope, until now unused) go to the trash in whatever status they are in, with "Moved to the trash" in their history. Nothing else about them changes.
- **In the trash** an order is out of everything: the scope every purchase reader goes through (`purchaseWhereFor`) leaves trashed orders out, so the list and its views, custom views, search, reports, the order and edit pages (not found), a request's and a contract's purchase orders, an asset's link to the order it came on, and the overdue and payment-overdue notices skip them. It takes no step either: sending for approval, deciding, ordering, receiving, closing, cancelling, invoices and payments, notes, reminders, mails and edits are refused. The status changes check it in the same statement, and receiving under the order's lock, so one made at the very moment of Delete cannot land on a trashed order.
- **Trashed purchase orders** (`view=trash`, for people who may delete orders, within their delete scope): the reference's note with our 30 days, the latest deleted first unless a column is picked, and a Deleted time column after the name in the List view (and last in the Template view). The orders' pages are gone while they are in the trash, so their numbers and names are plain text there (record cards can now leave out their link). **Restore** brings orders back as they were ("Restored from the trash"). **Delete** asks, then removes them for good with their lines, approval steps, invoices, payments, notes and contract links; assets received on them stay, without their link to the order line; a "Deleted for good" row outlives the order in Setup's audit log.
- **The purge** (`purgeTrashedPurchases`, the worker's daily `purchases.purge-trash`, in Setup's system log): orders trashed more than 30 days ago go the same way, by the system.
- **Tests:** unit tests for the trash as the last view; an integration test for Delete in any status within the delete scope (none for a viewer, only one's own with an own-orders scope, nothing twice), the trash scope, a trashed order refusing a step, receiving, an invoice, a note, a reminder and an edit, no overdue notice for a trashed order, Restore (scope, as it was, history, nothing to restore or delete once back), Delete for good taking the lines, approvals, invoices, payments (one paid against an invoice) and notes with a history row, and the purge (31 days ago, not 29, by the system); a browser test for Delete on the list after asking, the order's page gone, the trash view with its note, Deleted time and no links, Restore, Delete on the order's page, and Delete for good with nothing selected and then after asking.

## Phase 193 — Refresh frequency in Table settings

Seen in the reference while checking this phase: the Table Settings of its project list, purchase order list and a project's Milestones and Tasks tabs end with Refresh Frequency (Never, 3, 5, 10, 15 and 30 Minutes), Never by default. A choice takes effect at once, is still there after a reload, and is kept apart for each list (3 minutes on the project list left the purchase order list on Never). The project list's choice was put back to Never afterwards.

- **Storage** (migration `20261216140000_phase193_list_refresh`: one nullable column on the user; no rows change): each person's choice per list, beside their columns (`src/lib/list-refresh.ts`, pure, and `src/lib/list-refresh-store.ts`). Never leaves the list out, and what is stored that is not one of the choices, or names another list, reads as Never and is dropped at the next save. A save locks the person's row first, so two lists saved at the same moment both stay.
- **Table settings** (`src/components/table-settings.tsx`) on the seven lists that have them (projects, problems, changes, releases, purchase orders, and a project's Tasks and Milestones tabs) end with **Refresh frequency** and its own Save, under the sort and page settings, which stay in the address as before. The message says "Refreshes every 3 minutes." or "Refresh turned off."; the settings icon is highlighted while one is on. The board layouts have no Table settings and do not refresh.
- **The refresh** (`src/components/list-refresher.tsx`): every so many minutes the list's data is fetched again in place (Next's router refresh), so the address, the view, the search, the layout, the scroll position and anything typed stay. A refresh that comes due waits, and tries again 15 seconds later, while a menu of the page is open, rows are ticked for a bulk action, or the cursor is in a field (the search, Quick add, a form), so nothing closes or is lost under the person; in a background tab it waits until the tab is looked at again. On a project page only the open tab's list refreshes.
- **Trashed projects** are no longer links: their pages are gone while they are in the trash (Phase 189), so the trash shows each project's number and title as plain text in both layouts, as the purchase order trash does (Phase 192).
- Not built: a refresh on the lists without Table settings (Activities and the others; the request list got Table settings with its refresh in Phase 213), and taking a choice the moment it is picked, as the reference does (ours has its Save).
- **Tests:** unit tests for the choices and their labels, reading them from a form or the store, the seven lists, each person's choice per list (Never for none, junk dropped, Never leaving the list out) and when a due refresh waits (a background tab, an open menu, ticked rows, typing); an integration test for the choice kept per person and per list, replaced and cleared, three lists saved at the same moment, the columns and the refresh leaving each other alone, and junk or a missing person ignored; a browser test, with the browser's clock moved on, for the reference's choices, the choice kept across a reload and apart from the purchase list, a project added elsewhere appearing after 3 minutes with nothing done, ticked rows and an open menu holding the refresh back until they are cleared, a background tab waiting and refreshing once it is shown again, and Never stopping it. The Phase 189 browser test checks that the trash links to no project in either layout.

## Phase 194 — Files on the new and edit forms

Seen in the reference while checking this phase (nothing was saved there): its New Problem, New Change, New Release and New Project forms, the Edit Problem form, a project's Add Milestone and Add Task dialogs, and a request's Add Task dialog each have an Attachments box ("Drag and drop files here"). The problem seen on the edit form had no files, so how the reference lists or removes a record's files on its edit form was not seen. Until now files here could only be attached from a record's page (Phases 179, 181 and 188).

- **The box** (`src/components/form-attachments.tsx`): Attachments, with the usual drop box, at the end of the problem, change, release, project and milestone forms (new and edit), and on every task form: a project's "Add a task" and each task's edit form on its Tasks tab, a request's and a problem's, change's or release's Add task and Edit details on their Tasks tabs, and the task page's Edit. On an edit form each file already there is listed (to download, with its size) with a **Remove** tick; ticked files go when the form is saved. Problem, change and release task forms follow the project task form here; the reference's own were not opened.
- **Checked before anything is saved** (`checkFormFiles`, `src/lib/record-attachments.ts`): only technicians; on an existing record the right to change its files, as its page's Attachments panel decides (the record's edit rights, for changes and releases the stage roles too, for milestones and tasks the project role's rights); every ticked file must be this record's own (one owner, Phase 179), so a file of another record, or an unknown one, refuses the save; the usual limits (10 MB a file, 25 MB and 10 files a save, programs and web pages refused); and at most 50 files on the record once the ticked ones are gone and the new ones are in (`src/lib/form-files.ts`, pure). A refused file comes back under Attachments with what was typed kept, and nothing is created or changed. A new record takes its creator's files without the edit check: creating it is enough, as on the reference's New forms, so someone who may add a change but not edit it at its first stage still gets their files on it.
- **The save** (`saveWithFormFiles`): the new files are written first and go again if the record's save is refused. Once the record is saved, one transaction attaches them to the record that save names (never an id from the form) and removes the ticked files that are still its own; their stored files go after it commits. The record's History tab (a task's own, a milestone's, Project feeds for a project) says "File attached" and "Attachment removed" with the names. A save with no file picked or ticked writes no file history. Should the files fail to go on after the record is saved (a database failure), the written files go again and the error page follows; the record stands without them.
- A Tasks tab reads every task's files for its edit forms in one query (`filesByRecord`).
- Not built: cloud attachments, files on the plan tab's quick Add milestone and the Tasks tab's Quick add (a title only, as before), and files in project templates.
- **Tests:** unit tests for reading the box (empty picks and other fields left out, ticks once each, at most 50) and the cap counting the ticked files as gone; an integration test for a new problem with two files and the history, a change's creator without the edit right getting their files on create but not after, a requester refused and nothing ticked on a new record, an edit adding one file and removing another with both history rows and the stored file gone, a save with nothing picked writing no history, the refusals (no edit right, another record's file or an unknown one ticked, a program, eleven files), the cap with 49 files and one ticked, a ticked file of another record left alone by the save, no stored file left behind when the save is refused or the files cannot go on after it, and request and problem tasks added with files with a Tasks tab's files read in one go and one ticked away; a browser test for a new problem refusing a program with the title kept and then created with two files, its edit form removing one and adding another with the history, a problem's task, a project, a milestone, a project task and a request task each added with a file, and the task page's Edit removing one.

## Phase 195 — The purchase order list's data export

Seen in the reference while checking this phase: its purchase order list has a Data Export (CSV) button among the list's tools. It asks "Select data to export" with three choices, "All data (Upto 10000 records)", "All data from the current view" and "Selected data from the current view", then Export or Cancel, and says the export may take some time and the person is told by email and push notification when it is done. No Data Export button was found on the project, problem, release and request lists (looked for once, by the button's own class, after each list loaded). No export was made there (the file is mailed to the account), so the reference's columns were not seen.

- **The menu** (`src/components/list-export.tsx`): a Data export (CSV) button in the list's tools, beside the column chooser, opens the reference's three choices (the current view chosen first), Export and Cancel. The file downloads at once and the list stays as it was; the reference builds it in the background and mails it. Selected data takes the rows ticked on the page and says "Select the purchase orders to export." when none is. The trash has no export.
- **Row checkboxes for everyone** who sees the list (until now only for people who may delete orders), so anyone can tick rows to export; Select all ticks them whether or not the person may delete.
- **What goes in** (`purchaseExportCsv`, `src/lib/purchases/export-data.ts`, and the route `/purchases/export`): **all data** is every order the person may see, newest first, never the trash, whatever the list shows; **the current view** is the list as its address shows it: its view or custom view, search and sort, the trash for someone who may delete orders (`purchaseListQuery`, `src/lib/purchases/list-query.ts`, which the list page now reads too, so both always agree); **selected data** is the ticked rows among those the view's scope shows the person, so another person's order (for an own-orders scope), a trashed order outside the trash or an unknown id is never written. At most 10,000 orders; Invoice received and Payment done still look through at most 5,000 orders, as on the list. Technicians only, as the list is.
- **The file** (`src/lib/purchases/export.ts`, pure): `purchase-orders-<day>.csv` in UTF-8 with a byte order mark, one line per order: PO #, Name, Status, Vendor, Requested by, Owner, Approved by, Created date, Required by, Expected date, Ordered date, Closed date, Updated date, Cost center, GL code, Site, Service request, Currency (the order's, else the desk's) and Total cost (lines, discount, taxes, shipping and adjustment, as the order's page works it out), then the order's additional fields. Required by and Expected are calendar days; the other dates are in UTC, as in the request export. A cell a spreadsheet would run as a formula is written as text.
- Not built: an export on the other lists (none was found there in the reference), mailing the file instead of downloading it, and the reference's own choice of columns (not seen).
- **Tests:** unit tests for the choices in the reference's words, the ticked ids (once each, no junk, at most 100), an order's line (its columns, the desk's or its own currency, the total), quoting and a name starting with "=", the additional fields, an empty file and its name; an integration test on real orders for all data (never the trash, whatever the view says, only one's own with an own-orders scope), the current view (the default open view, all, closed, a search, sorted by name, no choice meaning the view, a custom view applied with a search), the trash only for someone who may delete, selected rows (a trashed order, an unknown id and another person's order left out, nothing ticked), the file's columns and total, and someone without purchase orders refused; a browser test for the three choices, the current view's file with its name and header, the list staying put, the file sorted both ways with the list, the ticked rows, nothing ticked, all data whatever the search, no export in the trash, and a technician who may not delete orders ticking rows with Select all and exporting them.

## Phase 196 — Sorting the purchase order list as the reference does

Seen in the reference while checking this phase (nothing was saved there): its purchase order list's Table Settings sort by Template, Item Level Cost Center, Vendor, Owner, Required By, ($) Total Cost, PO #, Requested by, Item Level GL Code, Name, Created Date and Status. Ours sorted by PO #, Name and the order's dates only. While checking, a milestone page without a release showed no way to attach one there (Associated Release is empty, with no Attach), so the Phase 184 note about attaching from the milestone page is not a gap; its header has Edit, Close and Delete Milestone, then Actions.

- **New sort columns** in Table settings (`PURCHASE_SORTS`, `src/lib/purchases/list.ts`): **Status**, in the order's life (draft, approval pending, approved, rejected, ordered, partly received, received, closed, cancelled), by the database; **Vendor**, **Requested by** and **Owner** by name; **Total cost** by amount; and **Cost center** and **GL code**, the order's own, standing in for the reference's item-level ones. The dates, PO # and Name stay as they were.
- **Worked out per order** (`src/lib/purchases/sort.ts`, pure, and `computedSortIds` in `src/lib/purchases/list-query.ts`): the names and the total are sorted in code, since the database cannot put an order without a vendor or owner last both ways and the total is not stored (it is worked out from the lines, discount, taxes, shipping and adjustment, as the order's page does). Names go alphabetically, case and accents aside, numbers in order; orders without one come last whichever way; ties go by PO number, newest first, so a row keeps its place between pages. Such a sort reads only what it needs and looks through the newest 5,000 orders of the view, as the billing views do; the page then reads its rows by id.
- **Everywhere the list goes:** both layouts, paging and the Data Export of the current view or of ticked rows (Phase 195) follow the chosen sort; All data stays newest first, as the reference's choice says nothing of the view. Sorted by one of these columns, the view (on the list and in its export) holds at most the 5,000 orders the sort looks through, not the export's 10,000.
- Not built: the reference's Template sort (an order does not record the template it was made from), its item-level cost center and GL code (built in Phase 266), and filtering on the total cost (custom view conditions on it came in Phase 226).
- **Tests:** unit tests for which sorts are worked out per order and that each is a column, the reference's column names, an order's value (a trimmed name, nothing, its total), the order by name (case aside, numbers in order, ties newest first, no vendor last both ways) and by total, and the Phase 180 test now expecting the total and status sorts; an integration test on real orders for status in the order's life both ways, vendor (a tie newest first, none last both ways), owner, requester and cost center by name, total cost both ways, the view and search kept, an unknown column meaning the view's order, and the export of the view and of ticked rows in the sort with All data newest first; a browser test for the columns offered, total cost both ways from Table settings with the address kept, the Template view in the sort, paging, and the export following the sort.

## Phase 197 — Record pages' header buttons and Actions as the reference has them

Seen in the reference while checking this phase (menus opened, nothing chosen): a task's page has Edit, Close and Delete in its header and Add Worklog and Add Comment under Actions; a milestone's page has Edit, Close and Delete Milestone, then Actions; a project's Actions are Add Milestone, Add Task, Add Task from Template, Add Comment, Copy Project, Copy as Project Template and Delete Project. A problem's Actions are Add Note, Add Task, Add Task from Template, Add Worklog, Mark as Known Error, Copy Problem, Delete Problem, Revoke Life cycle, Make an announcement, Send Notification, Notify incident Technicians and Notify incident Requesters; a change's are Workflow, Add Note, Add Task, Add Task from Template, Add Worklog, Copy Change, Delete Change, Make an announcement, Send Notification, Enter Review Details and Refresh Schedule Conflicts; a release's are Workflow, Add Note, Add Task, Add Task from Template, Add Worklog, Copy Release, Delete Release, Make an announcement and Send Notification.

- **A task's page:** Edit, Close and **Delete** (asking first, as before) in the header, for people who may; Pick up and the timer stay beside them when they apply. Actions has **Add worklog** (the Worklogs tab's form) and **Add comment** (the Comments tab); Delete is no longer in it.
- **A milestone's page:** Edit, Close (or Reopen) and **Delete milestone** in the header (to the trash after asking, as before); Actions keeps Add task, Add task from template and Add comment.
- **A project's page:** its Actions' Delete is named **Delete project**, as the reference names it.
- **A problem's Actions,** in the reference's order: **Add note** (the Conversations tab with Add note open), **Add task** (the Tasks tab's form), **Add worklog** (the Worklogs tab's form), **Mark as known error** or **Unmark known error** (the Solution tab's tick from the menu: it needs a workaround first, as the tick does, and goes in the history; `setKnownError`, `src/lib/problems/known-error.ts`), Add reminder (ours), Copy problem, **Delete problem** (until now "Move to trash"; it still moves it to the trash), Revoke life cycle, **Make an announcement** (the Announcements tab's form), and **Send notification**, **Notify incident technicians** and **Notify incident requesters** (the Conversations tab with Send notification open on these addresses, or on the linked requests' technicians or requesters; `src/lib/problems/conversation-open.ts`).
- **A change's and a release's Actions:** **Add note**, **Add task** and **Add worklog** (their tabs' forms), Copy change, **Delete change** or **Delete release** (until now "Move to trash"), **Make an announcement**, and for a change whose workflow has a review stage **Enter review details** (its stage notes); Send back and Cancel stay as ours. The header's Workflow button is the reference's Workflow item.
- Each link lands on its form: the Notes, Tasks and Worklogs tabs' forms, the announcement form and the task's worklog form have their own anchors.
- Add task from template on problems, changes and releases came in Phase 198, Copy release in Phase 199, Send notification on changes and releases in Phase 200, and Refresh schedule conflicts in Phase 206.
- **Tests:** unit tests for the form a problem's Actions open (each audience, Add note, anything else, a notify item over a note); an integration test for Mark as known error needing a workaround, marking and unmarking with both changes in the history and nothing written when nothing changes, and someone who may only view the problem or a problem in the trash refused; a browser test for the problem's Actions in the reference's order and each one landing on its form, Mark as known error refused without a workaround then done with the side panel and the item turned, a change's, a release's and a project's Actions in order, the milestone's Delete milestone in the header and not in Actions, and the task's Edit, Close and Delete in the header with Add worklog and Add comment in Actions. The Phase 49, 56, 181, 188 and 190 browser tests now find Delete in the header.

## Phase 198 — Add task from template on problems, changes and releases

Seen in the reference while checking this phase (nothing was added there): a problem's Actions > Add Task from Template opens a list of the task templates (Name, Comments, Created By) with a tick for each and Select All, then Add Task(s) or Cancel; changes and releases have the same item in their Actions (Phase 197). Until now only requests and projects took tasks from task templates here, although Setup's task templates could already be offered for problems, changes and releases.

- **Storage** (migration `20261216150000_phase198_work_task_template`: one nullable column with its index and foreign key; no rows change): a problem's, change's or release's task remembers the task template it was added from. Deleting the template only clears the name from its tasks; one deleted while its tasks are being added is held until each is in, or not named once gone, as for project tasks (Phase 187).
- **Add task from template** (Actions on a problem, change or release, after Add task; the pages `/problems|changes|releases/<number>/tasks/from-template`, `src/components/work-template-picker.tsx`): the task templates offered for that kind of record (switched on, and offered for problems, changes or releases as Setup's "Offered in" says, or for every module; `src/lib/work/template-tasks.ts`, pure), each with its tick, Select all, and Add task(s). Each ticked template becomes a task through the record's own task save (`addWorkTasksFromTemplates`, `src/lib/work/task-templates.ts`): the template's title, description, type, group, priority, estimate, cost and reminder, nobody's yet, on no stage of its own, due that many hours from now; the history and the usual notices follow. At most 20 at a time; a template not offered there, switched off or gone is left out, and the message says so when none is left. Back on the Tasks tab, it says how many were added.
- **Who:** people who may add the record's tasks, as its Tasks tab's form decides: the record's edit rights, a change's or release's stage roles too, and not once it is completed; a record in the trash takes none.
- **The task's page** names its task template in the side panel, and its edit forms (there and on the Tasks tab) follow the template's task layout, as request tasks do.
- Copy release came in Phase 199, Send notification on changes and releases in Phase 200, and Refresh schedule conflicts (Phase 197's last gap) in Phase 206.
- **Tests:** unit tests for the templates offered per kind (every module, its own module, standalone, requests or projects only, switched off), the limit, and the task a template makes (its fields, nobody's, no stage, due that many hours from now, or no due date); an integration test for the templates each kind offers in Setup order, tasks made on a problem with their template, estimate, cost, due time and history and the task's page naming the template, a change and a release with their own templates, the refusals (no right, nothing ticked, more than 20, only templates not offered, another kind, an unknown record, a problem in the trash), and a deleted template leaving its tasks without its name; a browser test that sets up a template for every module and one for changes only, adds a task to a problem from Actions (nothing ticked refused, Select all both ways, the count on the Tasks tab, the task's page naming its template), adds both templates to a change, and checks a release does not offer the change-only template.

## Phase 199 — Copy release

Seen in the reference while checking this phase (opened and cancelled; nothing was saved): a release's Actions > Copy Release opens "Select the stage-wise fields and related items, including their values, to be copied to the new release", stage by stage: Submission (Release Fields, always, Release Roles, Attachments, Tasks), Planning (Impact Details, Roll Out Plan, Back Out Plan, Checklist, Downtime, Tasks), and each later stage (Description, Test Cases or Test Plans on Testing and UAT, Attachments on some, Tasks, and its own Scheduled Start and End). Everything is ticked except the scheduled dates. Next opens the release form filled in from the source (workflow, template, Submission fields) with Save and Cancel.

- **Step one** (`/releases/<number>/copy`, from Actions after Add worklog, for people who may create releases; not for a release in the trash): the parts a release has here, grouped by stage as the reference groups them, all ticked to start with (`src/lib/releases/copy-parts.ts`, pure): Release fields (always, not a choice), Release roles, Attachments, Stage notes and Tasks under Submission; Roll out plan, Back out plan, Downtime, Stage notes and Tasks under Planning; Stage notes and Tasks under each later stage. The reference's Description is our stage notes, and ours are offered under Submission and Planning too, as every stage here has them. Next opens step two.
- **Step two** is the New release form filled in from the source: its title, description, type, impact, urgency, priority, risk, reason, site, group, services affected, category, requester, assets, CIs and additional fields; its people (built-in and custom roles) when Release roles is ticked and the person may assign them; its scheduled start and end left empty, as the reference's form shows them. No template is picked there. Create release makes the release as any new one (form rules, notices, the Phase 194 files).
- **The parts then copied** (`copyReleaseParts`, `src/lib/copy-records.ts`, one transaction): the source's template while it is still active (set after, so its tasks are not added twice), the roll out and back out plans, the ticked stages' notes, the ticked stages' tasks (tasks of no stage go with Submission; open, without dates or progress, keeping their owner, priority, type, group, estimate, cost, reminders, additional fields and task template while it exists; their dependencies are not copied), the downtimes with their CIs (scheduled times kept, so they show on the CMDB calendar at the same times; not their actual times, notices or changes; the hourly notices go only for windows still ahead, so a copy of an old release's downtime announces nothing), and the source's own files stored again (counted with the form's against the 50-file cap). Both histories say so ("Copied from another release", "Copied to a new release"). The release is created first: should copying the parts fail after it (a database failure), it stands without them and the error page shows.
- **Checked again on save:** the source must still be one the person may see and not in the trash, and only known parts are taken, whatever the form posts. The source's files are stored before the release is created and removed again if it is not; a file missing from storage refuses the copy and names it.
- Not built: choosing the workflow on the form (releases here have one stage list). Impact Details and Checklist came in Phase 201, the stages' own scheduled dates in Phase 202, and the stages' file boxes (Test Cases, Test Plans, Issues Found, Attachments) in Phase 203.
- **Tests:** unit tests for the choices in stage order with their labels and keys, reading the parts from the address or the form (unknown ones dropped), and the stages whose notes and tasks come along; an integration test for the source (seen, not seen, unknown, in the trash), a copy of every part (template, plans, notes, tasks with stage, owner, estimate and template, open and undated, the downtime with its CI and without its actual time or notice, the file stored again with the same content, both histories, the source untouched), a copy of some parts only, a template switched off and a task template deleted since, and a missing file refusing the copy; a browser test that copies a release from Actions with Attachments unticked, checks step one's choices and step two's filled-in form with empty dates, and finds the tasks but not the file on the copy and both histories; and one that copies a release made from a release template with every part ticked, finding its file stored again and each template task once.

## Phase 200 — Send notification on changes and releases

Seen in the reference while checking this phase (both dialogs opened and cancelled; nothing was sent): a release's and a change's Actions > Send Notification open a dialog with To, Cc and Bcc, each picking from Users, the record's roles ("All Release Roles", then each role), the people related to it and Organization Roles, or a typed address; a Subject filled in as "Notification for Release with ID: ##RL-4##." or "Notification for Change ID:CH-6"; a Description holding the title and a link to the record; Attachments; Send and Cancel. For a release the related people are its CMDB managers and owners, the manager and team head, its group's members, the requesters and technicians of the requests that initiated it, the owners of associated changes, the technicians of problems that initiated it, and the owners of associated projects and milestones; the change's list did not load. What was sent is listed on the record's Conversations tab ("Release Notifications and Notes", "Change Notifications and Notes"), filtered by Emails, System Notifications and Notes, with Send Notification and Add Note.

- **The Conversations tab** (`src/components/record-conversations.tsx`): a change's and a release's Notes tab became Conversations, as the problem's did (Phase 197): one timeline of notes, the emails sent with Send notification and the record's system notifications (status, role and approval mails), oldest first, with the reference's filter (Emails and Notes to start with) and Send notification and Add note. The old `?tab=notes` address, used by the lists' note icons, opens it. Problems, changes and releases now share the tab and its timeline (`src/components/conversations-tab.tsx`, `recordConversations` in `src/lib/record-conversations.ts`); a problem keeps its own form and its replies. The timeline names who a mail went to and who was copied, never the blind copies.
- **Send notification** (Actions, after Make an announcement; on a change before Enter review details): the tab with the form open. **To** offers the record's roles as Setup lists them (built-in and custom, a change's CAB members among them, not the people covering for them), each with who holds it now, and "All change roles" or "All release roles"; then the people related to it (`NOTIFY_GROUPS`, `src/lib/record-notify.ts`, pure): for a release its group's members, the requesters and the technicians of the requests that initiated it, the owners of associated changes, the technicians of the problems that initiated it, and the owners of associated projects and milestones; for a change, our own list from its links, since the reference's did not load: its group's members, the requesters and the technicians of the requests that initiated it, the technicians of associated problems, the managers of associated releases and the owners of associated projects, each with how many people it reaches; and other addresses, typed. **Cc** and **Bcc** take addresses. The subject and message start as the reference's do (without its ## thread markers): "Notification for Release with ID: RL-4." or "Notification for Change ID: CH-6", and the title and the record's link; both can be changed.
- **Who it reaches** (`sendRecordNotification`, `src/lib/record-notifications.ts`): worked out on the server from the record as it is when sent, whatever the form posts: only known roles and groups, active people only, links to records in the trash left out (a request, problem, change, project or milestone), and each address once, in the first of To, Cc and Bcc it appears in. One email goes to all of them: everyone in To and Cc sees the others' addresses (the form says so; Bcc keeps them private), and the app's bell tells the people in To. At most 100 people a notification.
- **Refused, nothing sent:** nobody in To (a Cc or Bcc alone is not enough; ticked roles or groups with nobody in them say so), an address that is not one (named), no subject or message, more than 100 people, and a record in the trash or gone. What was typed stays in the form.
- **Who:** the people who may add the record's notes (its edit rights, a change's or release's stage roles too, not once it is completed), never on a record in the trash. The history says "Notification sent" with the subject and how many it went to.
- Not built: the reference's Users search (people are reached by their roles, the related groups or their address), Organization Roles, the CMDB, manager and team head choices, attachments, roles and groups in Cc and Bcc, and replies to these emails coming back to the record (a problem's do).
- **Tests:** unit tests for the subject and message in the reference's words, typed addresses (split, lower case, each once, the ones that are not addresses), the ticked roles and groups (each once, unknown groups dropped), the groups each kind offers, To, Cc and Bcc each address once, and `open=notify`; an integration test for a release's choices (its roles with their active holders, a custom role, every group's count with a trashed change and a request it caused left out), a change's (its CAB members as a role, its own groups), who roles, All roles and groups reach, an email to roles, groups and an address with Cc and Bcc each address once and the history, a change's to its CAB and its releases' managers, the refusals sending nothing, the rights and a release in the trash or gone, and the tab listing the email (with its Cc, never its Bcc), notes and system mails by filter; a browser test that sends a release's notification from Actions (the form's filled-in subject and message and its choices, nobody in To refused with the subject kept, All release roles with Cc and Bcc, the email listed without its Bcc, the Emails filter, the history, the old Notes address) and a change's to a typed address after a bad one is refused. The Phase 197 browser test now finds Send notification in both menus and Add note on the Conversations tab; the Phase 44 and problems browser tests click the tab's own Send notification and Add note, as the problem's Actions offer both since Phase 197. The Phase 172 and 191 browser tests tick their columns again until the list shows them all: on a production build the column chooser's Reset can answer after the next ticks were made, and its form remounts without them.

## Phase 201 — A release's Impact details and Checklist

Seen in the reference while checking this phase (an editor opened and cancelled; nothing was saved): a release's Planning > Details has four sections, Impact Details, Rollout Plan, Backout Plan and Checklist, each a text box with "Updated by <name> on <date>" above it, its own Edit and its own attachments; a change's Planning (CH-3) has the same four. Its Copy Release lists Impact Details, Roll Out Plan, Back Out Plan, Checklist, Downtime and Tasks under Planning. Until now a release here had only the two plans, and a change's sections said nothing of who last changed them.

- **Storage** (migration `20261216160000_phase201_release_impact_checklist`: two empty text columns on releases; no rows change): a release's Impact details and Checklist.
- **Planning** (`src/components/plan-sections.tsx`): a release's Planning tab has the reference's four sections in its order, Impact details, Rollout plan, Backout plan and Checklist, saved together with the one Save as before, then its downtimes. Each section says "Updated by <name> on <date>" (in the viewer's time zone) once someone has changed it: the newest edit in the record's history that changed that field (`planUpdates`, `src/lib/plan-updates.ts`, one look per field; the system's own edits say "System"). A change's Planning tab shows the same lines, and its Impact is now named Impact details, as the reference names it. A section filled in by a template when the record was made, or by Copy release, shows no line until someone changes it.
- **Everywhere a release's plans go:** its history ("Impact details", "Checklist"), release templates (Setup's template form has both, and a new release takes them from its template), the Planning stage's closure rule (Setup can ask for either before a release leaves Planning; the stage's fields are now listed in the reference's order), and Copy release (Phase 199), which offers both under Planning in the reference's order and copies each only when ticked.
- Not built: the reference's per-section Edit (one Save keeps all four, as on changes), and rich text in them. A release's sections got their own attachments in Phase 203, a change's in Phase 204.
- **Tests:** unit tests for the sections in the reference's order, a release template's two new fields (blank ones dropped), the Planning closure-rule fields in order, and the copy parts (the Phase 199 test now lists all seven Planning choices); an integration test for saving both with the history's labels, each section naming the last person to change that field and none for an untouched one (the newest edit winning, a save changing nothing writing nothing), the system named as such, a change's sections, a template filling both with no line, the closure rule refusing to leave Planning without them, and a copy with only the Checklist ticked; a browser test for the four sections in order, two filled in with their lines and the others without, the history, a copy with Impact details ticked and Checklist unticked, and a change's four sections.

## Phase 202 — A release stage's own schedule

Seen in the reference while checking this phase (nothing was changed there): a release's Development, Testing, Review and the stages between have a Schedule block of their own, "Scheduled Start … Scheduled End …" and "Actual Start … Actual End …", each date edited where it stands and "Not Configured" until set; Submission shows the release's own scheduled dates, and Planning and Closure have none. The Review stage also has a "Next Review On" date. Copy Release offers each such stage's "Scheduled Start and End", the one choice not ticked to start with.

- **Storage** (migration `20261216170000_phase202_release_stage_schedule`: a new table; no rows change): one row per release and stage once something is set, with the scheduled and actual start and end.
- **On the stage's card** (the Stage notes tab; `src/components/release-stage-schedule.tsx`): Development, Testing, UAT, Deployment, Training and Review (`SCHEDULED_STAGES`, `src/lib/releases/stage-schedule.ts`, pure) show a Schedule block above their notes. People who may edit that stage (as their release roles in Setup decide) get, unlike its notes, the stage's dates before the release reaches it too, so a stage can be planned ahead and its actual dates filled in afterwards: the four dates as inputs in their own time zone and Save schedule; others read them, "Not configured" until set. A date can be cleared.
- **Checked on save** (`saveReleaseStageSchedule`, `src/lib/releases/service.ts`): only those six stages, readable dates, each end after its start, and a release neither in the trash nor closed; a refused save keeps what was typed and changes nothing. The history says "Stage schedule changed" with each date that changed ("Testing scheduled start", from and to); a save changing nothing writes nothing.
- **Copy release** (Phase 199): each of those stages offers "Scheduled start and end", unticked to start with as in the reference; ticked, the copy takes that stage's scheduled dates, never its actual ones.
- Not built: the reference's in-place editing of each date (ours is a small form), the stages' windows on the release calendar (built in Phase 268), and actual dates filled in on their own when a stage starts or ends (they are set by hand, as the reference's appear to be).
- **Tests:** unit tests for the six stages and the four dates, the checks (none, any, an end before its start for both pairs, an unreadable date), the history's lines, and the copy choices (the Phase 199 test now lists each stage's scheduled dates, the only ones unticked); an integration test for saving two stages with the history's lines, the actual dates added later, the same dates again writing nothing, a date cleared, the refusals (an end before its start, Submission, Planning, Closure or an unknown stage, an unreadable date, a release in the trash) saving nothing, and a copy taking a ticked stage's scheduled dates without its actual one and nothing for another stage; a browser test for the six blocks, an end before its start refused with the typed dates kept, three dates saved and kept after a reload, the history, and Copy release with the Testing dates unticked, then ticked and found on the copy without the actual date. The Phase 199 browser test waits longer for a release template to be listed on a cold server.

## Phase 203 — A release's stage and Planning file boxes

Seen in the reference while checking this phase (nothing was changed there): a release's stages each have their own file boxes ("Drag and drop files here") beside their details: Planning's Impact Details, Rollout Plan, Backout Plan and Checklist one each; Development, Training, Review and Closure "Attachments"; Testing "Test Cases" and "Issues Found"; UAT "Test Plans" and "Issues Found"; Deployment "Issues Found". Submission's Attachments are the release's own. Copy Release lists Attachments on some stages.

- **Storage** (migration `20261216180000_phase203_release_file_boxes`: one empty column on files with its index; no rows change): the box a release file sits in (`slot`, such as `testing.testCases`); none for the release's own files and every other record's.
- **The boxes** (`RELEASE_FILE_BOXES`, `src/lib/releases/file-boxes.ts`, pure; `ReleaseFileBox`, `src/components/record-attachments.tsx`): Planning's four under the plan on its tab (one form cannot hold the plan's Save and the boxes' own, so they sit together below it), and each later stage's on its card on the Stage notes tab, stacked, each named for its stage ("Testing: Test cases", "Development: Attachments"). Each lists its files (to download, removed after asking) and takes more with its own drop box and Attach.
- **Kept apart:** a box's files are not in the release's own Attachments in the side panel, nor on its edit form, which can neither list nor remove them; the side panel and the edit form keep the release's own files only. The 50-file cap counts every file the release keeps, in all its boxes.
- **Who** (`mayEditReleaseBox`, `src/lib/record-attachments.ts`): the release's edit rights and its release roles' edit right on the box's own stage, for attaching and removing alike: a role that edits Testing fills Testing's boxes, ahead of time too, but not Review's (the release's own Attachments still follow its current stage, as before). As the release's own Attachments, a file is not a field, so a closed release still takes one. Only a release's known boxes take files; any other box, or a box on another kind of record, is refused. A release in the trash takes none.
- **The history** says which box: "File attached" and "Attachment removed" with "Testing: Test cases: plan.txt".
- **Copy release** (Phase 199): Attachments under Submission takes the release's own files as before; each stage with boxes now offers its own Attachments (ticked to start with), and the copy keeps each file in its box.
- Not built: cloud attachments, and moving a file from one box to another. A change's boxes came in Phase 204.
- **Tests:** unit tests for the boxes stage by stage, their slots and names (never a bare "Attachments"), and which files a copy takes (the Phase 199 and 202 copy tests now list each stage's Attachments); an integration test for a box's file kept out of the release's own list with the history naming the box, unknown boxes and boxes on a problem refused, a role editing Testing but not Review (attaching and removing, its history, and not the release's own Attachments either), the edit form refusing a box's file, the cap counting every box, a release in the trash, and a copy taking the own files and Testing's but not Review's, each keeping its box; a browser test for Planning's four boxes in order with a file kept out of the side panel, Testing's two boxes taking a file that downloads as it went in, none on Submission, the history, and a copy with Planning's Attachments unticked bringing Testing's file into its box but no Planning file.

## Phase 204 — A change's stage and Planning file boxes

Seen in the reference while checking this phase (on CH-3, whose workflow has every stage; nothing was changed): a change's Planning sections take their own attachments as a release's do; Implementation, Review and Close each have "Attachments"; UAT has "Test Plans" and "Issues"; Release has "Issues"; CAB Evaluation has none. Its Actions also offer Enter Impact Details, Enter Rollout Plan, Enter Backout Plan and Enter Checklist, before Enter Review Details (CH-6, whose workflow has no Planning, showed none of them in Phase 197). The UAT stage also has its own schedule, the Release stage its actual dates, and Review a Next Review On date.

- **The boxes** (`FILE_BOXES`, `src/lib/stage-file-boxes.ts`, pure, which now holds a release's (Phase 203) and a change's; no migration, the Phase 203 column serves both): a change's Planning boxes under the plan on its tab, when its workflow has Planning, and each later stage's on its card on the Stage notes tab, only for the stages of its workflow, each named for its stage ("UAT: Test plans", "Release: Issues", "Implementation: Attachments").
- **As a release's** (Phase 203): a box's files stay out of the change's own Attachments (side panel and edit form); the 50-file cap counts them all; the history names the box; they are attached and removed by people with the change's edit rights and their change roles' edit right on the box's own stage (`mayEditStageBox`, `src/lib/record-attachments.ts`, for both kinds), ahead of time too; a closed change still takes them, as its own Attachments do; only the change's known boxes on stages of its workflow take files (a Standard change has no Planning or UAT boxes). Copy change copies no files, as before.
- **Actions** on a change whose workflow has Planning, for people who may edit that stage: Enter impact details, Enter rollout plan, Enter backout plan and Enter checklist, after Send notification and before Enter review details, each opening the Planning tab at that section (`#plan-<field>`).
- Not built: the reference's per-stage Description beyond our stage notes. A change's UAT and Release schedules and its Next Review On came in Phase 205.
- **Tests:** unit tests for a change's boxes stage by stage, their names, and the two kinds' boxes kept apart; an integration test for a change's box kept out of its own list with the history naming the box, a release's box or the CAB refused on a change, a Standard change refusing Planning and UAT boxes but taking Close's, a role editing UAT but not Review (attaching and removing, with the history), and the edit form refusing a box's file; a browser test for the Enter items in order landing on the Checklist, Planning's four boxes, the stages' boxes (none on Submission or CAB) with a file in UAT's Test plans kept out of the side panel, the history, and a Standard change with no Enter items and only Implementation's and Close's boxes.

## Phase 205 — A change's UAT and Release schedules, and Next review on

Seen in the reference while checking Phase 204 (CH-3, every stage; nothing was changed): a change's UAT stage has a "UAT Schedule" with Scheduled Start and End and Actual Start and End, its Release stage a "Release Schedule" with Actual Start and End only, and its Review stage a "Next Review On" date and time; a release's Review stage has "Next Review On" too (RL-4: Not Configured).

- **Storage** (migration `20261216190000_phase205_change_stage_schedule`: a new table and two empty columns; no rows change): a change's stage schedules (one row per change and stage once set), and the Next review on of changes and releases.
- **A change's schedules** (`CHANGE_SCHEDULE_FIELDS`, `src/lib/changes/stage-schedule.ts`, pure; `saveChangeStageSchedule`, `src/lib/changes/service.ts`): on the UAT card of the Stage notes tab, the four dates; on the Release card, the actual start and end only (any scheduled date sent for it is left empty). As a release's (Phase 202, whose block and checks they share, `src/components/release-stage-schedule.tsx`): set by people who may edit that stage, ahead of time too, in their own time zone; read by others ("Not configured"); readable dates, each end after its start; only on a stage of the change's workflow (a Standard change has neither), never on a closed change or one in the trash; the history says "Stage schedule changed" with each date ("UAT scheduled start", "Release actual end"), and a save changing nothing writes nothing.
- **Next review on** on the Review card of a change and of a release, first on the card as in the reference: a date and time for people who may edit the Review stage (the record's own save, so its history says "Next review on" from and to), read by others. Copy change does not copy it (nor the stage schedules); Copy release's form never had it.
- Not built: reminders or notices when a Next review on comes (built in Phase 270), the change's schedules on the change calendar (built in Phase 268), and the reference's in-place editing (ours is a small form).
- **Tests:** unit tests for a change's stages with a schedule and their dates, the Release stage keeping only its actual dates, and the history's lines in the change's stage names; an integration test for UAT's four dates and the Release stage's actual ones with the history (scheduled dates sent for Release dropped, the same dates again writing nothing), the refusals (Planning, Review, Close or an unknown stage, UAT on a Standard change, an end before its start, a closed change) saving nothing, and Next review on saved on a change and a release with their history and not copied with a change; a browser test for a Normal change's UAT and Release blocks (only Release's actual dates, an end before its start refused, both kept after a reload), its Next review on kept, the history, and a release's Review card's Next review on.

## Phase 206 — Who last updated a stage, and Refresh schedule conflicts

Seen in the reference while checking this phase and Phases 202 to 205: each stage's details of a release or change end with "Last Updated By <name> on <date>" (or "Updated by"); a change's Actions offer Refresh Schedule Conflicts last, which reloads its schedule's conflict markers without a message (CH-3; nothing else changed). A change's Planning > Schedule there also lists several downtimes of its own, with Add Downtime; they came in Phase 207.

- **Last updated by** (`stageUpdates`, `src/lib/stage-updates.ts`): at the foot of each stage card on the Stage notes tab of a release and of a change, "Last updated by <name> on <date>" (in the viewer's time zone): the newest change to that stage's notes, its own schedule (Phases 202 and 205), the files in its boxes (Phases 203 and 204), or, on Review, its Next review on (Phase 205), from the record's history. The record's own fields and its own Attachments are not a stage's; a stage nobody has touched says nothing; the system's own edits say "System".
- **Refresh schedule conflicts** (a change's Actions, last, as in the reference; `conflictCheckMessage`, `src/lib/changes/conflict-check.ts`, pure): ours are worked out each time the change opens, so the item opens the change again with a line saying what the check found: nothing to check without a scheduled start and end, none, or which of a freeze window, the maintenance windows and other changes at the same time it hit, with the usual notices below it. It changes nothing.
- Not built: a stage's line covering its tasks and approvals (they have their own history). A change's own list of downtimes came in Phase 207.
- **Tests:** unit tests for the check's wording (no schedule, none, each thing it can find, alone and together); an integration test for a release's stages (nothing at first, a note and a schedule each counted for their own stage only, the release's own fields and files not counted, a later file in Testing's box and Review's Next review on) and a change's (UAT's note, the Release stage's box apart from the change's own files, Review's Next review on); a browser test for a release's Testing card naming who saved its schedule and Development saying nothing, and a change's Refresh schedule conflicts without a schedule and then with one.

## Phase 207 — A change's own downtimes

Seen in the reference while checking this phase (CH-3; the Add Downtime dialog was opened and cancelled, nothing was saved): a change's Planning > Schedule has a "Downtime Schedule" table (Description, Downtime Type, Scheduled Start, Scheduled End, Associated Release) with Add Downtime, whose dialog asks for a Description, Downtime Type, Services Affected, CIs Involved and the Scheduled Start and End.

- **Storage** (migration `20261216200000_phase207_change_downtimes`: one empty column, its index and key; no rows change): a downtime can belong to a change, as one can to a release (Phase 132). It is deleted with the change when the change is deleted for good.
- **The Downtime schedule** at the foot of a change's Planning tab (`ChangeDowntimes`, `src/components/change-downtimes.tsx`): first the downtime window from the change's own form, read-only here (it is still edited with the change, so nothing moves); then the change's own downtimes, each with its services and CIs, Edit and Delete; then the downtimes of releases that name the change (Phase 136), among the releases the person may see, with the release linked as their Associated release. Add downtime opens a form with the reference's fields.
- **Adding and changing them** (`saveChangeDowntime` and `deleteChangeDowntime`, `src/lib/changes/downtimes.ts`): on every change, as the plan's sections on the same tab are, whether or not its workflow has a Planning stage; by people who may edit Planning under their change roles (the right those sections use), ahead of time too, in their own time zone; a description, an optional active downtime type, the services affected as text, the CIs involved among the change's own CIs (none is allowed), and a scheduled start and end, the end after the start. Never on a closed change or one in the trash. The change's history says "Downtime added", "Downtime changed" or "Downtime deleted" with its description; each CI's history says it was added, changed, removed or deleted, as for any downtime.
- **Elsewhere:** each CI involved lists it on its Downtimes tab with "Change" as its origin, linking to the change's Planning tab, without Edit or Delete there (the CI's own save and delete refuse it); a release's Downtime list shows its changes' own downtimes as from the change; the CMDB rules (Phase 52) tell the CIs' owners, managers and picked technicians when one is scheduled, moved or covers more CIs, and the hourly start and end notices cover it; a change in the trash takes its downtimes off its CIs' Downtimes tabs, the business views, its releases' lists and the notices until it is restored. Copy change does not copy them.
- Not built: the reference's in-place dialog (ours is a form under the list), and the change's own downtimes on the change calendar (built in Phase 267).
- **Tests:** an integration test for a change's downtime (a CI not the change's, an end before its start and an empty description refused; the change's CIs, services and history; none of its CIs needed; an edit taking a CI off with the CI's history; the CI's own save and delete and another change refused; delete with both histories), and for one going with a change in the trash and back, refused on a closed change, and deleted with the change; a browser test for the form's window read-only, an end before its start refused, adding, editing, the CI's Downtimes tab showing it from the change without Edit or Delete, a release started from the change listing it, deleting, and the history.

## Phase 208 — The change list's sorts and columns as the reference has them

Seen in the reference while checking this phase (its change list's Table Settings and column chooser; the chooser was opened and nothing was saved): it sorts changes by Change Type, Maintenance, Change Requester, Group, Created Time, Item, Workflow, Approval Status, Impact, Priority, Scheduled End, Reason for Change, Sub Category, Status, Scheduled Start, Template, Change ID, Title, Change Owner, Urgency, Change Manager, Site, Stage, Completed Time, Change Risk, Category, Next Review On, Release Actual and Scheduled Start and End, UAT Scheduled and Actual Start and End, Budget, Implementation Status and Closure Code; its column chooser offers the same fields, with Emergency, Linked Changes, Problems, Retrospective, Roles and Tasks. Ours sorted by Change ID, Title and five dates only. Its release list sorts by 27 columns; that list is next.

- **Sort columns** in Table settings (`CHANGE_SORTS`, `src/lib/changes/list.ts`): after the seven it had (Last updated time stays, though the reference's change list lacks it), every one of the reference's that has a field here. **Status** and **Workflow** go by name and **Next review on** by date (empty last), in the database. The rest are worked out per change (`src/lib/changes/sort.ts`, pure, and `changeSortIds`, `src/lib/changes/sort-ids.ts`), as the purchase order list's are (Phase 196): people and pick lists by name, case and accents aside, numbers in order; **Priority**, **Impact**, **Urgency** and **Change risk** in their order in Setup, as their pick lists show them (our reading: the reference's demo has too few changes to tell); **Stage** in the order a change goes through them; **Approval status** (Approved, Not approved, the Phase 172 rule); **Maintenance** (Yes for a change a maintenance schedule raised, as the Changes from maintenance view counts them, our reading); and the UAT stage's four dates and the Release stage's actual ones (Phase 205). Changes without a value come last whichever way; ties go by change number, newest first, so a row keeps its place between pages.
- **Paging under such a sort** looks through the newest 5,000 changes of the view, as Phase 196 does, reading only what the sort needs; the count and the pages follow it, and the page's rows are read by id. Both layouts follow the sort, and it stays in the address through views, custom views, search and layouts; the board keeps its own order.
- **Columns** for the List view (`LIST_COLUMN_SETS.changes`, off until picked): Approval status, Closure code, Item, Maintenance, Next review on, Reason for change, Retrospective (Yes or No), Sub category, UAT scheduled start and end, UAT actual start and end, and Release actual start and end, each in the viewer's time zone where it is a date.
- Not built: Budget, Implementation status and Emergency (no field behind them here; Emergency is not read from a change type, as in Phase 173), the Release stage's scheduled start and end (it keeps actual dates only, Phase 205), the reference's Linked Changes, Problems, Roles and Tasks columns (not seen filled), and Next review on and the stages' dates in the custom view builder (built in Phase 212).
- **Tests:** unit tests for the reference's sort columns offered (Budget and the Release stage's scheduled dates not), each one either worked out per change or a field the database sorts, Status and Workflow by name and Next review on with empty dates last, a change's value for each kind (a trimmed name, a ranked pick list, a stage, approval, maintenance, a stage's date), the order by name (case aside, numbers in order, ties newest first, none last both ways), by stage and by a stage's date, and the new columns off until picked; an integration test on real changes for owners by name with none last both ways, a risk in its Setup order against its name, stages in a change's life, approved first, a UAT date with none last, the list's own filter kept, and Next review on and Status sorted by the database; a browser test for Stage both ways from Table settings with the address kept, the Template view keeping the sort, and the Approval status, Retrospective, Next review on and UAT scheduled start columns.

## Phase 209 — The release list's sorts and columns as the reference has them

Seen in the reference while checking this phase: its release list's Table Settings and column chooser. Linked Release, Roles and Tasks were shown to see what they hold, then taken off again, so the list is back to its seven columns.
- **Sorts:** it sorts releases by Template, Release ID, Release Requester, Title, Release Engineer, Urgency, Group, Reason for Change, Created Time, Item, Workflow, Release Manager, Impact, Type, Priority, Scheduled End, Site, Scope, Completed Time, Stage, Last Updated Time, Risk, Category, Sub Category, Scheduled Start, Status and Closure Code.
- **Columns:** its chooser shows Type, Stage, Status, Priority, Release Engineer, Scheduled End and Emergency, and offers Category, Closure Code, Completed Time, Created Time, Group, Impact, Item, Last Updated Time, Linked Release, Reason for Change, Release Manager, Release Requester, Risk, Roles, Scheduled Start, Scope, Site, Sub Category, Tasks, Template, Urgency and Workflow.
- **What its new columns hold:** Linked Release reads "Linked to RL-1" on a release that is part of another and "3 release(s) linked" on that other. Tasks reads "0% 0 / 15", or "-" without tasks. Roles was empty on every row.

Before this phase, ours sorted by Release ID, Title and five dates only.

- **Sort columns** in Table settings (`RELEASE_SORTS`, `src/lib/releases/list.ts`): after the seven it had, every one of the reference's that has a field here.
  - **Status** goes by name in the database.
  - The rest are worked out per release (`src/lib/releases/sort.ts`, pure, and `releaseSortIds`, `src/lib/releases/sort-ids.ts`), as Phase 208 does for changes. People, Type, Template and the other pick lists go by name, case and accents aside, numbers in order. **Priority**, **Impact**, **Urgency** and **Risk** follow their order in Setup (the same pick lists as on changes; their positions come from `pickListRanks`, `src/lib/pick-list-ranks.ts`, now shared by both lists). **Stage** follows the order a release goes through them.
  - Releases without a value come last whichever way. Ties go by release number, newest first.
- **Paging under such a sort** works as on the change list:
  - It looks through the newest 5,000 releases of the view.
  - The count and the pages follow the sort.
  - Both layouts (List view and Template view) follow it.
- **Columns** for the List view (`LIST_COLUMN_SETS.releases`, off until picked):
  - Closure code, Item, Last updated time, Reason for change and Sub category.
  - **Linked release**, in the reference's words: "Linked to RL-1" for the release this one is part of, and "3 releases linked" for those part of it. A release can be both, as sub releases can have their own. Both count only releases the person may see, as the Sub releases tab does, so the trash is left out (`linkedReleases`).
  - **Tasks**, as the Template view's ring: done in percent and done of all, or "-" without tasks.
- Not built:
  - **Sort columns:** Workflow and Scope, which releases do not have here.
  - **Columns:** Emergency (as on changes, Phase 208), Roles (custom release roles; not seen filled), Scope and Workflow.
- **Tests:**
  - **Unit tests:**
    - The reference's sort columns are offered (Workflow and Scope are not).
    - Each sort is either worked out per release or a field the database sorts; Status sorts by name.
    - A release's value: a trimmed name, a ranked pick list, a stage.
    - The order by name (case aside, ties newest first, none last both ways) and by stage.
    - The new columns are off until picked.
    - The Linked release wording: parent, one or several sub releases, both, neither.
    - An older test now checks that releases have no Workflow sort, since they now sort by Priority.
  - **An integration test on real releases:**
    - Engineers and types by name, with none last both ways.
    - A risk in its Setup order against its name.
    - Stages in a release's life, with the list's own filter kept.
    - Status by the database.
    - The Linked release column counts a person's visible sub releases only, never the trash.
  - **A browser test:**
    - Stage sorts both ways from Table settings, with the address kept.
    - The Template view keeps the sort.
    - The Linked release, Tasks and Last updated time columns, with a sub release set from its Sub releases tab.

## Phase 210 — The problem list's sorts and columns as the reference has them

Seen in the reference while checking this phase: its problem list's Table Settings and column chooser. Changes, Reported Date, Requests and Tasks were shown to see what they hold, then taken off again, so the list is back to its five columns.
- **Sorts:** it sorts problems by Template, Updated Date, Problem ID, Title, Life cycle, Urgency, Reported By, Group, Created Date, Item, Workflow, Approval Status, Impact, Technician, Closed Date, Priority, Due By Date, Site, Reported Date, Category, Sub Category, Status and Closure Code, and by its demo's four additional fields (Impact Start Time, Problem Type, Reason for Outage, Impact End Time).
- **Columns:** its chooser offers the same fields, with Changes, Known Error, Requests and Tasks.
- **What its new columns hold:** Changes and Requests are counts ("1", "5"), Tasks reads "0% 0 / 1" or "-", and Reported Date is a date of its own, not the created date.

Before this phase, ours sorted by Problem ID, Title and five dates only.

- **Sort columns** in Table settings (`PROBLEM_SORTS`, `src/lib/problems/list.ts`): after the seven it had (Resolved date stays, though the reference lacks it), every one of the reference's that has a field here.
  - All of them are worked out per problem (`src/lib/problems/sort.ts`, pure, and `problemSortIds`, `src/lib/problems/sort-ids.ts`), as Phases 208 and 209 do for changes and releases.
  - People, Template, Life cycle and the other pick lists go by name, case and accents aside, numbers in order. **Priority**, **Impact** and **Urgency** follow their order in Setup (`pickListRanks`).
  - **Status** and **Approval status** go by the words the list shows (Cancelled, Closed, In progress, Open, Pending, Resolved; Approved, Not configured, Pending approval, Rejected), our reading: the reference's statuses are records sorted by name.
  - Problems without a value come last whichever way. Ties go by problem number, newest first.
- **Paging under such a sort** works as on the change and release lists:
  - It looks through the newest 5,000 problems of the view.
  - The count and the pages follow the sort.
  - Both the List view and the Template view follow it; the board keeps its own order.
- **Columns** for the List view (`LIST_COLUMN_SETS.problems`, off until picked):
  - **Changes** and **Requests:** how many the problem has. They count only what the person may see, never the trash, as the problem's own page counts them (`problemLinkCounts`). Without access to changes or requests, the column shows a dash.
  - **Tasks:** the Template view's ring, done in percent and done of all, or "-" without tasks.
- The approval status words moved to `PROBLEM_APPROVAL_LABEL` (`src/lib/problems/labels.ts`), so the column and the sort say the same.
- Not built:
  - **Reported date:** a problem has no reported date apart from its created date here. Neither the sort nor the column is built.
  - **Workflow:** problems have no workflow here.
  - **Additional fields:** sorts and columns on a problem's additional fields (the reference's demo has four) are not built, for this or any other list.
- **Tests:**
  - **Unit tests:**
    - The reference's sort columns are offered (Workflow and Reported date are not).
    - Each sort is either worked out per problem or a date the database sorts.
    - A problem's value: a trimmed name, a ranked pick list, and the status and approval words.
    - The order by status both ways (ties newest first) and with no technician last both ways.
    - The new columns are off until picked.
  - **An integration test on real problems:**
    - Technicians by name, with none last both ways.
    - An urgency in its Setup order against its name.
    - Status and approval status by their words, with the list's own filter kept.
    - The Changes and Requests counts skip a change the person cannot see, a trashed change and a trashed request, and give no count without access.
  - **A browser test:**
    - Status sorts both ways from Table settings, with the address kept.
    - The Template view keeps the sort.
    - The Changes, Requests and Tasks columns on a problem with nothing linked.

## Phase 211 — The project list's sorts and columns as the reference has them

Seen in the reference while checking this phase (its project list's Table Settings and column chooser; nothing was changed there):
- **Sorts:** it sorts projects by Project Template, % Completed, Project ID, Title, Actual Hours, Actual End, Actual Start, Department, Owner, Project Type, Created Time, Project Code, Priority, Created By, Schedule End, Site, Actual Cost, Project Requester, Estimated Cost, Estimated Hours, Projected End, Status and Schedule Start.
- **Columns:** its chooser offers the same fields, with Actual Cost and Actual Hours among them.

Before this phase, ours sorted by twelve stored fields only. Phase 175 had left % completed, actual hours and actual cost out because they are worked out rather than stored.

- **Sort columns** in Table settings (`PROJECT_SORTS`, `src/lib/projects/list.ts`): after the twelve it had (Updated time stays, though the reference lacks it), every one of the reference's.
  - **Status** goes by name in the database.
  - The rest are worked out per project (`src/lib/projects/sort.ts`, pure, and `projectSortIds`, `src/lib/projects/sort-ids.ts`), as on the change, release and problem lists:
    - People, Department, Site, Project type and Project template go by name, case and accents aside, numbers in order.
    - **Created by** goes by the creator's name (it is not a relation here).
    - **Priority** follows its order in Setup.
    - **% completed** is the figure entered by hand, else the live tasks' progress, as the list's column shows it. A trashed milestone's tasks do not count (Phase 190).
    - **Actual hours** is the time logged on the project.
    - **Actual cost** is the cost worked out at closure, else the cost logged (labour and other charges), as the project's page shows it.
  - Projects without a value (nothing logged, nobody named) come last whichever way. Ties go by project number, newest first.
- **Paging under such a sort** works as on the other lists:
  - It looks through the newest 5,000 projects of the view.
  - The count and the pages follow the sort.
  - Both layouts follow it.
- **Columns** for the List view (`LIST_COLUMN_SETS.projects`, off until picked): **Actual cost** (two decimals) and **Actual hours** ("1.5 h"), read for the page's rows in one query (`loggedTime`). A project with nothing logged and no closing cost shows a dash, as its page shows nothing.
- **Fix:** a release's Sub releases tab put its parent release, with the Remove button's form, inside a paragraph, which HTML does not allow; React warned of a hydration error each time the tab showed a parent. The row is now a `div`.
- **Tests:**
  - **Unit tests:**
    - Every sort column the reference offers is here, each either worked out per project or one the database sorts; Status sorts by name.
    - Actual hours and cost: the time logged, the closing cost first, nothing when none.
    - A project's sort value: a figure, a name, the creator, the priority's place.
    - The order by actual hours with nothing logged last both ways (ties newest first), and by % completed.
    - The new columns are off until picked.
  - **An integration test on real projects:**
    - Project managers and creators by name, with none last both ways.
    - Priority in its Setup order against its name.
    - % completed: by hand, from live tasks, with a trashed milestone's task left out.
    - Actual hours and actual cost: from the time logged and the closing cost, with the list's own filter kept.
    - Status by the database.
    - The time logged read per project.
  - **A browser test:**
    - % completed sorts both ways from Table settings, with the address kept.
    - The Template view keeps the sort.
    - The % completed, Actual cost and Actual hours columns.

## Phase 212 — Custom views on a change's stage dates and Next review on

Seen in the reference while checking this phase (the New Custom View builders of its change and release lists; nothing was saved):
- **Change list:** its columns include four groups. Review Details holds Next Review On; UAT Details holds UAT Scheduled and Actual Start and End; Release Details holds Release Scheduled and Actual Start and End; Close Details holds Closure Code. It also offers Maintenance, Emergency, Freezed, Freeze Conflicted, Region and Workflow Execution.
- **Release list:** it offers Last Updated Time and Next Review On, with Roles, Scope, Emergency and Workflow.

Ours had none of these dates in either builder.

- **A date on a related row** (`via` on a date column, `src/lib/record-criteria.ts`): a condition can test a date kept on a to-many relation's row picked by a match, here a change stage's own schedule (Phase 205, `{ stageSchedules, stage }`).
  - A change "has" the date when that stage's row holds it.
  - A change without the stage's row has no date, the same as one whose row leaves it empty: "is empty" finds both.
  - "Is not" and "not between" keep the changes with no date, as on the change's own dates.
  - The filter is built in `record-criteria-where.ts`. The record's own dates keep the filter they had, so saved views and tests are unchanged.
- **The change builder** (`CHANGE_CRITERIA`) gains:
  - **Next review on.**
  - **UAT scheduled start** and **end**, and **UAT actual start** and **end**.
  - **Release actual start** and **end.**
- **The release builder** (`RELEASE_CRITERIA`) gains **Last updated time** (never empty) and **Next review on**.
- Every one takes the date operators and periods the other dates take.
- Not built:
  - **Release scheduled dates:** the Release stage's scheduled start and end (it keeps actual dates only, Phase 205).
  - **Maintenance:** changes from maintenance are known by the maintenance runs, not by a field of the change.
  - **Other reference columns:** Emergency, Freezed, Freeze Conflicted, Region, Workflow Execution, the release's Roles and Scope, and Workflow on releases. None has a field here.
- **Tests:**
  - **Unit tests:**
    - The new columns are offered (not the Release stage's scheduled dates) and take the date operators.
    - A stage's date as a filter: it holds the date; empty or missing counts as none; "is not" and "not between" keep undated changes; a range works either way round.
    - The record's own dates keep their old filters.
  - **An integration test on real changes and releases:**
    - UAT and Release dates before a day, between two days, on a day, and not empty.
    - "Is empty", "is not" and "not between" with a change lacking the row and one whose row leaves the date empty.
    - Next review on this week and not set.
    - A release's Next review on and Last updated time.
  - **A browser test:** the change builder offers the new columns, and "UAT scheduled start is empty" shows a new change while "is not empty" hides it.

## Phase 213 — The request list's Table settings as the reference has them

Seen in the reference while checking this phase: its request list has the Table Settings the other lists have:
- Records Per Page.
- Sort By Column, either way. It offers 38 of the request's columns: Total Cost, Subject, Mode, Last Updated By, Group, Requester Name, Created Date, Item, Workflow, Level, On Behalf Of User, Impact, Service Category, SLA, Resolved Time, Priority, Created By, Scheduled Start and End Time, Response Due Date, Last Updated Time, Sub Category, Status, Template, Request Type, Completed by Denial, ID, Responded Time, Urgency, Department, Editor, Technician, Due by date, Site, Completed Time, Service Cost, Category, Maintenance and Project ID. It also offers its demo's additional fields.
- Refresh Frequency.
- Display Density.

Ours had five fixed sorts in the filter panel (Newest first, Oldest first, Due soonest, Recently updated, Number), a rows-per-page menu, and no refresh.

- **Table settings** on the request list (`src/components/table-settings.tsx`, as on the other lists) replace the rows-per-page menu and the filter panel's sort. They keep the rest of the address: the view, filters, column searches, the advanced filter, the time range, the layout and the chosen columns. Table settings now carry a repeated address value, such as the request list's columns.
- **Sort columns** (`REQUEST_SORTS`, `src/lib/requests/sort.ts`): every one of the reference's that has a field here, either way.
  - **In the database:** ID, Subject, Created date, Due by date, Response due date, Responded time, Resolved time, Completed time (the closing time), Last updated time (the last activity) and Status (by name). Empty dates come last either way; ties go by request number, newest first.
  - **Worked out per request** (`requestSortIds`, `src/lib/requests/sort-ids.ts`), as on the change, release, problem and project lists:
    - Requester name, Technician, Group, Created by, Department, Site, Category, Sub category, Item, Level, Mode, Request type, SLA and Template go by name.
    - **Service category** goes by the template's service category.
    - **Priority**, **Impact** and **Urgency** follow their order in Setup.
    - Requests without a value come last either way.
    - The list pages through the view's newest 5,000.
    - The export follows such a sort over the same rows it exports (10,000 at most).
    - The board and By template keep newest first within their columns.
- **Older sorts are still read:** saved views and links keep working. Oldest first reads as Created date ascending, Due soonest as Due by date ascending, Recently updated as Last updated time descending, Number as ID descending, and Newest first as no column. A saved view is stored in the new form (`sort` and `dir`).
- **The column heads** that sorted the list (ID, Due by, Created) lead to the same columns, with the arrow showing which way.
- **Refresh frequency:** kept for each person, as on the other lists (Phase 193). The request list is now one of the lists that have it.
- Not built:
  - **Sorts:** Total Cost, Service Cost, Last Updated By, On Behalf Of User, Workflow, Scheduled Start and End Time, Completed by Denial, Editor, Maintenance and Project ID. None has a field to sort by here. (Phase 228 adds Total cost, Last updated by, Editor, Maintenance and Project ID.)
  - **Other settings:** sorting by additional fields, and Display Density.
- **Tests:**
  - **Unit tests:**
    - The reference's sort columns are offered (not those without a field).
    - Each sort is either worked out per request or a database order: due dates with empty last, status by name, the number alone.
    - The sort in an address: a column and a way, each older sort read as its column, and junk read as none.
    - The address written back with its way.
    - A request's sort value: a name, the template's service category, a pick list's place, with no technician last both ways.
    - Older tests now expect a saved "oldest first" view stored as Created date ascending, and the request list among the refresh lists.
  - **An integration test on real requests:**
    - Technicians by name, with none last both ways.
    - Urgency in its Setup order against its name.
    - The template's service category, and the template.
    - The list's own filter kept.
    - Due by date with no date last both ways.
  - **A browser test:**
    - Subject sorts both ways from Table settings, with 10 rows a page and the chosen columns kept in the address.
    - An older `sort=oldest` link still sorts oldest first.
    - The refresh frequency is kept across a reload, then turned off.

## Phase 214 — Display density in Table settings

Seen in the reference while checking Phase 213: its lists' Table Settings end with Display Density, Compact or Comfort, beside Refresh Frequency. Ours had neither choice on its lists (the Activities board has its own, Phase 156).

- **Display density** at the foot of Table settings on every list that has them:
  - the change, release, problem, project, purchase order and request lists;
  - a project's Tasks and Milestones tabs.
- **Compact or Comfort**, kept for each person and apart for each list, on their user record as the refresh frequency is (Phase 193).
  - It has its own Save ("Compact rows." / "Comfort rows."), so it does not wait on the sort and page settings.
  - **Comfort** is the rows every list had before, so nobody's lists change until they choose; **Compact** takes about half the space above and below each cell.
  - Table settings' icon shows as in use when Compact is chosen.
  - Other people's choices are untouched, and the refresh frequency and the density do not overwrite each other.
- **Where it is kept** (`src/lib/list-density.ts`, pure, with `listDensityFor` and `saveListDensity` in `list-refresh-store.ts`):
  - Migration `phase214_list_density` adds one empty column, `User.listDensity`; no rows change.
  - A list set to Comfort is left out of what is stored, and anything stored that is not a choice is ignored.
- **The tables** (`Table` in `src/components/ui.tsx`, and the request list's own table) take a `compact` flag and mark themselves `data-density="compact"`.
- Not built: the reference's density on lists without Table settings (Activities keeps its own, on its board), and a density for the whole desk at once.
- **Tests:**
  - **Unit tests:** the two choices, the lists that have them, Comfort until chosen, and the store with one list changed (Comfort left out, junk dropped).
  - **An integration test on user records:** kept per person and per list; Comfort leaves the list out; the refresh frequency and the density leave each other alone; junk and a missing person are ignored.
  - **A browser test:** the problem list goes Compact across a reload while the request list stays Comfort until it is set on its own, then both go back to Comfort.

## Phase 215 — Additional fields as list columns and sorts

Seen in the reference while checking Phases 210 and 213: its problem and request lists offer the demo's additional fields as columns and in Sort By Column (Impact Start Time, Problem Type, Reason for Outage, Impact End Time on problems). Ours offered a record's additional fields in custom views only (Phase 173).

- **Columns:** the change, release, problem, project and purchase order lists' column choosers offer the module's active additional fields (Setup › Additional fields) after their own columns, off until picked. Each shows its value as the record's page does: an option's label, the labels of a multi-select, "Yes" for a ticked box, the text or date as kept. A field switched off in Setup drops out of the chooser and of the columns it was picked in, and comes back with them when it is switched on again. Its key is `cf.<key>`, as in custom views (`src/lib/list-fields.ts`, pure, and `list-fields-store.ts`).
- **Sorts:** the same fields are sort columns in Table settings, either way.
  - **Worked out per record** (`fieldSortIds`), over the view's newest 5,000, as the other worked-out sorts.
  - A number field sorts by its number; the others by the words shown (an option by its label, not its key's place); dates, kept as yyyy-mm-dd, sort in order.
  - Records without a value come last whichever way; ties go by number, newest first.
  - The purchase order list's Data Export keeps such a sort, as it keeps the other worked-out sorts (`listSortIds`, `src/lib/purchases/list-query.ts`).
- **The column lists** (`src/lib/list-columns.ts`) take a list's extra columns where they offer, choose and save its own; nothing changes for lists without additional fields.
- Not built:
  - **The request list's additional fields** (requests keep theirs in their own field list, with their own columns) as columns and sorts (built in Phase 216).
  - **Other columns and sorts:** the Template views' cards do not show additional fields, and Project Tasks and Milestones offer none (a project's Tasks tab got them in Phase 217).
- **Tests:**
  - **Unit tests:**
    - The fields as columns and sorts.
    - Chosen, kept in order, and dropped when switched off.
    - The value as shown, and the sort value: a number, a label, none.
    - The order, empty last both ways, an option by its label.
  - **An integration test on real problems:**
    - The module's active fields in Setup's order (none for a list without them).
    - A chosen field column kept for the person, while a switched-off one is not.
    - Records sorted by a number and by a pick list's label, empty last both ways, with the list's own filter kept.
  - **A browser test:** a number field made in Setup sorts the problem list most first and shows as a column, then the columns go back as they were.
- **Batch check for Phases 201–214:** the full browser suite was run on a production build (462 passed). Two older tests failed there on timing, not on the product, and passed on the dev server; both are now hardened:
  - The Milestones tab's sort steps (phase191) open, fill and apply Table settings in one retried step, because a menu closed by a late refresh after the layout change left Apply hidden.
  - The consumables test (phase11) names its consumable per run, and waits longer for the Issued message.
  The three tests that need dev settings ran on the dev server and passed.

## Phase 216 — The request list's additional fields as columns and sorts

Seen in the reference while checking Phase 213: its request list's Sort By Column lists the demo's additional fields after the request's own columns, and its column chooser offers them.

- **Columns:** the request list's column chooser offers the request's active additional fields (Setup › Request fields) after its own columns.
  - Each field column shows its value as the request's page does (an option's label, "Yes" for a ticked box, the text, number or date as kept).
  - Field columns come after the list's own, in the order chosen.
  - As the request list's columns always have, they live in the address (`col=cf.<key>`), so links and saved views keep them. The address takes only the key form, at most 20 fields.
  - A field that is gone or switched off is left out, as it is from the request form.
- **Sorts:** Table settings offers the same fields as sort columns (`sort=cf.<key>`), either way.
  - **Worked out per request** (`requestFieldSortIds`, `src/lib/requests/sort-ids.ts`), as Phase 215's lists do: a number by its number, the rest by the words shown, empty last whichever way, over the view's newest 5,000.
  - The export follows such a sort over the rows it writes (10,000 at most).
  - The board and By template keep newest first within their columns.
  - A sort by a field no longer active falls back to newest first.
- **The pieces:**
  - `parseColumns` and `requestSortOf` read the field keys.
  - The request table renders the field cells after its own.
  - Field definitions come from `requestFieldDefs`.
- Not built: the request list's field columns in the card, split and board layouts. The column search row for field columns came in Phase 222.
- **Tests:**
  - **Unit tests:**
    - Field columns after the list's own, in order, key form only, at most 20.
    - Kept in the address and a saved view.
    - Field sorts read in the key form either way and written back.
    - No database order for a field sort.
  - **An integration test on real requests:**
    - The active fields in Setup's order.
    - Requests sorted by a number and by a pick list's label, empty last both ways, with the list's filter kept.
  - **A browser test:**
    - A number field made in Setup sorts the request list most first.
    - It shows as a column kept in the address.
    - The field is switched off at the end.

## Phase 217 — The Tasks tab's task template sort and task fields

A project's Tasks tab (Phase 182) had left out the reference's Task Template sort, and Phase 215 left its additional fields out.

- **Task template** is a sort column of the Tasks tab's Table settings, by the template's name, case aside; tasks added without a template come last whichever way (`TASK_SORT_COLUMNS`, `sortTasks`).
- **The task module's active additional fields** (Setup › Additional fields › Tasks) are List view columns and sort columns of the Tasks tab, as on the other lists (Phase 215):
  - Columns show the value as the task's page does.
  - Sorts are worked out over the project's tasks in memory, as the tab's other sorts are (`sortItemsByField`): a number by its number, the rest by the words shown, case aside, empty last whichever way, ties in the tab's own order.
  - The sort stays in the tab's address through its views and layouts; a field switched off drops out of both.
  - Another module's fields are not offered.
- Not built: additional fields on the Milestones tab (milestones have none), and the reference's task ID and WorkLog Timer columns (Phase 182).
- **Tests:**
  - **Unit tests:**
    - The Task template sort is offered and read.
    - Tasks by the template's name with none last both ways.
    - Tasks in a field's order: case aside, empty last both ways, ties in the tab's order.
  - **An integration test:** the task module's active fields only (not a switched-off one, not another module's), chosen as a column and kept for the person.
  - **A browser test:**
    - A task field made in Setup and filled on two tasks sorts the List view A to Z, with Task template offered.
    - The field shows as a column, then the columns go back as they were.

## Phase 218 — Favourite views and the view search

Phases 172 to 175 left out two things seen in the reference's view menus: the star that makes a view a favourite, and the Search Views box at the top of the menu.

- **Where:** the view menu of the change, release, problem, project and purchase order lists, the lists with custom views.
- **The star** beside each view the person can open:
  - It is on built-in views, public views and private views alike.
  - A star adds the view to **Favourites** at the top of the menu, in the order starred; the star again, in either place, takes it off.
  - The star is a plain form (`setFavouriteViewAction`), so it works before the page's scripts load; the list reloads with the new Favourites.
  - No favourites: no Favourites section (Phase 219 shows it, saying it is empty).
- **Favourites** are the person's own, per list:
  - They are kept on their user record (`User.favouriteViews`, JSON: list to view keys).
  - They are saved under the same row lock as the other list settings (Phase 214), so two stars at once both count.
  - A built-in view is kept by its key, a custom view as `cv:<id>`, up to 20 per list (the newest kept).
  - A favourite the person can no longer open is not shown and stays harmless: Trash without the delete permission, a view that was deleted, or someone else's view made private.
- **Search views:** a box at the top of the menu hides, as the person types, every view whose name does not hold the words, case aside: built-in views, Favourites, Public views and My views. It works in the page, with nothing sent (`ViewMenuSearch`).
- The menu now scrolls when its views are taller than the window.
- **Saving a view keeps an additional field's sort:** saving a custom view kept the list's layout, rows per page and order, but dropped a sort on an additional field (`sort=cf.<key>`, Phases 215 and 216). Now the field key form is kept as well.
- **The pieces:**
  - `src/lib/favourite-views.ts` (pure): keys, reading, starring.
  - `src/lib/favourite-views-store.ts`: reading and saving.
  - `src/components/favourite-star.tsx`: the star, the Favourites section and `favouriteMenu` for a list page.
  - `src/components/view-menu-search.tsx`: the search box.
  - `ViewSelector` takes `search`, `favourites` and `star`.
- **Not built here:** pinned quick links (the reference's pinned views) came in Phase 220. Favourites on the request list, and dropping a deleted view's star for its owner, came in Phase 219.
- **Tests:**
  - **Unit tests:**
    - Favourite keys: built-in view keys and `cv:<id>` only.
    - The lists with a view menu.
    - Stored favourites read with bad keys, unknown lists and repeats left out.
    - Starring at the end, starring again moving the view to the end.
    - Taking a star off, and the list left out when none is left.
    - At most 20, the newest kept.
  - **An integration test on real users:**
    - Favourites per person and per list in the order starred.
    - Taking a star off.
    - Four stars sent at once count once each.
    - The other list settings left alone, and the other way round.
    - Stored junk ignored, and a person who is gone.
  - **A browser test on the problem list:**
    - Search views hides the views without the words.
    - A star adds Pending problems to Favourites, which opens it.
    - A private custom view starred after it.
    - The search reaching Favourites and My views.
    - Another technician has no Favourites.
    - Both stars taken off, then the view deleted.

## Phase 219 — Favourites on the request list, and moving them

Seen in the reference while checking this phase: its request list's view menu has the same Search Views box and FAVORITES section as its other lists.
- Each view has "Add to favorites".
- A starred view shows under FAVORITES and keeps its place in its group, with the star filled.
- In FAVORITES each view has a cross ("Remove from favorites") and a handle to drag it.
- An empty FAVORITES says "No favorites".

A Pending Requests star was added there and taken off again.

- **The request list's view menu** has Phase 218's search box, Favourites and stars:
  - Each of its built-in views has a star.
  - So does each of the person's saved views (My views).
  - A saved view is kept as `cv:<id>`, as a custom view is.
  - The request list is now one of the favourite lists (`FAVOURITE_LISTS`). Built-in view keys may hold underscores (`due_today`).
- **Favourites always show**, as in the reference: with none, the section says "No favourites yet. Star a view to keep it here." This holds on every list with favourites.
- **Moving favourites:**
  - Each favourite has "Move up" (not the first) and "Move down" (not the last) in place of the reference's drag handle (`withFavouriteMoved`, `moveFavouriteViewAction`).
  - A move swaps it with its neighbour under the person's row lock.
  - At either end, or for a view that is not a favourite, nothing moves.
- **Removing a view takes its star with it** for its owner:
  - A request list saved view, or a custom view on the other lists.
  - Someone else's star on a deleted public view is still only hidden.
- **Not built:**
  - Pinned quick links (built in Phase 220).
  - Dragging favourites (they move with the buttons).
  - The reference's request menu groups: My groups, Shared requests and Request type. Our request views are a single list.
- **Tests:**
  - **Unit tests:**
    - The favourite lists with the request list.
    - Keys with underscores.
    - The request list's stored favourites read; a list not known dropped.
    - Moving up and down, the other lists left alone.
    - Nothing moved at either end or for a view that is not a favourite.
  - **An integration test on real users:**
    - The request list's built-in and saved views starred apart from another list.
    - Moved up and down, and staying put at the ends.
    - Moves sent at once keeping every favourite.
    - A removed saved view's star dropped.
    - A person who is gone.
  - **A browser test on the request list:**
    - The empty section.
    - Search views.
    - Two stars and a move up.
    - A saved view starred.
    - A favourite opening its view.
    - Removing the saved view taking its star.
    - Both stars off.
  - The Phase 218 browser test now expects the empty section's words.

## Phase 220 — Favourites pinned as quick links

Seen in the reference while checking this phase: its FAVORITES heading has a pin, titled "Pinning will show the favorites as quick links on the top. Quick link count will be based on the screen resolution."
- Pinned, the favourites show as a row of pill links after the list's title and filter icon, and the pin reads "Unpin favorites".
- Two request views were starred and pinned there to see it; all of it was taken off again.

- **The pin** sits on the Favourites heading of every list with favourites:
  - The change, release, problem, project, purchase order and request lists.
  - "Pin favourites as quick links" or "Unpin favourites", with its state for screen readers.
  - Pinning keeps the favourites as they are; unpinning only hides the quick links.
- **Quick links** (`QuickLinks`, `src/components/favourite-star.tsx`):
  - When pinned, the person's favourites show after the list's title and filter icon (the request list's after its filters), in their order.
  - Each is a link to its view; the open view is marked.
  - They scroll sideways when there are more than the width holds, where the reference shows as many as the screen allows.
  - On a phone they stay in the view menu only.
  - No favourites: no quick links.
- **Kept per person and per list:** `User.pinnedFavouriteLists`, the lists pinned.
  - Migration `phase220_pinned_favourites` adds the column with an empty default; no rows change.
  - The pin is saved under the person's row lock, with their favourites (`setFavouritesPinned`).
  - The page reads both in one query (`favouriteStateFor`).
- **Not built:** dragging quick links to reorder them (they follow the Favourites order, which moves with its buttons).
- **Tests:**
  - **Unit tests:**
    - A list pinned once and unpinned, the others kept.
    - Lists not known, and repeats, dropped.
  - **An integration test on real users:**
    - Not pinned for a new person.
    - Pinned per person and per list, and unpinned again.
    - The favourites kept through both.
    - Pins sent at once beside a star counting each list once.
    - A person who is gone.
  - **A browser test on the change list:**
    - Two favourites with no quick links until pinned.
    - Pinned: the quick links in order, the open view marked.
    - A quick link opening its view, and kept through a reload.
    - The problem list with none.
    - Unpinned, then the stars taken off.

## Phase 221 — The request list's views as the reference has them

Seen in the reference while checking Phase 219: its request list's view menu offers more than ours had.
- **Public Views:** All My Requests, All Requests, Awaiting My Update, Canceled Requests, Completed Requests, My Completed Requests, My Open Or Unassigned, My Open Requests, My Overdue Requests, My Pending Requests, My Pending Requests or Tasks, My Requests Due Today, My Requests On Hold, Open Requests, Overdue Requests, Pending Requests, and a view each for requests approved by me, created today, due today, followed by me, from maintenance, on hold, pending approval, raised by direct reportees, rejected by me, unassigned, and updated by me.
- **Shared Request:** Pending Requests Shared with me, Requests Shared with Me.
- **My Groups:** a view per group, and All My Groups.
- **Request Type:** Incidents, Service or Both.
- Trashed and Archived Requests.

The views opened there agreed with the readings below: All My Requests, My Open Requests, My Open Or Unassigned, My Pending Requests and a group's view, over its "updated during the last 30 days". The others are read from their names. Its All My Groups left out an unassigned request of a group it lists under My Groups (perhaps a group the demo's technician is not in); ours takes every group the person is in, our reading.

- **New views** (`VIEWS`, `buildListWhere`, `src/lib/requests/queries.ts`); "my" is the request's technician, as in the views we had:
  - **My open or unassigned:** open requests that are the person's or have no technician.
  - **All my requests:** the person's requests, in any status.
  - **My overdue requests**, **My requests due today** and **My requests on hold:** the existing Overdue, Due today and On hold views, for the person's own requests.
  - **My completed requests:** the person's requests in a completed status (resolved, closed or canceled).
  - **Canceled requests:** requests in the Canceled status (by its system key), whoever holds them.
  - **Pending requests shared with me:** Shared with me, open ones only.
- **My groups** in the view menu (`view=my_groups`):
  - A view per active technician group the person belongs to, by name: the group's open requests, titled with the group's name (`view=my_groups&group=<id>`).
  - **All my groups:** the open requests of all of them.
  - A group the person is not in shows nothing there.
  - The section shows only for people in a group.
  - Each group view takes a star (`grp_<id>`) like the other views.
  - Leaving a group's view for another view leaves its group behind; a group chosen in the filter panel still stays with the view.
- **Request type** at the foot of the view menu: Incidents, Service requests or Both. It sets the list's kind filter (the filter panel's Kind) and keeps the view.
- **Read with care:** the address's view is taken only from the list's own views. Before, `view=toString` was read as a view and broke the list.
- **Not changed:**
  - Our Open requests stays every open request; the reference's Open Requests is the Open status alone, and its Pending Requests is ours.
  - Our names stay where the views were already there (Unassigned, Overdue, Due today), so links and saved views keep them.
- **Not built:** the reference's My groups for a person outside every group (it lists them; ours hides the section). The grouping under Public views and Shared request came in Phase 242.
- **Tests:**
  - **An integration test on real requests:**
    - The new views' names.
    - The person's own requests by state: all, open or unassigned, overdue, on hold, completed (closed and canceled).
    - Due today for the person, with an overdue one due two days ago left out.
    - Canceled whoever holds them; Shared with me and its open part.
    - My groups: all, one, and a group the person is not in.
    - `toString` and `constructor` not read as views.
  - **Unit test:** a group view's key is a favourite key.
  - **Browser tests:**
    - A technician's My groups: their group and All my groups, not another group.
    - A group's view titled by name with its request, marked in the menu, with a star, then left for All requests without the group.
    - The new views in the menu; Canceled requests opened; Request type Service requests kept with the view, then Both.

## Phase 222 — Searching the request list's additional field columns

Phase 216 left the column search row (Phase 80, the reference's search under the column heads) without boxes for the additional field columns. The reference offers a box under each of its columns; its field columns were not opened there for this phase.

- **A box for each additional field column** in the request list's column search row, under the field's column when it is shown (`cs_cf.<key>` in the address, beside the list's own `cs_<column>`).
- **What a box matches** is what the column shows (`fieldSearchFilters`, `src/lib/list-fields.ts`):
  - **Pick lists and multi-selects:** any option whose label holds the words, case aside. The stored key alone does not match.
  - **Check boxes:** "Yes" (or part of it) finds the ticked ones; nothing else matches.
  - **Numbers:** the number itself; a value kept as text matches by its digits.
  - **Text, text areas and dates** (kept as yyyy-mm-dd): the words, case aside.
  - A box no value can match (no label holds the words) finds nothing.
- **With the rest of the list:**
  - Every box must match, the list's own boxes included.
  - The boxes stay in the address with the view, the columns and the other filters, and in a saved view.
  - Clear takes them all off.
  - A field switched off or removed in Setup is left out, as its column is.
  - At most 20 field boxes are read from the address, 100 characters each.
- **The export** follows them: the CSV holds the same requests as the list (`buildListWhere` takes the active fields in both).
- **In the database:** a JSON path filter on `Request.customFields`, case-insensitive for text, so nothing is filtered in memory.
- **Not built:** the column search row on the card, split and board layouts, which have no column heads.
- **Tests:**
  - **Unit tests:**
    - Options by label (one, several, none), a multi-select by label.
    - A ticked box by "Yes" and not by "no".
    - Text trimmed; a number by value and digits; an empty box.
    - The address: key form only, trimmed, empty boxes dropped, at most 20.
    - Kept in the address and a saved view, and cleared.
  - **An integration test on real requests:**
    - Text in any case; a date by its digits.
    - A pick list and a multi-select by label (not by key).
    - A number by its value; a ticked box by "Yes".
    - Two boxes and the Subject box together.
    - A switched-off or unknown field left out.
  - **A browser test:**
    - A text field made in Setup, shown as a column, searched in upper case.
    - The box kept with its value and columns.
    - With the Subject box, nothing matches.
    - Clear brings both requests back.
    - The field is switched off at the end.

## Phase 223 — Number conditions in custom views

Seen in the reference while checking this phase: its project list's New Custom View offers Estimated Cost, Estimated Hours, Actual Cost, Actual Hours and % Completed. For a number column, its operators are is, is not, is empty, is not empty, greater than, lesser than, greater or equal, lesser or equal, between and not between. Nothing was saved there.

Before this phase, custom views had no number conditions. The projects' estimated hours and cost were left out (Phase 175), and number additional fields took only is, is not and empty.

- **Number columns** (`kind: "number"`, `src/lib/record-criteria.ts`) take the reference's operators, worded for numbers: is, is not, greater than, less than, greater than or equal to, less than or equal to, between, not between, is empty, is not empty (`NUMBER_OPS`, `operatorLabel`).
  - **Between and not between** take two numbers, in either order.
  - **Is not and not between** keep records with no number, as "is not" does for the other columns.
  - A whole-number column takes whole numbers only ("Enter a whole number.").
- **On the project list:** Estimated hours (whole numbers) and Estimated cost.
  - Still left out: % completed and actual cost, because the list shows figures worked out from the tasks or at closure, which a condition on the stored value would not match. Actual hours (summed from the time log) is left out too.
- **Number additional fields** on the change, release, problem, project and purchase order lists take the same operators.
  - They are compared as JSON numbers in the database.
  - A value kept as text never compares.
- **The builder:**
  - Number boxes, two of them ("From" and "To") for a range.
  - Its row check names a missing end ("Row 1: enter both numbers.").
  - The server checks the conditions again whenever they are read, and leaves out a condition that is not a number.
- **Not built:**
  - Number conditions on the request list's advanced filter (its own criteria; built in Phase 224).
  - The purchase order's total cost, which is worked out from the lines and not stored (its stored amounts and rates came in Phase 225).
- **Tests:**
  - **Unit tests:**
    - The number operators and their words.
    - Range checks (both numbers, either order) and whole numbers.
    - Number columns' filters, with empty records kept for "is not" and "not between", and not added where every record has a number.
    - Number fields' comparisons and ranges.
    - The project columns.
    - Older tests now expect number fields to take the comparisons.
  - **An integration test on real projects:**
    - The estimated cost compared, decimals included.
    - The hours in a range either way round, with projects without a figure kept by "not between" and "is not".
    - "Is empty".
    - A number additional field compared and in ranges.
    - Joined with all and any.
    - A fraction for the hours, and a range with one end, left out.
  - **A browser test:**
    - The operators' words for Estimated cost.
    - "Between" refused with one end.
    - Then 2,000 and 100 keep the two cheaper projects.
    - "Greater than 1,500" keeps only the dearest.

## Phase 224 — Number comparisons in request conditions

Phase 223 gave custom views the reference's number operators. The request conditions are a separate language (`src/lib/requests/criteria.ts`) shared by the request list's Advanced filter, SLAs, business rules, auto-assign, form rules, triggers, notifications, custom actions and the archive's exclusions, and it had only the text and pick-list operators.

- **Number additional fields** take the same operators as in custom views: is, is not, greater than, less than, greater than or equal to, less than or equal to, between, not between, is empty, is not empty (`NUMBER_OPERATORS`).
  - A comparison takes a number, a range two in either order. Anything else is refused when the conditions are saved or read from the address.
  - The comparisons apply to additional fields only; the request's own fields keep their operators.
  - The reference's request conditions were not opened for this phase; these are the operators its custom views use for numbers (Phase 223).
- **The same answer in the list and the rules:**
  - The Advanced filter compares in the database (JSON numbers, `criteria-where.ts`).
  - The rules compare on the request as they run (`evaluateCriteria`).
  - A value that is not a number is never greater, less or between; "not between" keeps it, and an empty value.
- **Fixed:** "is" on a number field in the Advanced filter looked for the text "12" while the field keeps the number 12, so it found nothing. It now finds either; "is not" leaves both out.
- **The condition editor:**
  - Offers the comparisons on number fields only, with number boxes and two for a range ("From" and "To").
  - Text, text area and date fields keep the text operators, as before (date fields compare days from Phase 264).
  - A saved condition keeps an operator the field no longer offers, such as a number field's old "contains".
- **Not built:** comparisons on dates kept as text in additional fields (built in Phase 264), and on the request's own numbers (none are offered in the conditions).
- **Tests:**
  - **Unit tests:**
    - Number fields compared as numbers ("12" is not less than "9").
    - Ranges either way round.
    - A value that is not a number, a list and an empty value.
    - Comparisons refused on the request's own fields, without a number, or with one end of a range.
  - **An integration test on real requests:** the Advanced filter and the rules give the same requests for greater than, less than or equal to, between and not between; "is" finds the number and decimals; "is not" and "is empty"; comparisons joined with a subject condition, all or any.
  - **A browser test:**
    - A number field made in Setup, with the operators' words.
    - "Greater than 9" keeps 12 and 120, not 3.
    - Between 100 and 10, the other way round, keeps 12.
    - "Is 120" finds that request.
    - The field is switched off at the end.

## Phase 225 — The purchase order's other columns in custom views

Seen in the reference while checking this phase: its purchase order list's New Custom View offers Additional Tax, Additional Tax Rate, Billing address, Cost Adjustment, Cost Center, Created Date, Currency, Discount, Discount Rate, Exchange Rate, GL Code, Name, Owner, Place, PO #, Received Date, Remarks, Requested by, Required By, Sales Tax, Sales Tax Rate, Shipping address, Shipping Cost, Signing Authority, Sites, Status, Sub Total, Template, Terms, Total (Net), Total Cost and Vendor. Nothing was saved there.

Ours (Phase 180) offered the people, vendor, status, cost center, GL code, site and dates.

- **New columns,** all kept on the order (`PURCHASE_CRITERIA`):
  - **Numbers** (Phase 223's operators): PO number (whole numbers), Discount rate, Shipping cost, Sales tax rate, Additional tax rate and Cost adjustment.
    - Every order holds them (0 by default), so they have no empty test.
  - **Currency:** the currencies listed in Setup, by code and name.
    - An order in the base currency keeps none, which "is empty" finds.
  - **Text:** Shipping address, Billing address, Terms, Place, Signing authority and Notes (the reference's Remarks), matched in any case.
- **Not built:**
  - The totals worked out from the lines: Sub total, Discount and Sales and Additional tax as amounts, Total (net) and Total cost (built in Phase 226).
  - Exchange rate: the order keeps none; it is the currency's, in Setup.
  - Received date: an order keeps the quantity received on each line, not a date.
  - Template: an order does not record the template it was made from.
- **Tests:**
  - **Unit tests:**
    - The new columns' names.
    - No empty test on amounts; whole numbers for the PO number.
    - The currency's operators.
    - The filters for a range of shipping costs, a discount rate that is not 0, terms in any case and a currency.
    - The worked-out totals still not offered.
  - **An integration test on real orders:**
    - Shipping cost over an amount, in a range and 0.
    - A discount rate that is not 0.
    - The sales and additional tax rates together.
    - A negative cost adjustment.
    - The PO number from one order on, and a fraction refused.
    - A listed currency, and the base one as empty, with the builder offering the listed currency by code and name.
    - Each text column in any case, and an empty one.
  - **A browser test:**
    - Two orders made with a shipping cost and terms.
    - The builder lists the new columns.
    - Shipping cost has no empty test.
    - "Greater than 100" keeps the dearer delivery.
    - "Terms contains NET 30" keeps the other.

## Phase 226 — A purchase order's totals in custom views

Phase 225 left out the reference's Sub Total, Discount, Sales Tax, Additional Tax, Total (Net) and Total Cost. An order does not store them: they are worked out from its lines, as its page shows them.

- **Six new columns** of the purchase order custom views, named as the order's page names them: Sub total, Discount, Total (net), Sales tax, Additional tax and Total cost.
  - They take the number operators of Phase 223.
  - There is no empty test: an order without lines has totals of 0.
- **Worked out as the page works them out:**
  - A new kind of column, `worked` (`src/lib/record-criteria.ts`), names a value worked out per record.
  - Before the list filters, the custom view step (`customViewState`, `workedMatches` in `src/lib/custom-view-worked.ts`) works out every order's totals with the page's own `orderTotals`.
  - It turns each such condition into the orders it matches, to the cent (`numberMatches`), and the rest of the view filters as before.
  - The list, its export and its counts follow the same view.
- **Cost:**
  - A view with such a condition reads every order's lines once, however many total conditions it has.
  - A view without one reads nothing more.
  - There is no cap; a desk with very many orders would see such views take longer.
- **Not built:** sorting a custom view by a total beyond the list's own Total cost sort (Phase 196), and the reference's item-level cost center and GL code (built in Phase 266).
- **Tests:**
  - **Unit tests:**
    - A worked-out number matched to the cent, a range either way round, and a value that is not a number.
    - A worked-out condition filtering by the records worked out first, or matching nothing without them.
    - The six columns and their operators.
    - A range with one end left out.
    - An older test now expects Total cost as a worked-out column.
  - **An integration test on real orders through the list's custom view step:**
    - The totals as the page works them out (line tax, discount, sales and additional tax, shipping).
    - The total cost compared, in a range outside, and to the cent.
    - The sub total, discount, net and taxes.
    - Worked-out and stored conditions joined, all or any.
    - A condition that is not a number left out.
  - **A browser test:**
    - Two orders of one and ten monitors.
    - The totals offered with no empty test.
    - "Total cost greater than 1,000" keeps the ten.
    - "Sub total between 500 and 100" keeps the one.

## Phase 227 — A project's % completed, actual hours and actual cost in custom views

Seen in the reference while checking Phase 223: its project custom views offer % Completed, Actual Hours and Actual Cost. Phase 175 left them out, as the list shows them worked out rather than stored. Phase 226's worked-out columns now carry them.

- **Three new columns** of the project custom views, worked out as the project list and page show them (`projectFigures`, `src/lib/custom-view-worked.ts`):
  - **% completed:** the figure entered on the project, else its live tasks' progress (a trashed milestone's tasks left out). There is no empty test: a project without tasks is at 0%.
  - **Actual hours:** the time logged on the project, in hours.
  - **Actual cost:** the cost worked out at closure when there is one, else the cost logged with its other charges.
  - Actual hours and cost are empty until time is logged, as the page shows none. They take "is empty" and "is not empty"; "is not" and "not between" keep the empty ones, as they keep an empty stored number.
- **The worked-out columns** (Phase 226) may now be empty (`nullable`), and `numberMatches` reads a record without the value as empty.
  - Each source is read once for all of a view's conditions on it: every project with its live tasks' progress and its logged time.
- **Tests:**
  - **Unit tests:** an empty worked-out value for every operator; the project columns and which take the empty test.
  - **An integration test on real projects through the list's custom view step:**
    - % completed from tasks (a trashed task left out), from the figure entered, at 0 and in a range.
    - Actual hours from the time logged, and empty.
    - Actual cost from closure over the time logged, and from the time logged with other charges.
    - Joined with stored columns, all or any.
  - **A browser test:**
    - Two projects at 85% and 10%.
    - % completed has no empty test.
    - "Greater than 50" keeps the first.
    - "Actual hours is empty" keeps both (nothing logged).

## Phase 228 — More of the reference's request list sorts

Phase 213 left out ten of the reference's request list sorts as having no field here. Five now have something behind them.

- **New sort columns** in the request list's Table settings, worked out over the view's newest 5,000 as the other worked-out sorts are (empty last whichever way, ties newest first):
  - **Editor:** the request editor's name (Phase 61).
  - **Last updated by:** the last person in the request's history; automation and the system do not count.
  - **Maintenance:** the name of the maintenance schedule whose latest successful run raised the request.
  - **Project ID:** the number of the project the request is linked to, the lowest when there are several.
  - **Total cost:** its worklogs' cost and other charges. A request without worklogs has none.
- **How they are read:**
  - Each is looked up in its own table for the candidates only (`lookedUpValues`, `src/lib/requests/sort-ids.ts`): the history, the maintenance runs, the project links, the worklogs.
  - The export follows these sorts over the rows it writes, as it follows the others.
- **Still not built:** Workflow, Scheduled start and end time, Service cost, On behalf of user and Completed by denial, which have nothing behind them here.
- **Tests:**
  - **Unit tests:**
    - The new labels offered and the five still left out.
    - A looked-up value sorted both ways, with ties newest first and none last.
    - The editor's name trimmed.
    - A sort read from the address.
  - **An integration test on real requests:**
    - Editors by name.
    - Who last updated each, a later system entry ignored.
    - The raising schedule's name.
    - The lowest linked project number.
    - Worklog totals with other charges, and none without worklogs.
    - Each both ways where the order differs.
  - **A browser test:**
    - Three requests, two with a worklog's other charges.
    - The five new sorts offered.
    - Total cost most first and least first, the unlogged one last both times.

## Phase 229 — More of the reference's request list columns

The reference's column chooser for the request list offers about seventy columns; ours had ten. Twenty-three more are now columns here, each one whose value in the reference is clear and has a field here.

- **New columns** in the request list's Columns menu, all off by default and shown after the first ten, before additional fields:
  - **Times:** Response due date, Responded time, Resolved time and Completed time, in the request's site's time zone.
  - **Records the request points to:** Created by, Department, Request type, Mode, Level, Impact, Urgency, Sub category, Item, Template, Service category (its template's), SLA and Editor.
  - **Approval status:** Pending approval, Approved or Rejected; none while the request has no approvals.
  - **Kept in other tables,** read as their sorts are (Phase 228): Last updated by, Maintenance, Project ID (with the project prefix) and Total cost (in the desk's currency).
  - **Linked requests:** the request this one is linked to, as the reference shows it.
- **How they are read:**
  - Only for the requests on the page and only for the columns shown (`src/lib/requests/list-cells-data.ts`): one query for the request's own values, and one per looked-up column.
  - The column texts are worked out in `src/lib/requests/list-cells.ts`.
  - The chosen columns stay in the address and in saved views, as the first ten do.
  - The Columns menu scrolls, now that it lists over thirty columns.
- **Not changed:** the export keeps its own fixed columns, and the new columns have no box in the column search row.
- **Still not built:**
  - **Not yet checked against how the reference shows them,** though there is something here they could read: Email id (the requester's address, or the addresses to notify), Tasks, Editor status and Worklog timer.
  - **Nothing behind them here:** On behalf of user, Completed by denial, Service cost, Workflow, and Scheduled start and end time.
  - **The demo's own additional fields:** Employee ID, Employee name, Employee type, Resolvers involved, Role, Address, Root cause, Workaround and the like. Our own additional fields are columns since Phase 216.
- **Tests:**
  - **Unit tests:**
    - The new columns off by default, after the first ten, with the sorts' names.
    - Their place in the address and a saved view.
    - What each reads.
    - The texts for names, dates, the approval, the linked request, a project and an amount, and none when empty.
  - **An integration test on real requests:**
    - Nothing read when none is shown.
    - Every pointed-to record's name, the dates and the approval.
    - Last updated by, the raising schedule, the project with its prefix and the worklogs' total with other charges.
    - None on a request without them, and the request it is linked to.
  - **A browser test:**
    - A request with a worklog's other charges.
    - The new columns offered and off in the Columns menu.
    - Total cost, Created by and Approval status ticked, shown in that order after Created, with the cost and no approval.

## Phase 230 — The worklog timer in the request's Properties, and the Tasks and Worklog timer columns

Seen in the reference on 17 November 2026: the request's Properties end with a Worklog Timer row; its list's Tasks and Worklog Timer columns show a request's tasks done and who is timing it. We had a timer on the Worklogs tab only (a worklog without an end while it runs).

- **Worklog timer row** in the request's Properties, after Due by:
  - It says who is working on the request, worded for the viewer: "No one is working on this request", "I am working on this request", "1 technician is working on this request", "I and one other technician are working on this request" and so on.
  - Opened, it lists each running timer, the viewer's own first: how long it has run ("00h 05m", the time it would log now, so without non-operational hours when Request settings leave them out), whose it is and when it started.
  - **Start my timer** takes optional comments, kept with the timer. A second start of a running timer is refused ("Your timer is already running."), two at once included.
  - **Add my worklog** opens the Worklogs tab's Log time form, filled from the timer: its hours, minutes and comments.
  - **Stop my timer** asks first, then stops the timer without logging its time ("Timer stopped without logging time" in the history).
  - Only people who may edit the request start or stop a timer. It is a new panel property, shown by default, so the default panel now uses 19 of the 20 properties allowed; layouts saved before keep their own choice.
  - The Worklogs tab's Start timer and Start my timer take the same lock on the request, so one person never has two timers running on it.
- **Logging time while one's timer runs** on the request stops that timer, as the reference's "Adding worklog will stop the worklog timer": the timer's entry becomes the logged one, from the timer's start. The form says so. Time logged on a task leaves the timer running. The Worklogs tab's Stop timer button still logs the time at once.
- **Request list columns,** off by default:
  - **Tasks:** the share of the request's tasks completed, a bar and "done / total". A task at 100% that is not completed does not count, as in the reference.
  - **Worklog timer:** a timer icon with how many are working on the request, named for the viewer as in the Properties.
  - Both are read only for the page's requests and only when shown (`requestListActivity`, `src/lib/requests/list-cells-data.ts`). The wording and counts are in `src/lib/requests/worklog-timer.ts`.
- **Still not built:**
  - The reference's per-timer "Include non operational hours" switch: Request settings decide it for every timer.
  - Email id and Editor status: no request in the reference demo has a value in them, so what they show is not known.
- **Tests:**
  - **Unit tests:**
    - Every wording of who is working, each technician counted once.
    - The elapsed time.
    - Tasks done of all, none without tasks.
    - The panel property's place and default, and the columns off.
  - **An integration test on real requests:**
    - Two starts at once making one timer, with its comments, and the same with the Worklogs tab's start.
    - Stopping without logging, and an error when none runs.
    - Logging time turning the timer's entry into the log, while another technician's timer and a task's time leave theirs running.
    - The Tasks column counting completed tasks only.
    - The Worklog timer column worded for two viewers.
  - **A browser test:**
    - Start my timer with comments.
    - The list's Worklog timer column for the viewer.
    - Add my worklog filling Log time from the timer, which stops it.
    - Stop my timer logging nothing.

## Phase 231 — Row colours on the request list

Seen in the reference on 17 November 2026: its request list has the Row Color Settings that Phase 158 built for the maintenance lists. There the rows are coloured by Status, Priority or Category; the field is the editor's first visible choice. Its editor was opened and closed without saving.

- **The same Row colours menu and editor** as the maintenance lists (Phase 158), on the request list's toolbar beside Table settings, and on the Card view's:
  - The rows are coloured by **Status, Priority or Category**: a colour per value, a default colour for the rest, at an opacity.
  - **Applies to** offers the checkbox, the actions, ID, Subject and every column of the list, the Phase 229 and 230 columns included. None ticked colours every column, additional field columns too.
  - A request is coloured by its own status, priority or category; one without a priority or category takes the default colour.
  - The second switch is **Row colours in Card view**: the request list's cards are its Template View. A coloured card keeps its white ground under the colour.
  - The colours are each person's own, kept beside their maintenance list colours.
- **Fixed along the way:** the row colour editor opened in the top left corner, here and on the maintenance lists: Tailwind's reset had taken the browser's centring off modal dialogs. It is back for every modal dialog, which also centres the quick incident dialog (built the same way, not seen); the business view's dialog centred itself already.
- **A selected row** in a strong colour keeps the colour, so its tick box is what shows it is selected, as on the maintenance lists.
- **How it is built:**
  - The editor's contents exist only while it is open, so the list's column names it shows are not hidden in the page otherwise.
  - The request list's own columns moved to `src/lib/requests/list-column-defs.ts`, so the browser's row colours can name them.
- **Still not built:** separate colours for the light and dark display modes, as in Phase 158. The reference keeps the colours per display mode.
- **Tests:**
  - **Unit tests:**
    - The three fields, Status first, and others refused.
    - Applies to over the list's columns.
    - The path and the switch's name.
    - A request's value by each field.
    - The request colours kept beside the maintenance lists'.
  - **An integration test on real data:**
    - The desk's statuses, priorities and categories offered.
    - The editor's form checked against them.
    - Each person's colours kept and reset apart from their maintenance colours.
    - A real request coloured by its status, not in the Card view until switched on, and the default colour without a category.
  - **A browser test:**
    - Open coloured red on the Status column only.
    - Off and on again, the Card view's switch disabled while off.
    - The Card view coloured by its own switch.
    - Reset first and last.

## Phase 232 — Row colours on the problem and release lists

Seen in the reference on 17 November 2026: its problem and release lists have the same Row Color Settings. Problems are coloured by Status, Priority or Category; releases by Stage, Type, Priority, Impact, Workflow, Template or Risk. Its project list has none, and its change list showed none. The editors were opened and closed without saving.

- **The same Row colours menu and editor** (Phases 158 and 231) on the problem and release lists, in the List view and, by its own switch, the Template view:
  - **Problems** are coloured by their **Status** (the fixed set, all always offered), **Priority** or **Category**.
  - **Releases** are coloured by their **Stage** (the fixed set), **Type**, **Priority**, **Impact**, **Template** or **Risk**.
  - **Applies to** offers the checkbox, the actions, Problem ID or Release ID, Title and every column of the list.
  - In the Template view each cell stands for the columns it shows: the first for the checkbox and actions, the record for the ID and title, then status (and stage for releases), release engineer and tasks.
  - The colours are each person's own, per list, beside their other lists' colours.
- **Not built:** the reference's Workflow colouring of releases, as our releases have no workflow; separate light and dark colours, as on the other lists.
- **Tests:**
  - **Unit tests:**
    - Each list's fields, a field it does not offer refused.
    - Applies to and the paths.
    - A problem's and a release's value by each field.
  - **An integration test on real data:**
    - Problem statuses and release stages offered as fixed sets, the rest from Setup.
    - The editor's form checked against them.
    - A real problem coloured by status and a real release by stage, in the views switched on.
    - The default colour without a risk.
    - Each list's colours kept apart.
  - **A browser test:**
    - A problem coloured by status on the Status column, then in the Template view by its switch.
    - A release coloured by stage on the Title column.
    - Reset first and last.

## Phase 233 — The request list's data export as the reference has it

Seen in the reference on 17 November 2026: its request list's export opens "Data Export (CSV)". You pick All data (up to 10000 records), All data from the current view, or Selected data from the current view; the last was disabled with nothing ticked. The file is sent by email and push notification later. The dialog was opened and cancelled; nothing was exported.

- **The export icon** on the request list (and its other layouts) opens **Data export (CSV)** with the same three choices:
  - **All data (up to 10,000 records):** every request the person may see, whatever the view, search or filters.
  - **All data from the current view:** the view, filters, search and sort, as the export did before. It is the default.
  - **Selected data from the current view:** the requests ticked in the list, still within the view and the person's scope. Offered (with how many) only once some are ticked, and only in the list, which knows the ticks.
- **The file downloads at once**, as ours did; the reference sends its file by email instead. Its columns are ours as before. The reference's file was not seen, so whether it has the list's columns is not known.
- **How it is built:** `src/lib/requests/export-scope.ts` reads and writes the choice in the export's address (`scope=all|selected`, `ids=`); `src/lib/requests/export-where.ts` turns it into the requests to read for the export route.
- **Tests:**
  - **Unit tests:**
    - The three choices, the current view as before.
    - All data ignoring the view.
    - Ticked ids read once each and well formed, at most 500.
    - Each choice's address and the round trip.
  - **An integration test on real requests:**
    - The current view.
    - All data beyond the view's search.
    - Ticked requests limited to the view, others and unknown ids left out, none ticked giving none.
  - **A browser test:**
    - Two requests.
    - Selected data disabled until one is ticked, then offered with its count.
    - The current view's file with both, the selected one with only the ticked request, and all data with more.

## Phase 234 — The request list's search row for its newer columns

Seen in the reference on 17 November 2026: with its Phase 229 columns shown, its search row has a text box under these columns: Created By, Department, Mode, Request Type, SLA, Template, Impact, Item, Last Updated By, Level, Maintenance, Service Category, Sub Category and Urgency. The dates, Tasks, Approval Status, Linked Requests and Worklog Timer have none. Columns were ticked there to see this and put back after.

- **New boxes** in the request list's search row (Phase 80), under the same columns: Created by, Department, Request type, Mode, Level, Impact, Urgency, Sub category, Item, Service category, Template, SLA and Editor. Each matches the record's name, ignoring case. Service category is the request template's.
- **Last updated by and Maintenance** are looked up first, as their sorts are (Phase 228):
  - **Last updated by:** the requests whose last person in the history has a name containing the text.
  - **Maintenance:** those raised by a schedule whose name contains it.
  - Each looks through the newest 5,000 matches at most, as the sorts do (`columnSearchIds`, `src/lib/requests/sort-ids.ts`).
- The boxes stay in the address and saved views, and the export takes them, as the others do.
- **Not seen in the reference** (they could not be ticked there): Editor has a box here, a person's name like Created by; Project ID and Total cost have none.
- **Tests:**
  - **Unit tests:**
    - The columns with boxes and those without.
    - The name and service category conditions.
    - The looked-up ones matching their ids, or none.
    - The boxes kept in the address.
  - **An integration test on real requests:**
    - Department, level, editor and service category.
    - Last updated by (the last person only).
    - Maintenance, alone and with another box.
  - **A browser test:**
    - Boxes under Created by and Last updated by, none under Response due date.
    - Each filtering the list.

## Phase 235 — The Worklog timer column and sort on a project's Tasks tab

Phase 182 left out the reference's WorkLog Timer column and sort on a project's Tasks tab. A project task's timer is each person's own (the task page's Start timer). On 17 November 2026 the reference's project, problem and release pages did not open (its request pages did), so the look follows the request list's Worklog timer column (Phase 230).

- **Worklog timer column** in the Tasks tab's List view, off by default: a timer icon with how many are timing the task, its name worded for the viewer ("I am working on this task", "2 technicians are working on this task"); a dash when nobody is.
- **Worklog timer sort** in Table settings: by how many are timing the task, either way, the tasks nobody times last.
- The timers are read only when the column or the sort needs them (`projectTaskTimers`, `src/lib/projects/task-timers.ts`). The wording is shared with the request's (`workingText`, now with a noun).
- **Still not built:** the reference's task ID column (tasks here have no number) and its Maintenance column (what it shows on project tasks was not seen).
- **Tests:**
  - **Unit tests:**
    - The sort offered and read from the address.
    - Most or fewest first, a person counted once, none and empty last.
    - The task wording.
  - **An integration test on real tasks:**
    - Three tasks, timers started through the task page's own code.
    - Who times each.
    - The wording for two viewers.
    - The sort both ways, and after a timer stops.
  - **A browser test:**
    - Two quick-added tasks, one timed from its page.
    - The column ticked in the Columns menu, showing "I am working on this task" for the timed one only.
    - The sort putting it first.

## Phase 236 — Requester details on a request's page

Seen in the reference on 17 November 2026: a request's page ends its side panel with Requester Details. It shows the requester's name and email, then:
- **View Full Details:** expands in place to Employee ID, Phone, Mobile, Job Title, Site, Department and Reporting Manager, and reads "Hide Full details" while open.
- **Previous Requests:** opens "View Requests by <requester>", a dialog with the views All, Pending, On Hold, Completed, Open and Closed Requests, paging, and the columns ID, Subject, Requester Name, Technician, Due by date, Status and Created Date. The current request is included.
- **Assets Owned:** was seen earlier for a requester with assets.
- **Remote Connection.**

The dialog was opened and closed; nothing was changed.

- **The side panel's previous-requests card is now Requester details,** with the same parts:
  - **View full details / Hide full details:** the seven fields, a dash when empty.
  - **Assets owned (N):** the requester's assets the viewer may see, up to twenty, each linking to its page. Shown only when there are some.
  - **Previous requests:** opens the dialog.
  - **The latest few,** listed under it as before ("Previous requests from …").
  - The request layout's block is now called Requester details.
- **The dialog** "View requests by <requester>":
  - **Views:** All requests, Pending (not completed), On hold (a status that stops the clock), Completed, Open (the Open status itself) and Closed (the Closed status).
  - **Rows:** ten to a page, newest first, with the reference's columns. The current request is highlighted.
  - **Scope:** only requests the viewer may see; never the trash or the archive.
  - **How it reads them:** from `/requests/<number>/requester-requests` when opened (`src/lib/requests/requester-requests.ts` and `-data.ts`). Its contents exist only while open.
- **Not built:** Remote Connection (no remote control here).
- **Tests:**
  - **Unit tests:**
    - The six views and their filters.
    - Paging bounds and the range.
    - The layout block's name.
  - **An integration test on real requests:**
    - Twelve of a requester's, one trashed and one of someone else's.
    - All views, newest first, ten to a page.
    - Closed, completed, on hold, pending and open, each with only its own.
    - The row's fields.
  - **A browser test:**
    - The card and the full details on demand.
    - The dialog with the newest request first, the six views, Closed without and Open with the new request.
    - A row opening its request.

## Phase 237 — Stop timer and Start timer in a request's Actions menu

Seen in the reference on 17 November 2026: a request's Actions menu starts with Stop Timer while the request's clock runs:
- **Stop Timer** opens a dialog with Comments and Schedule status change (To, On). Saving puts the request On Hold and shows "Timer stopped".
- **Start Timer** takes its place while the request is On Hold. It has no dialog: it puts the request back to Open and shows "Timer started".
- **The menu's other entries:** Add Note, Add Task, Add Task from Template, Add Reminder, Add Worklog, Share, Follow, Manage Followers, Merge Request, Duplicate Request, Delete, Submit for Approval and Make an announcement.

- **Which one the menu offers** (`src/lib/requests/request-timer.ts`), to people who may edit the request:
  - **Stop timer** while the request's status lets the clock run.
  - **Start timer** while its status stops the clock (On Hold, or any status set to stop the timer).
  - **Neither** once the request is completed (resolved, closed or canceled).
- **Stop timer** holds Comments (up to 500 characters) and the same Schedule status change fields as the status dialog. Saving:
  - Moves the request to On Hold. The comments become the status change's reason in the history.
  - Pauses the SLA, as any status that stops the clock does.
  - Schedules the later status change, if one was chosen; it is checked before anything changes.
  - Reads "Timer stopped." (or "Timer stopped; the status change is scheduled.").
- **Start timer** moves the request back to Open, and the SLA runs again. It reads "Timer started."
- **The life cycle applies** to both, as to any status change: a move the life cycle forbids is refused with its message.
- **The confirmation stays in the menu.** Saving swaps Stop timer for Start timer (and back), so the message is kept below whichever is showing (`requests/[number]/timer-control.tsx`). The Stop timer form exists only while it is open.
- **Add task from template** opens the Tasks tab at its template form.
- **Submit for approval** opens the Approvals tab, where approvers are chosen.
  - Both are offered to people who may edit the request.
- **Different from the reference:** the confirmation is a line in the menu, not a toast; the app has no toasts.
- **Tests:**
  - **Unit tests:** which action each kind of status offers, and the target statuses.
  - **An integration test on real statuses and a request:**
    - Open offers Stop, On Hold offers Start, Closed offers neither.
    - Stopping pauses the SLA and keeps the comments in the history; starting resumes it.
  - **A browser test:**
    - The menu's links to the template form and the Approvals tab.
    - Stop timer with comments: the confirmation, Start timer in its place, On Hold after a reload, the comments in the history.
    - Start timer: the confirmation, Stop timer back, Open after a reload.

## Phase 238 — The request list's Time Filter

Seen in the reference on 17 November 2026: the request list's toolbar has a Time Filter.
- **Choices:** Last 30 days, Last 24 hours, This week, Last week, Last 90 days, This month, This quarter, This year, Last quarter, Last year and All.
- **What it filters:** each request's last updated time. The list's own call asks for `last_updated_time` in the chosen period.
- **Kept for the person:** the choice is saved to their personalisation. It survives a reload and holds on every view: set to All on All Requests, Open Requests showed All too.
- **The button** shows the chosen period's name, and only its icon on All.

The filter was set to Last 30 days and back to All, as found.

This is Phase 77's "Updated during", whose choices the reference has since changed and which here lived only in the address.
- **The menu** (`src/lib/requests/time-filter.ts`) offers the reference's eleven choices, in its order, under a "Time filter" heading. The custom range of days stays below them.
- **The choice is kept** on the person's user record (`listTimeFilter`, migration 141), for every view of the list, until they change it:
  - Choosing one saves it and reopens the list on the same view, filters and columns.
  - Neither the address nor the links on the page carry the choice. So paging, views, saved views and export addresses keep only what the address itself says.
- **A range in the address wins for that page:** an older link, a saved view that holds one, or the custom range. The person's choice is left as it was.
- **Phase 77's other choices** (Today, Yesterday, Last 7 days, Last month) are no longer in the menu. They are still read from older links and saved views, and show their names on the button.
- **The periods:**
  - Last N days run from the start of the day N - 1 days ago to the end of today, as Phase 77's did.
  - Last 24 hours is to the minute.
  - Weeks start on the desk's first weekday (Setup).
  - Months, quarters and years are whole ones, in the desk's time zone.
- **The trash** has no Time Filter (as before) and is never filtered by the choice.
- **The export:**
  - All data from the current view, and the selected requests, follow the Time Filter.
  - All data takes every request, whatever the view.
- **The button** shows the chosen period's name, and only its icon on All. Its accessible name is always "Time filter: <choice>".
- **Different from the reference:**
  - Ours starts at All, so nobody's list changes until they choose (as display density did in Phase 214). The reference starts at Last 30 days.
  - The custom range is ours, and is not kept.
- **Tests:**
  - **Unit tests:**
    - The choices in the reference's order.
    - Every period against a fixed Wednesday, with weeks from Monday and from Sunday; the older choices and the custom range.
    - Keys (own ones only, and which may be saved).
    - The stored choice: All until chosen, unknown values ignored.
    - The address winning, and the trash.
  - **An integration test on real requests** (last activity an hour, 45 days and 200 days ago):
    - The new choices narrowing the list.
    - The choice stored and cleared on the user record.
    - The choice applied unless the address names a range.
    - The current view's export following it, and all data not.
    - The trash unfiltered.
  - **A browser test:**
    - All at first (the icon alone) and the eleven choices in order.
    - A choice kept with no range in the address, after a reload and on another view.
    - A range in the address winning for that page only.
    - A period that hides a new request on every view.
    - The trash showing it with no Time Filter.
    - Phase 77's test now opens an older "today" link.

## Phase 239 — Auto notifications in a request's conversation

Seen in the reference on 17 November 2026: a request's Conversations filter reads "Filter : Emails, Auto Notifications, Notes". Emails and Notes are ticked at first; Auto Notifications is not. The demo has sent no notifications on any request (its API lists none), so what the box adds was not seen; it is read from its name and from the problems' System notifications (Phase 197).

- **The filter gains Auto notifications,** between Emails and Notes, unticked at first:
  - Ticking it adds `show=auto` to the address, beside the `hide=` that Emails and Notes use. An open composer stays open.
- **What it adds:** the mails the request's notification rules sent (Setup > Notification templates), among the messages by date. They sit on the desk's side, under a bell.
  - Each shows its rule's name ("Request received", "Request assigned", an SLA escalation…), when it was sent and to whom (never the blind copies), then its subject and text.
  - One notification goes out as one mail per date format and time zone among its readers. The mails of one rule sent in the same second read as one entry, with every reader named.
- **Which mails they are** (`src/lib/requests/auto-notifications.ts`): every mail a rule sent about the request, through `notifyRequest` or `notifyEvent`. That includes received, assigned, updates, escalations, approvals, notes and mentions, surveys, follower notices and task reminders.
  - **Left out:** the Technician reply rule's mail, which is the reply itself and shows under Emails.
  - **Also left out:** mail sent by hand (Forward, Email the technician), which no rule sent.
- **Each mail now keeps the rule that sent it** (`EmailMessage.notificationEvent`, migration 142). Mails queued before this phase have none and do not show.
- **A survey's link is never shown:** it answers the survey as the requester, so any survey link in the text reads "(the requester's own survey link, not shown)".
- **Not built:** remembering the box between visits (the address keeps it, as it keeps Emails and Notes).
- **Tests:**
  - **Unit tests:**
    - Which rules' mails count, and the rules' names.
    - One entry per notification, oldest first, readers merged and copies named.
    - The same rule at different times kept apart.
    - The survey link hidden.
  - **An integration test on a real request:**
    - The rule recorded on Request received and on the reply's mail, and none on a mail sent by hand.
    - The list holding Request received to the requester, without the reply's mail or the hand-sent one.
    - A survey mail's link hidden.
  - **A browser test:**
    - The three boxes, Auto notifications unticked.
    - Ticking it shows Request received to the requester; unticking hides it.
    - An open note composer stays open when it is ticked.

## Phase 240 — A request conversation's order

Seen in the reference on 17 November 2026, on the demo's request #36 with a note added for the purpose (and deleted after):
- **The toggle:** an icon beside the conversation filter switches between newest first and oldest first. Its title names the order it switches to ("Ascending Order", "Descending").
- **Newest first:** the note came first under a "Today" heading and the description last.
- **Oldest first:** the description came first.
- **Remembered:** the choice held after a reload, kept on the server (nothing in the browser's storage). The demo's user was on newest first, and was put back to it.
- **Collapsing:** the message at the top was shown in full and the others only by their header.

- **The conversation gains the toggle,** after its filter. It is named "Show newest first" or "Show oldest first", for the order it switches to.
- **The choice is kept on the person's user record** (`conversationOrder`, migration 143), for every request, until they change it. It is saved by a server action, so the address (filters, an open composer) stays as it was.
- **Newest first:**
  - The latest message comes first, and the description, which opens every conversation, comes last under its pill.
  - Auto notifications (Phase 239) take their places by date either way.
  - Messages of the same moment keep their order (`src/lib/requests/conversation-order.ts`).
- **Different from the reference:** ours starts at oldest first, as the conversation always read here, so nobody's conversations change until they choose. The demo's user was on newest first.
- **Not built:** day headings ("Today") and folding messages, both added in Phase 241.
- **Tests:**
  - **Unit tests:** reading a stored order, the toggle, and the order of messages either way (ties kept, the input untouched).
  - **An integration test:**
    - Oldest first until chosen.
    - Newest first kept for that person only.
    - Oldest first stored as nothing.
    - Anything unknown read as oldest first.
  - **A browser test:**
    - A request with a note: description then note at first.
    - Show newest first: note then description, after a reload too, and the toggle the same on another request.
    - Back to oldest first.

## Phase 241 — Day pills and folding in a request's conversation

Seen in the reference on 18 November 2026, on the demo's request #36 with a note added for the purpose (and deleted after; the demo's user was left on newest first, as found):
- **Day pills:** the note sat under a "Today" pill, in either order. The description kept its own "Description" pill and had no day pill.
- **Folding:** only the top message was open: the note newest first, the description oldest first. The others showed their header alone. Clicking a header opened or shut its message.
- **Not seen:** the pill for yesterday or an earlier day, and a later message on the description's own day. Today's note was the only message in the whole demo.

- **Messages are grouped by day** (`src/lib/requests/conversation-days.ts`). The replies, notes and Auto notifications (Phase 239) of one day sit under a pill:
  - "Today", "Yesterday", then the date in the reader's date format (My account, else Instance settings), without the time: "16 Nov 2026" on the standard one.
  - Days are the reader's: their own time zone (My account), else the desk's.
  - Each day's list is named by its pill.
  - In either order (Phase 240) the days follow the messages: newest first, today comes first and the description last.
  - The description keeps its "Description" pill, as in the reference, even when a message shares its day.
- **Each message's header folds it,** the description's too. Clicking the header shuts the message, leaving the header alone; clicking again opens it.
  - The links under a message (Reply to this message, Add a note) fold with it and never sit in the header.
  - A message is folded only on the page in front of the reader; a reload opens it again.
- **Different from the reference:**
  - Every message starts open; the reference opens only the top one. So nobody's conversation hides text it used to show.
  - "Yesterday" and the date for earlier days are ours, as the reference's were not seen.
- **Not changed:** the portal's conversation, which has no day pills and no folding (the reference's portal was not looked at).
- **Tests:**
  - **Unit tests:**
    - A day without its time in every date format.
    - A message's day in the reader's zone (a note at 00:15 in India is the day before in UTC).
    - Today, Yesterday and earlier dates, in a chosen format too.
    - A 23-hour day (summer time) counted as one.
    - Runs of one day each, in either order.
  - **An integration test** on a request with three notes stored around midnight in India, read back as the tab reads them:
    - The moments kept as written.
    - The days for a reader in India and one in New York, from the zone on each user record.
    - Newest first keeping today on top.
  - **A browser test** on a request raised four days ago, with notes three days ago, yesterday (moved back by a test-only task in `e2e/db-tasks.ts`) and now:
    - Oldest first: the date, Yesterday and Today, each list holding its note and Today not holding the description.
    - Every message open at first.
    - A note's header folding it (its text and links hidden, the header and other notes still shown) and opening it again.
    - The description folding the same way.
    - Newest first: Today, Yesterday, then the date, and the description last.

## Phase 242 — The request list's view menu in the reference's sections

Seen in the reference on 18 November 2026, on the request list's view menu:
- **The order:** the Search Views box, then Favorites, My Groups (a view per group and All My Groups), Public Views and Shared Request (Pending Requests Shared with me, Requests Shared with Me).
- **Trashed Requests and Archived Requests** sit at the foot, each with an icon, after a divider.
- **Public Views are listed by name,** from All My Requests to Unassigned Requests.
- **A search** ("shared") left only Shared Request with its two views. Favorites, My Groups and Public Views went, and the foot's two links stayed.

Ours had one "Views" list, in an order of our own, with Trash and Archived requests in it and My groups below it.
- **The menu now has the reference's sections,** in its order (`ViewSelector`'s `sections` and `foot`, `src/lib/requests/view-menu.ts`):
  - Favourites, then My groups, Public views and Shared requests.
  - Each section is a list named by its heading.
  - My groups shows only for people in a group, as before (Phase 221).
- **Public views are by name,** as in the reference. Shared requests holds Pending requests shared with me and Shared with me.
- **Trash and Archived requests sit at the foot,** after My views, Save this view and Request type, each with its icon. They have no star there; an existing favourite of either stays in Favourites.
- **A search** (Phase 219) hides a section, Favourites and My views included, when none of its views match. The foot's two links stay.
- **Different from the reference:**
  - The heading reads "Shared requests".
  - Our view names stay as they were (Phase 221), and the order follows them. Our views the reference has no match for (Awaiting update, Cancel flag raised, Waiting for the editor) sort in by name too.
- **Not changed:** the other lists' view menus, which keep their one list.
- **Tests:**
  - **Unit tests:** the public views by name, the shared views apart, the foot's order, My groups left out, and no view lost.
  - **An integration test** on real requests:
    - Every view the sections and the foot offer opens for a technician.
    - The Shared requests views hold what was shared (open only in Pending).
    - Trash and Archived requests hold the trashed and archived requests, which All requests leaves out.
  - **A browser test:**
    - The sections in order, the public views by name, and the two shared views apart.
    - The foot's two links last, without stars.
    - A search ("shared") leaving only Shared requests and the foot, and clearing it bringing the sections back.
    - The foot's links opening Trash and Archived requests.
    - No My groups for a person in no group.

## Phase 243 — A request's History as the reference shows it

Seen in the reference on 18 November 2026, on the demo's request #36:
- **By day:** a block for each day ("2026 / NOV 18"), newest first, under the column heads Date Time, Operation and Description.
- **Each entry:** its time ("08:54 AM"), the operation ("Note Deleted", "Timer Stopped", "Updated"), what changed ("Status updated from On Hold to Open", "Reason : …"), and "Performed by srikanth".
- **A filter** (a multi-select) offers three groups:
  - Operation: 25 kinds, from Announcements to Worklog Timer.
  - Fields: the request's own, from Category to Urgency.
  - Additional Fields: the desk's own fields.
  - Choosing Notes left only the notes' entries. The choice did not survive a reload.
- **A period:** All, Today, Last 7 days, Last 30 days, This month, Last month and Custom range.
- **Paging:** the list loads ten at a time (its `_history` call).

The filter was cleared after the look, as found.

Ours was one list, newest first, each entry headed by who did it, what and when.
- **By day, newest first** (`src/lib/requests/history-view.ts`):
  - Each day under a pill with its date, in the reader's format and time zone (the date part of Phase 241's formats).
  - Each entry shows its time (the time part of the format, `formatTime`), what was done, its details as before, and "Performed by …".
  - Each day's list is named by its pill.
- **Operations and fields:** a menu offering what this request's history holds, each group by name:
  - Operation: the actions recorded, by our names ("Note added", "Updated", "Checklist item done"…).
  - Fields: the request's own fields that changed.
  - Additional fields: the desk's own fields (`cf.` keys) that changed.
  - Ticking some and choosing Apply keeps the entries of a chosen operation, or changing a chosen field (either one).
  - Each choice shows as a chip that takes it off. Clear filters takes everything off.
  - The menu's choices exist only while it is open, so a closed menu adds nothing to the page.
- **The period:** the reference's seven choices. They apply at once; Custom range asks for its From and To days first, then Apply period.
  - The periods are the request list's own (Phase 238): whole days in the reader's zone; Last 7 days runs from six days ago to today.
- **In the address:** `hop` and `hfield` for operations and fields, `hrange`, and `hfrom` / `hto` for a custom range. A link keeps the filter and a reload keeps it too; the reference's did not survive a reload.
- **Different from the reference:**
  - Its filter lists every operation and field; ours lists the ones this history holds, so no choice comes back empty.
  - Our operation names stay our own.
  - The page shows up to 1000 entries at once, where the reference loads ten at a time.
- **Not changed:** the History tabs of problems, changes, releases, projects and the other records, and the portal's.
- **Tests:**
  - **Unit tests:**
    - A time without its day in every format.
    - The periods in the reference's order, and reading the address (unknown values dropped; days only with a custom range).
    - Only well-formed stored changes read.
    - The choices by name, additional fields apart.
    - Filtering by operation, field, either, and each period against a fixed day.
    - Days newest first, named by their dates.
  - **An integration test** on a real request raised 45 days ago, renamed and given a note today:
    - The choices holding the three operations and Subject.
    - Subject keeping only the edit, and Note added only the note.
    - Today and Last 30 days leaving out the request's creation, which All keeps.
    - Today first and the creation's day last.
  - **A browser test** on a request raised 45 days ago (moved back by a test-only task in `e2e/db-tasks.ts`), with a note and a new subject today:
    - Two days, today's holding the note and the subject's change, the other the request's creation.
    - "Performed by".
    - The menu's choices absent until it opens.
    - Note added alone, and its chip taking it off.
    - Subject alone.
    - Last 30 days keeping Subject, and Clear filters.
    - Today leaving out the creation.
    - A custom range around the creation keeping only it.

## Phase 244 — A request's Time elapsed analysis

Seen in the reference on 18 November 2026, on the demo's request #36 (raised Monday 16 November at 11:20, looked at Wednesday 18 November about 10:43), in its "Time Elapsed Analysis" tab:
- **Totals:**
  - Life Of Request: 17Hrs 23Mins. Total Time Elapsed: 17Hrs 22Mins. OnHold Time: less than a minute.
  - Assigned Time: 17Hrs 22Mins in Groups, "-" by Technicians.
  - SLA - N/A, with Response Time and Resolution Time "-".
- **Three breakdowns:**
  - Status: Open 17Hrs 22Mins, On Hold less than a minute.
  - Group: Maintenance 17Hrs 22Mins.
  - Technician: Unassigned 17Hrs 22Mins.
- **Working time, not the clock:** about 47 hours had passed. 17 hours 23 minutes is exactly Monday 11:20 to 18:00, Tuesday 09:00 to 18:00 and Wednesday 09:00 to 10:43, so the reference counts working hours.

Ours had Phase 17's "Time in status": clock time by status alone.
- **The tab is renamed "Time elapsed analysis".** Its key stays `status-time`, so saved layouts keep it.
- **Totals** (`src/lib/requests/time-elapsed.ts`, `time-elapsed-data.ts`):
  - Life of request: from when it was raised to now, or to its completion (closed, else resolved) once it is completed.
  - Total time elapsed: the life less the time on hold.
  - On hold time: the stays in a status that stops the clock (Setup > Statuses).
  - Assigned time in groups and by technicians: the stays with a group, and with a technician.
  - Response time: to the first response. Resolution time: to resolution. Each is shown with the request's SLA, or N/A.
- **By status, by group and by technician:** each value's time, share and stays, the current one marked "(now)".
  - "No group" and "Unassigned" count as values.
  - The stays come from the history's recorded changes (`statusId`, `groupId`, `technicianId`). Every status, group and technician change goes through the request service, which records them.
- **Working time:** all of it is counted in the working hours of the request's site (Setup > Operational hours and holidays), as the SLA clock counts. A site working around the clock counts every hour.
- **Shown as hours and minutes** ("17h 22m"), never days. Under a minute reads "Less than a minute"; no such time reads "—".
- **Our readings:**
  - Group and technician time, and the breakdowns by group and technician, leave out the time on hold. The reference's 17Hrs 22Mins in Groups is its life less its time on hold, though one minute is within rounding.
  - Response and resolution time leave out the time on hold, as the SLA clock does. The reference's were "-" and could not be checked.
- **Different from before:** Phase 17's tab counted clock time and kept counting after a request closed. Everyone's figures now read in working hours and stop at completion.
- **Not built:** the reference's round charts beside each breakdown (ours keep the bars).
- **Tests:**
  - **Unit tests** on a fixed Monday-to-Friday, 09:00-18:00 calendar in India:
    - The reference's own example coming out at 17 hours 23 minutes, a weekend and a day off.
    - Reading a field's changes.
    - Stays, unassigned counting.
    - Each value's time and stays.
    - The totals (the reference's figures again), response and resolution with the hold left out.
    - A measure without the hold.
    - Where the life ends.
    - The hours-and-minutes wording.
  - **An integration test** on a real request given a group and a technician, put on hold and back to work through the request service:
    - Its status, group and technician stays rebuilt from the history, the unassigned ones included.
    - The totals' shape.
    - A closed request's life not growing a month later.
    - Minutes depend on the time of day, so they are left to the unit tests.
  - **A browser test:**
    - The totals' labels.
    - Open and Unassigned marked "(now)".
    - After Pick up, E2E Admin "(now)" with Unassigned still listed.
    - Phase 17's test opens the tab by its new name.

## Phase 245 — Adding a worklog as the reference does

Seen in the reference on 18 November 2026, on the demo's request #36. The form was opened and cancelled; nothing was saved, as its API confirmed.
- **The Worklog tab** opens with a totals table:
  - Columns Worklog, Time Spent and Charges($).
  - Rows Technicians, Others and TOTAL.
- **Add Worklog** asks for:
  - Owner (the person by default) and Worklog Type.
  - Include non operational hours, and Executed Time (a start and an end).
  - Time Taken To Resolve (hrs, mins).
  - Currency and Exchange Rate.
  - Technician's Cost per Hour, Tech Charges, Other Charges and Total Charges.
  - Description, and "Consider this Worklog addition as first response".
- **Its note:** Tech Charges = Time Taken To Resolve x Technician's Cost per Hour, and Total Charge = Tech Charges + Other Charges.

Ours had Hours, Minutes, Type, Description and Other charges, logged as the person, and a line of totals.
- **The totals table:** Technicians (time logged, labour charges), Others (other charges) and Total.
- **Log time** (`src/lib/requests/worklog-entry.ts`, `addWorklog`):
  - **Owner:** any active technician, the person first. Time logged for someone else names them in History ("on behalf of").
  - **Worklog type**, renamed from Type.
  - **Start and End** (the executed time), and Include non operational hours.
  - **Hours and Minutes** (the time taken), now blank at first unless the person's timer is running (Phase 230).
    - Left blank with a start and an end, the time taken is worked out from them: in the working hours of the request's site, or every minute with non-operational hours included.
    - With a start alone, the time taken runs from it; with an end alone, it runs up to it; with neither, it ends now.
  - **Cost per hour:** the owner's own (Setup > Technicians), changing with the owner, and editable for the entry.
  - **Other charges.**
  - **Tech charges and Total charges:** worked out as they are typed ("worked out on saving" while the time taken is blank).
  - **Description**, and Consider this worklog addition as first response. That sets the request's first response, as a reply would, when none was made yet.
- **Refused:**
  - An end not after the start.
  - Work ending in the future.
  - A span with no working time and no time typed.
  - No time at all.
  - More than a week.
  - An owner who is not an active technician.
- **The person's running timer** is the entry's only when they log their own time (Phase 230). Logging for someone else leaves it running.
- **Different from the reference:**
  - No Currency and Exchange Rate: the desk keeps one currency (Setup > Operations).
  - Our labels are "Cost per hour" and "Hours" / "Minutes".
- **Not changed:** the time logged from a task, on problems and on projects.
- **Tests:**
  - **Unit tests:** reading the time taken; working it out from the start and end, in working hours and with non-operational hours; from a start alone, an end alone, or now; what is refused; the charges; the totals.
  - **An integration test:**
    - Time logged for a colleague over an executed time, at their rate, and named in History.
    - A rate given for the entry.
    - The first response set once.
    - A requester or an inactive technician refused as owner.
    - The person's running timer left alone for someone else's time, and stopped by their own.
  - **A browser test:**
    - The charges following what is typed.
    - An end before the start refused.
    - Ninety minutes for E2E Tech at 100 an hour plus 50 logged.
    - The totals' rows.
    - "On behalf of E2E Tech" in History.
  - Phases 228 and 229's tests now find Hours exactly, as "Include non operational hours" holds the word too.

## Phase 246 — Global variables

Seen in the reference on 18 November 2026, under Setup > Developer Space > Global Variables (the demo has none):
- **The list:** groups with their Group Name and Description, with New Group and Delete.
- **Add Group:** a Name, a Description and its Variables (a Name and a Value each), with "Maximum limit on variable count: 10".
- **Where they are used:** the page does not say. It sits in Developer Space beside Custom Menu, and the reference's scripting (custom functions) is out of scope here (SPEC: Out of scope).

The form was opened and cancelled; nothing was saved. On the same visit:
- Its Approval Settings turned out to be our approval settings already: the status while waiting, approved and rejected, notifying the other approvers, and approving automatically.
- Its Privacy Settings is switched off in the demo behind an "Enable privacy settings" button. It was left alone, as switching it on may start anonymising data. Its PII/ePHI Log follows it.

- **Setup > Automation > Global variables** (`/admin/global-variables`):
  - Groups by name, each listing its variables' placeholders. Edit opens the group's form; Delete asks first.
  - New group asks for a Name and Description, and up to ten Variables (Name and Value).
  - Names start with a letter, then letters, digits or underscores, so they read as placeholders.
  - Group names are unique across the desk, and variable names within their group, whatever their case.
  - Every variable needs a value.
  - Admins see the values as typed.
- **Where ours are used:** webhook actions, in their URL, parameters and headers, as `{{global.<group>.<name>}}` (`src/lib/automation/global-variables.ts`, `-data.ts`). A key is kept in one place, not copied into each webhook.
  - **Missing or unreadable:** a webhook naming a variable that does not exist, or one that cannot be read (the settings key changed), is refused, logged with the reason. It is never sent with an empty key.
  - The webhook's Headers say so.
- **Kept sealed:** the values are sealed in the database whenever `SETTINGS_SECRET_KEY` is set, as webhook header values are. The page says which.
  - The audit log records groups and variable names, never values.
  - A webhook's call log keeps header values sealed, but its URL and parameters as sent, so the page advises keys in headers.
- **Different from the reference:** ours serve webhooks, as there are no scripts here, and they sit under Automation beside Custom menu.
- **Not built:** Privacy Settings and the PII/ePHI Log (left switched off in the demo).
- **Tests:**
  - **Unit tests:**
    - The form's rows read, blank ones dropped.
    - Names that read as placeholders.
    - Uniqueness whatever the case.
    - A value for each name, one variable at least and ten at most.
    - Placeholders written and found.
    - Values opened for a webhook, unreadable ones named.
  - **An integration test** with a settings key:
    - Values stored sealed and opened for webhooks.
    - A queued webhook filled from them, its header's key sealed in the call log.
    - A missing variable refused.
    - A variable sealed with another key refused.
  - **A browser test:**
    - A bad group name and a repeated variable refused.
    - A group saved with its placeholders listed, and its value shown again to the admin.
    - A webhook naming a missing variable refused on its test call; one naming a real variable going out.
    - The group deleted.

## Phase 247 — Total time elapsed under each status, group and technician

Seen in the reference on 18 November 2026, under Reports > All Reports. Its "Request Timespent Reports" offer:
- Time Elapsed by Changes in Status, Group and Technician.
- Total Time Elapsed under each Status, Group and Technician.
- Time elapsed under On-Hold Status, with the Group and the Technician assigned under On-Hold Status.
- Total Running, Idle and On-Hold Hours.
- Time Elapsed When Groups, and when Technicians, Assigned and not Assigned.
- Detailed On-hold Time Periods.

"Total Time Elapsed under each Status" opened. It lists, under each Request Id, its Subject, Status Name, Total Time Elapsed (hh:mm:ss) and No. of Times. On request #36, On Hold read 00:00:29 once, and Open "-" twice (it is still open). The other reports did not open in the demo.

Our report library had the reference's Request Metrics, but nothing worked out from each request's history.
- **The library gains "Request time spent",** with three reports (`/reports/time-elapsed?by=status|group|technician`, `src/lib/reports/time-elapsed-report.ts`):
  - Total time elapsed under each status.
  - Total time elapsed under each group.
  - Total time elapsed under each technician.
- **Each lists the requests raised in a period, newest first:**
  - Each request's values, with the total time and the number of times.
  - The current one is marked "(now)".
  - The request links to its own Time elapsed analysis.
- **Above them, the totals for each value:** time, share, stays, and how many requests had it.
- **The periods:** Last 30 days (the default), Last 90 days, This month, Last month, This quarter, This year and All, by the date raised, in the reader's days.
- **The same reading as Phase 244:**
  - Working hours of each request's site.
  - The life ends at completion.
  - Group and technician time leaves out time on hold.
  - "No group" and "Unassigned" count as values.
- **Who sees it:** people who may see reports and requests, counting only the requests they may see. Archived requests are left out (the reference keeps them in reports of their own).
- **At most 500 requests,** the newest raised in the period, are worked out at once; the page says so when more were raised. The data is read in bulk: the requests, their history and one calendar per site.
- **Different from the reference:**
  - Its current stay read "-"; ours counts it until now, as the request's own tab does.
  - Times read as hours and minutes.
- **Not built:**
  - The changes one by one (Time Elapsed by Changes in …) (built in Phase 271).
  - Running, idle and on-hold hours.
  - Assigned against not assigned.
  - The on-hold breakdowns, and Detailed On-hold Time Periods (both built in Phase 265).
  - Export, scheduling and saving these three as custom reports (the report builder works on stored fields).
- **Tests:**
  - **Unit tests:** many requests' times added up, counting the requests at each value.
  - **An integration test** on real requests (one given a technician and put on hold, one left unassigned, one raised 60 days ago):
    - Each request's statuses rebuilt, the current one marked.
    - Unassigned time counted and the technician's totals.
    - The period, and the 500 cap.
  - **A browser test:**
    - From the library: a picked-up request's two technician rows (E2E Admin now, and Unassigned), and the totals.
    - Switched to status: its Open row.
    - Its link opening the request's analysis.

## Phase 248 — The resolution's attachments, worklog and "Save and Add To Solutions"

Seen in the reference on 18 November 2026, in request #36's Resolution tab, opened and left unsaved:
- Use Resolution Template, the resolution's editor, and a Request Status choice (the request's status, saved with the resolution).
- Attachments (drag and drop files here), and an Add Worklog box.
- Save, Save and Add To Solutions, and Cancel.
- Ticking Add Worklog showed nothing more before saving (the demo was left unsaved).

Ours keeps the resolution in the Details tab: forty older specs work that form, and its Action already saves, resolves or closes.
- **The form gains Attachments** (`resolution-extras.tsx`). The files join the request's attachments (the Attachments count in Properties), and History records "Files attached with the resolution" with their names.
- **Add worklog:** ticking it shows Hours, Minutes, Worklog type and Worklog description, logged with the resolution as the person.
  - The boxes appear only once ticked, so the unticked form adds nothing hidden.
  - The time is needed, from a minute to a week, and is checked before anything is saved.
  - Time logged with the resolution that closes the request is kept, even where Request settings block time on closed requests. The block still holds for time logged afterwards.
  - The person's own running timer is the entry, as on the Worklogs tab (Phase 230).
- **Save and add to solutions:** for people who may write solutions. It saves as Apply would (the Action chosen), then opens a new solution filled from this request's resolution (the existing "Save this resolution as a solution").
- **Order:** files and the worklog's time are checked first; the resolution (and any status change) is saved; then the worklog and files are added. If those fail, the resolution stays saved and the page says what was not added.
- **Different from the reference:**
  - The form stays in the Details tab, not a Resolution tab of its own.
  - Its Request Status choice remains our Action: save only, mark resolved or close.
- **Tests:**
  - **Unit tests:** the worklog's boxes read only when ticked; its time, type and description; a missing, unreadable, empty or over-long time refused.
  - **An integration test** with time blocked on closed requests: time logged with the closing resolution kept, time logged afterwards refused.
  - **A browser test:**
    - The worklog's boxes absent until ticked.
    - Nothing saved without its time.
    - A request resolved with an hour and a file, through Save and add to solutions to a new solution holding the resolution.
    - Then the request: resolved, the hour on the Worklogs tab, the file among its attachments and in History.

## Phase 249 — The resolution's Request status

The reference's Resolution form sets the request's status with the resolution: "Request Status", showing Open on request #36 (Phase 248's look).

Ours had an Action: save only, mark resolved or close.
- **The Action becomes "Request status"** (`src/lib/requests/resolution-status.ts`). It offers the statuses the request's life cycle allows from where it is: the side panel's own choices, Phase 17.
  - The current status reads "(as now)" and saves the resolution alone.
  - Another open status moves the request with its resolution ("Resolution saved; the request is now In Progress.").
  - A completed status (Resolved, Closed, or one of the desk's own) completes it with the closure code and comments: "Request resolved.", "Request closed.", or "Request set to …".
  - Completed statuses are offered only to people who may close requests.
  - Resolved is picked at first when it is offered, as the form always resolved by default. Otherwise the current status is.
- **The usual rules hold:** the life cycle's moves, closure rules, mandatory fields and the acknowledgement. A status no longer active is refused.
- **Different from the reference:** the form stays in the Details tab (Phase 248).
- **Tests:**
  - **Unit tests:** the allowed statuses with the current one marked; Resolved first; completed ones only for closers; a completed current status kept; no Resolved pick on a resolved request.
  - **An integration test** on a real request: its life cycle's choices, Open "(as now)", Resolved first for a closer, and no completed status for others.
  - **A browser test:**
    - Resolved picked at first.
    - Open (as now) saving the resolution alone.
    - In Progress moving the request.
    - Closed closing it with its resolution.

## Phase 250 — Request numbers, and Log time's non-operational hours

The reference's Advanced Portal Settings hold two settings ours lacked: "Request ID Starts With" (the next number, shown as 37 in the demo) and "Include non-operational hours while calculating 'Time Spent' on the newly added worklog" (ticked).

- **Request numbers** (Setup > Request settings, its own card; `src/lib/requests/request-numbering.ts` and `request-numbering-data.ts`).
  - The card shows the number the next request gets and the highest number used so far. Incidents and service requests share one sequence.
  - "Next request number" sets it, **only forward**: not below the number that comes next, and never at or below a number a request holds (trashed ones too). Numbers are never used twice. A lower number is refused with the lowest one allowed.
  - A whole number up to the column's limit (2,147,483,647).
  - The number that already comes next is accepted and leaves the sequence alone, so a request being raised at that moment keeps its number.
  - Two admins setting it at once take turns.
  - A limit: a request raised in the very instant the sequence moves further ahead can meet a number taken in between. Its save fails, and raising it again takes the next number.
  - The change is audited ("Setting.requestNumbers").
- **Log time's "Include non operational hours"** (Phase 245) starts as the request setting says. It used to start unticked.
  - The setting, ticked by default as in the reference, already counted non-operational hours in the worklog timer. Its label now names both uses.
  - **A change in behaviour:** with the setting on (the default), a worklog entered with a start and an end counts every hour between them unless the box is unticked. Before, it counted working hours unless ticked.
- **Different from the reference:** the number may not move backwards (the reference's field only asks for a number of at least 1). The reference's ID prefix was already ours (the incident and service request prefixes in the same settings).
- **Tests:**
  - **Unit tests:** the sequence's next value; the lowest number allowed; whole numbers and the limit.
  - **An integration test** on the real sequence: moved forward, a new request takes the number; behind the sequence, at a used number and non-numbers are refused, and nothing moves.
  - **A browser test:** a number set forward, a lower one refused with its reason, the next request numbered from it, and Log time's box ticked and unticked as the setting is turned on and off (put back afterwards).

## Phase 251 — Approval reminder timing

The reference's Advanced Portal Settings hold "Approval Reminder Settings": notify approvers for 3 operational days consecutively when action is not taken for more than N operational days (1–9) at H Hr : M Min (hours 0–23, minutes 0, 15, 30 or 45). Ours reminded once a day for a set number of days at a set hour, starting 20 hours after the approval was raised, weekends included.

- **Settings** (Setup > Request settings > Approvals, "Approval reminders"; `src/lib/requests/approval-reminder-time.ts`):
  - "Remind pending approvers on this many consecutive operational days (0 = never)": the number of reminders, one an operational day. 0, the default, sends none.
  - "When no action is taken for more than (operational days)": 1 to 9, default 1.
  - "Reminder hour" (0–23, default 9) and "Reminder minute" (00, 15, 30 or 45, default 00).
- **When a reminder goes:**
  - **Operational days** are whole days that are working days and not holidays (nor taken out by a special-hours date) in the calendar of the request's site, or the default calendar. On a 24x7 calendar every day counts. On one with no working day at all, every day counts too, so reminders still go.
  - The wait runs **from when the approver was asked**: when their stage became active. Later stages wait for the earlier ones, so their approvers are not reminded about time spent before they were asked. Stages active before this phase count from when the approval was raised.
  - The wait is measured in operational-day time: an approval raised on Friday afternoon has waited more than one operational day on Tuesday morning, not on Monday.
  - The time is the site's own time, so each site is reminded at its local H:M. The worker job (approvals.reminders) now runs every 15 minutes and sends in the quarter hour that starts at H:M.
  - At most one reminder a day (20 hours apart), only on operational days, until the set number is reached. Approvals waiting for the requester's answer (Need more info) are still not reminded.
  - The job reads pending approvals in pages, so a large backlog not yet due cannot hold back those that are.
- **A change in behaviour** for anyone who had switched reminders on: no reminders on weekends or holidays, and the first one now waits more than one operational day (it used to be 20 hours).
- **Data:** ApprovalStage.activatedAt (when the stage became active), set when an approval starts and when a later stage is reached. One migration.
- **Different from the reference:** the reference always sends 3 reminders when switched on; ours sets how many (0 = off, as the reference's unticked box).
- **Tests:**
  - **Unit tests:** a wait across a weekend and a holiday, a special-hours day taken out, two days' wait, 24x7 and no-working-day calendars, the quarter-hour slot at its edges, the site's time zone, once a day, the count cap and switched off.
  - **An integration test** on the real job: a second stage reached just now is not reminded though raised long ago; not outside the quarter hour; once that day; not on a day off; the next operational day the last reminder, then no more; nothing when switched off; the settings' defaults and allowed values. Phases 34 and 60's reminder tests now pick an operational day at the set time, so they pass on any day and hour.
  - **A browser test:** the reminder days, wait, hour and minute saved and shown again (put back afterwards), with the reference's choices offered.

## Phase 252 — Privacy settings: personal information and anonymizing people

The reference's Privacy Settings (Users & Permissions) let fields be marked as holding personally identifiable information (PII), and a person who leaves and asks to be forgotten be anonymized: their name replaced by other text, the PII fields chosen erased, the rest of their requests kept for audits. The demo keeps the page behind an Enable button, so it was read from the reference's public help.

- **Marking PII** ("Holds personally identifiable information (PII)"):
  - on additional request fields;
  - on additional user fields (only user fields among the other modules' fields);
  - on service template questions ("Holds PII" beside Required).
- **Setup > Users & permissions > Privacy settings** (`/admin/privacy`; `src/lib/privacy/`):
  - "Show the option to anonymize a person's data", off by default.
  - "Erase these PII fields when a person is anonymized": every field and question marked as PII, ticked one by one (none by default). A field no longer marked as PII is no longer erased either.
- **Anonymize this person** (Technicians / Requesters > the person; shown when the setting is on, not on yourself):
  - "Replace the name with" (filled with "Anonymized user" and six letters, editable), and "I understand this cannot be undone".
  - The person: their name is replaced. Their address becomes `anonymized-<id>@anonymized.invalid`, which no mail reaches. First and last name, phone, mobile, job title, employee ID, description, SMS address, password, two-factor secret, recovery codes and Microsoft sign-in link are cleared. They become inactive and cannot sign in, and their sessions and password links end. The user fields ticked for erasing are removed.
  - Their requests (every request they raised, trashed and archived ones too): the request fields and answers ticked for erasing are emptied. In those requests' history, the old and new values of those fields read "(erased)". Each request changed gets a history entry, "Personal information erased", naming the fields (never their values).
  - Their own audit entries (as the person changed) read "(erased)" for their name, address and other details.
  - Their address is replaced wherever addresses are stored, also when written as "Name <address>": mail (from, to, cc, bcc), replies and requester messages (sender, to, cc), requests' To, Cc and notify lists, and the notify lists of contracts and maintenance schedules.
  - Mail is no longer queued to addresses under the reserved name "invalid" (RFC 2606), so notifications and approval reminders meant for the anonymized person are left out rather than failing and retrying.
  - The action's audit entry names the erased user fields, not their values. The person's page then says when they were anonymized, and their details can no longer be changed. "Erase again" erases what is ticked now from their requests, keeping the name given the first time; it also finishes an erase that stopped half way.
  - Refused while the setting is off, for yourself, and for the last active person with Setup rights.
- **Kept for audits** (as the reference keeps "other details"): conversations, notes, mail bodies, attachments, and names already written into history and audit entries by the person's own actions.
- **A limit:** answers are erased by the questions the request's template has now. Answers to a question since removed from the template, or a request whose template was changed, keep those answers.
- **Data:** CustomField and RecordField get holdsPii and eraseOnAnonymize; User gets anonymizedAt. Template questions get pii and erase in their stored list. One migration.
- **Different from the reference:**
  - The reference deletes the person; ours cannot delete people (requests, approvals and history refer to them), so the person stays, inactive, under the new name.
  - The reference erases PII on a schedule every 8 hours; ours erases at once (request by request, so a person with many requests is no single transaction).
  - The reference's PII/ePHI log and its password for exported files are not part of this phase.
- **Tests:**
  - **Unit tests:** the replacement name and address; erasing field values and answers; "(erased)" in both shapes of request history; the person's audit entries.
  - **An integration test:** the PII list and erase choices saved (the instance's other choices kept). Refused while off and for yourself. A person anonymized: details, sign-in, sessions and password links gone; their audit entries scrubbed; marked fields and answers erased and the others kept, on a trashed and archived request too; history scrubbed with one "Personal information erased" entry; their address replaced in mail, a requester message, the request's Cc and notify lists; mail to the new address left out. Someone else's requests, mail and fields untouched. A second run safe, keeping the name. (The last-administrator refusal is not tested: the shared test database always has other administrators.)
  - **A browser test:** the PII mark on request and user fields; anonymizing turned on; a throwaway requester anonymized from their page, after the confirmation is asked for; the setting put back afterwards.

## Phase 253 — PII log

The reference's PII/ePHI Log (Data Administration): a record of what was done with personal information, with a period choice and "Export as". Its columns are PII/ePHI Log Message, Module, Sub Module, Action, Type, Time of Occurrence and Performed by. The demo's log is empty, so what each column holds there could not be seen; ours is our reading of it.

- **Setup > Data > PII log** (`/admin/pii-log`, Data administration rights; `src/lib/privacy/pii-log.ts`):
  - The columns above. Type is always "PII": ours does not tell ePHI apart.
  - Filters: message text, module, time range (or from and to dates). "Export CSV" exports what the filters show.
  - No delete, and entries are kept (no clean-up).
- **What is logged** (each entry names fields, people by their new name, and counts; never a personal value):
  - A request field or user field marked, or no longer marked, as holding PII. A service template question too, or one removed while marked.
  - Privacy settings: anonymizing turned on or off, and each field or question that will, or will no longer, be erased. Only changes are logged: saving without a change adds nothing.
  - A person anonymized ("Requester anonymized as "…"; user fields erased: …"), or an erase run again. Then the PII erased from their requests: how many requests, and which fields.
  - Exports carrying PII request fields: the request list export (it carries every active additional field), Export data with requests, and a report's CSV whose groupings or list columns are PII fields. Scheduled report mail shows a report's first rows, so it is logged too, by the system, with how many people it went to.
- **Written with the action:** a field, template or settings save and its entry are one transaction. An export's entry is written before the file is handed over or kept, so an export whose entry cannot be written fails. The erase from a person's requests is logged once all of them are done.
- **Not logged:** viewing personal information on screen (requests, people, reports); additional user fields appear in no export.
- **Also fixed** (Phase 252's left-out addresses): mail whose every To address is left out still goes to those copied, with them as its To.
- **Data:** PiiLog (message, module, sub module, action, type, who, when). One migration.
- **Tests:**
  - **Unit tests:** field names listed; only the questions whose PII mark changed, or removed while marked, named.
  - **An integration test:** privacy settings changes logged line by line, and a save without changes logs nothing. Anonymizing logged by the new name, with no old name, address or value in any entry; an erase run again logged. The PII fields an export or report carries found (lists, groupings, other datasets, time series). Export data and a scheduled report carrying a PII field logged, the scheduled one by the system. Mail with only copied recipients left.
  - **A browser test:** anonymizing turned on and off, both in the log; a save without changes adds no entry; the filter and the CSV export.

## Phase 254 — Requester portal scopes: requesters or users

The reference's Requester Portal Settings offer six choices for "List recipients from" and "Requester can create requests on behalf of": Requesters in same department, Requesters in same site, All Requesters, Users in same department, Users in same site, All users (the demo has "Requesters in same department" for both). Ours offered three, which always included technicians.

- **Setup > Portal settings** (`src/lib/portal-scope.ts`): "Raise requests on behalf of" and "People they can add" offer the reference's six choices, in its order.
  - The "Requesters in …" choices cover requesters only; the "Users in …" choices cover technicians too, as ours did before. Inactive people (anonymized ones included) and the requester themself are never offered.
  - A scope by department or site offers nobody to a requester without one, as before.
- **The same scope on the server:** a request raised for someone, or people added when replying, outside the chosen scope are refused, as before. People named as a request's editor stay requesters, whatever the scope.
- **Unchanged by default:** stored settings keep their meaning (the earlier three are the "Users in …" choices), and the default stays "Users in same department". The reference's default is "Requesters in same department".
- **Tests:**
  - **Unit tests:** the six choices in the reference's order; each scope's people; nobody when a department or site is missing; editors never technicians.
  - **An integration test:** on the real database, each scope's people among requesters, a technician and an inactive person; editors; earlier stored settings read the same and unknown ones refused.
  - **A browser test:** the six choices offered; with "All requesters" a requester's Request for lists their colleague but not a technician, with "All users" both (settings put back afterwards).

## Phase 255 — Maintenance ID settings

The reference's Maintenance Management > Configuration has "Maintenance ID Settings": an ID prefix and "ID Starts From" for request maintenance and for task maintenance, and a date format. Ours numbered each kind on its own (Phase 152) with fixed prefixes, RQM-, CHM- and TKM-.

- **Setup > Helpdesk > Maintenance settings** (`/admin/maintenance-settings`; `src/lib/maintenance/numbering.ts`):
  - For request, change and task maintenance: an ID prefix (up to 10 characters; RQM-, CHM- and TKM- by default) and the number the kind's next schedule gets. The reference has no change maintenance setting; ours has change maintenance, so it gets one too.
  - A new prefix shows on every schedule of its kind, old ones too, on the list and the record.
  - Numbers only move forward, as request numbers do (Phase 250): not below the number that comes next, nor at or below one a schedule of that kind holds. A number left as it is changes nothing. Two admins setting one at once take turns.
  - Every number is checked before anything is saved, so a refused number saves nothing. Someone raising a schedule in the same instant can leave that number refused while the rest is saved; the page says which.
  - The save is audited ("Setting.maintenance").
- **Date format:** not a setting here. Maintenance dates follow each person's own format (My account), as all dates do.
- **Tests:**
  - **Unit tests:** IDs with the default and with set prefixes (an empty prefix too).
  - **An integration test:** on the real sequences, a task number moved forward and the next task schedule taking it, under a set prefix; the other kinds untouched; numbers behind or used refused, non-numbers too; the number already next accepted without moving; the default prefixes and their length limit.
  - **A browser test:** a task prefix and a number forward saved and shown again; a number backwards refused with its reason, with nothing saved; the prefix put back afterwards.

## Phase 256 — Survey messages

The reference's Survey Settings have four Survey Details messages. From its public help: the Welcome message is shown when the survey opens; the Success message once it has been answered; the Failure message to someone who already answered; and the Thanks message just before the submit button. Ours had an introduction and a thank-you message (shown after sending), and a fixed text for an answered survey.

- **Setup > Portal settings > Satisfaction survey** now has the four, by the reference's names:
  - "Welcome message": our introduction, as before.
  - "Thanks message": new, shown just above the Send button. Blank by default, so nothing shows until it is written.
  - "Success message": our thank-you message, shown once the answers are sent, as before.
  - "Failure message": new, shown to someone who opens or sends a survey already answered. It starts as the text shown before ("Thanks, we already have your answers for this request."); left blank, that text shows.
- **Survey translations** (Phase 110) list the messages by the same names, with a box for the Thanks message; a translation's Failure message replaces the answered text, as before.
- The expired and not-valid link texts stay fixed (translatable), as the reference has no setting for them.
- **Tests:**
  - **Unit tests:** the four messages from the settings, blanks (no Thanks message, the standard Failure text), and their translations.
  - **An integration test:** on a real survey, a second submission and the page's check both give the Failure message set; blank, the standard text; the Thanks message in the survey's texts.
  - **A browser test:** the four messages offered; the Thanks and Failure messages saved and shown again; the Thanks message shown above the Send button in the survey preview (settings put back afterwards).

## Phase 257 — Delegation settings

The reference's Setup > Automation > Delegation: Enable Delegation; Delegate Request Ownership; Delegate Approvals (to an organization role); Technicians / Requesters can set up delegation for their unavailability; Enable ad-hoc delegations for approvals; Allow original approver to take action on delegated approvals. Ours had approval delegation set up by each person in My account (approvals and CAB votes, for a period, one hop), always on, with both the approver and the delegate deciding.

- **Setup > Automation > Delegation** (`/admin/delegation`; `src/lib/delegation.ts`), defaults keeping how it worked:
  - "Enable delegation" (on). Off: delegations count for nothing (no delegate decides, sees or is told of approvals; approvers decide their own), and none can be set up. Delegations are kept, and their owners can still end them.
  - "Technicians can set up delegation" and "Requesters can set up delegation" (both on). Off for a kind: My account says so instead of offering the form, and the server refuses too. Delegations already set up keep running until they end.
  - "Allow the original approver to act on delegated approvals" (on). Off: while a delegation runs to a delegate who can act (active, can sign in, not anonymized), only the delegate decides; the approver's own approvals leave their lists and buttons until it ends. If the delegate can no longer act, the approver decides again, so no approval is left with nobody.
  - The page shows how many delegations run now. The save is audited ("Setting.delegation").
- **Everywhere at once:** every decision (request, problem, change and release approvals, CAB votes, Need more info), every approvals list and every notice to delegates goes through the same checks, so all follow the settings.
- **My account** says whether the approver can still decide while delegated, as set.
- **Not yet built** (later phases): moving a technician's requests to unassigned while on leave, sending an absent approver's approvals to an organization role, and ad-hoc delegation of a single approval. Ours is set up by date, not tied to leave or unavailability as the reference's is.
- **Tests:**
  - **An integration test:** the defaults (both decide); the original approver not deciding while an able delegate covers, deciding again after it ends and when the delegate cannot sign in; turned off (no delegators, delegates or acting for anyone, nothing set up, ending still works); requesters or technicians not allowed to set one up, while existing ones keep running.
  - **A browser test:** the settings page; with requesters not allowed, a requester's My account says so and has no Delegate approvals button (setting put back afterwards).

## Phase 258 — Requests of a technician on leave

The reference's Delegation page has "Delegate Request Ownership": Take No Action or Move To Unassigned, "based on" Created Date, Due Date or Assignment Time. Its help: a request is delegated if the assigned technician is unavailable on the request's created date, or on its due date.

- **Setup > Automation > Delegation > Requests of a technician on leave** (`src/lib/requests/leave-delegation.ts`): "Take no action" (the default) or "Move to unassigned", based on "Created date" (the default), "Due date" or "Assignment time". Only while "Enable delegation" is on.
- **Leave** means an unavailability whose type counts as leave, or one with no type. A meeting or being away does not count. (Availability for auto-assign counts every type; this does not.) On leave at a moment means the moment falls inside it.
- **When a request is created or given to someone** (by a person, a rule, auto-assign or a category default): if that technician is on leave at the request's created date, its due date, or the moment it is given to them, as set, it moves to unassigned instead. The group is told of a new request as for any unassigned one; the technician on leave gets no "assigned to you" notice. The history has an entry, "Technician away: request handed on" (Phase 259's wording), naming the technician, the basis and the date. Unassigning never checks.
  - With the due date, a request without one never moves; the due date is the one the request has when it is given (on creation, the one its SLA sets).
  - Auto-assign is not asked again for someone else: a request auto-assigned to a technician who is on leave on its due date stays unassigned for the group to pick up.
  - "Assignment time" is our reading of the reference's third choice, which its help does not describe: on leave when it is given to them.
- **Leave entered later** (by an admin or the technician): their open requests (not trashed, archived or completed) created inside it, or due inside it, as set, move to unassigned, one by one through the request service, with the same history entry. With "Assignment time" nothing moves then. Removing leave hands nothing back.
- **Not yet built:** backup technicians for each person (the reference's user-specific delegation, which overrides this), and absent approvers' approvals to an organization role.
- **Tests:**
  - **Unit tests:** the date each basis looks at (none without a due date); the history entry.
  - **An integration test:** nothing moves by default or with delegation off; created while on leave moves, with history, and a meeting does not count; given while on leave moves, unassigning does not check, and an unassigned request given to someone on leave records it; due inside leave moves, due after or undated does not; leave entered later moves open requests due inside it but not completed ones or those due outside, a meeting moves nothing; leave entered for the past moves requests created inside it, by the system.
  - **A browser test:** the new choices saved and shown again, and put back afterwards.

## Phase 259 — Backup technicians

The reference's user-specific delegation: a backup technician (or approver) for an unavailable user, with a stand-in period, set by an administrator under Home >> Delegation or by the person themself when allowed; it always overrides the global choice. Ours had no backups for requests.

- **A backup technician** (`src/lib/requests/request-backup.ts`, `RequestDelegation`) takes a technician's requests over a period:
  - Set by the technician in **My account > Backup for my requests** (when Delegation lets technicians set up delegation), or by an administrator for anyone in **Setup > Automation > Delegation > Backup technicians**. Removing or ending one always works; requests already handed over stay with the backup.
  - The backup must be an active technician who can sign in. One backup at a time per technician (periods may not overlap), for a year at most.
- **When it applies** (only while delegation is enabled): a request created for, or given to, the technician while a backup covers the date the Delegation settings name (created date, due date or assignment time) goes to the backup instead. This comes first and applies whatever the global choice, even "Take no action". If the backup can no longer act (inactive, locked out, anonymized), the global choice applies instead.
  - **One hop:** the backup gets it even if they are away themselves or have a backup of their own.
  - The backup gets it even if they are not in the request's group.
  - The history entry, "Technician away: request handed on", says the technician is away at that date and names the backup.
- **Setting a backup** hands over the technician's open requests created or due inside its period (as set). Leave entered later inside a backup's period hands over to the backup too, instead of unassigning. With "Assignment time" nothing is handed over then. Ending a backup hands nothing back.
- **Data:** RequestDelegation (technician, backup, period, reason, who set it). One migration.
- **Not yet built:** a backup approver that is an organization role, and absent approvers' approvals to an organization role (the reference offers both); our approval delegation (Phase 18) remains the backup approver, set by date.
- **Tests:**
  - **Unit tests:** the history entry of a hand-off (away, the backup named).
  - **An integration test:** a backup takes a request at creation and at assignment, even with "Take no action", with history, one hop only; it wins over "Move to unassigned", and a backup who cannot sign in falls back to it; setting one hands over open requests due inside its period and not those outside; leave entered later inside the period hands over to the backup; technicians not allowed are refused while an administrator can set one; with delegation off nothing applies and none can be set; ending works.
  - **A browser test:** an administrator sets a backup for next year on the Delegation page, sees it listed, and removes it.

## Phase 260 — Approvals of an approver on leave

The reference's Delegation page has "Delegate Approvals": Take No Action, or To Organization Role (a role chosen from a list); user-specific delegation always overrides it. Ours left an absent approver's approvals waiting unless they had delegated them themself.

- **Setup > Automation > Delegation > Approvals of an approver on leave:** "Take no action" (the default) or "To organization role" with a role, which must be an active one, at the organisation, region, site or department level (a technician-group role has no holder for a person, so it is not offered). Only while delegation is enabled.
- **Who covers:** while an approver is on leave (an unavailability type that counts as leave, or none; not a meeting) and has no approval delegation of their own running, the holder of that role for the approver's own site or department (organisation and region roles too, by the approver's site) covers them, if they can act (active, can sign in, not anonymized) and are not the approver. Nobody holding the role there: nothing changes.
  - The holder can decide the approver's request, problem, change and release approvals and CAB votes, and answer Need more info, on their behalf (the history says so, as for any delegate); sees them among their approvals; and is told of approvals sent while the approver is on leave, as a delegate is. Covering is worked out on each view, from the leave and holders at that moment.
  - The approver's own delegation always comes first, as in the reference. One hop: the holder's own leave or delegation is not followed.
  - With "Allow the original approver to act" off, the approver waits while the holder covers, as with a delegate.
- **Not covered:** purchase order approvals do not take part in delegation (ours or the reference's backup approvers), and approvers who are requesters have no leave to go by. Ad-hoc delegation of a single approval is not built.
- **Tests:**
  - **An integration test:** the role holder for the approver's department decides, lists and is notified while the approver is on leave, and someone else is not; the approver may still decide when allowed; not after the leave, not for a meeting, not where nobody holds the role, not with the setting off or delegation off; the approver's own delegation wins; the approver waits when they may not act. The earlier delegation tests (Phases 18, 37, 44, 60, 134, 257) still pass.
  - **A browser test:** "To organization role" without a role is refused; with one it is saved and shown again; put back afterwards.

## Phase 261 — Ad-hoc delegation of one approval

The reference's Delegation page has "Enable ad-hoc delegations for approvals": approvers can delegate their approvals (and change and release managers within their modules), and "Allow original approver to take action on delegated approvals" lets the approver still act. Ours could delegate approvals only for a period (Phase 18), never one at a time.

- **Setup > Automation > Delegation > "Enable ad-hoc delegations for approvals"** (off by default; only while delegation is enabled).
- **My approvals:** on each of their own pending request approvals, the approver can "Delegate this approval to (email)" someone active who can sign in (not themself). The card then says "Delegated to …" and offers "Take back". The delegate is told, as an approver is, and the request's history says who it was delegated to (`src/lib/requests/approval-delegation.ts`).
- **The delegate** sees it among their approvals ("On behalf of" the approver) and can decide it or ask Need more info, on the approver's behalf; the history says so. One hop: only the approver delegates, so the delegate cannot pass it on. Reminders (Phase 251) go to the delegate as well as the approver. The request's Approvals tab shows "Delegated to …".
- **The approver** may still decide it while "Allow the original approver to act" is on; off, they wait while the delegate can act. A delegate who can no longer act (inactive, locked out, anonymized) hands it back, as does turning ad-hoc delegation (or delegation) off: such delegations then count for nothing. The approver can take it back at any time until it is decided, whatever the settings; the history says so. While they wait, My approvals lists it under "Your delegated approvals" (Phase 262), so Take back stays in reach.
- **One rule for lists and decisions** (`approvalScopeFor` and `actingForApproval` in `src/lib/delegation.ts`): My approvals, its count, the portal summary and the Approvals tab show exactly the approvals the person may decide.
- **Data:** Approval.delegatedToId and delegatedAt. One migration.
- **Not built:** ad-hoc delegation of problem, change and release approvals (built in Phase 262) and CAB votes, and change or release managers delegating within their modules.
- **Tests:**
  - **An integration test:** refused while off, to anyone but the approver and to the approver themself; the delegate is told, decides and asks on the approver's behalf with history, and cannot pass it on, while someone else cannot act; the approver acts while allowed and waits when not; a delegate who cannot sign in, or ad-hoc delegation turned off, hands it back; taking back works with it off; reminders reach the delegate; for each case the lists and the decisions agree. The earlier approval and delegation tests still pass.
  - **A browser test:** with it on, an approver delegates a request approval from My approvals, sees "Delegated to", takes it back and decides it; the setting is put back afterwards.

## Phase 262 — Ad-hoc delegation of problem, change and release approvals

The reference lets approvers delegate their approvals in every module. Phase 261 did this for request approvals only. This phase extends it to the approval levels of problems (Phase 44), releases (Phase 134) and changes (Phase 137).

- **The same setting:** "Enable ad-hoc delegations for approvals" (with delegation enabled) now covers every approval kind. There is no new setting.
- **My approvals:** on their own pending problem, change or release approval, the approver can use "Delegate this approval to (email)".
  - The delegate must be an active technician who can sign in, not the approver: only technicians approve these levels.
  - The card then shows "Delegated to …" and a "Take back" button.
  - The delegate gets an email saying whose approval it is and pointing to My approvals.
  - The record's history records the delegation in the module's own style: "approval.delegated" on a problem, "change.approval_delegated" and "release.approval_delegated" on changes and releases. A take-back is recorded the same way.
  - The shared code is in `src/lib/approval-level-delegation.ts`; the actions are in `src/app/approvals/delegation-actions.ts`.
- **The delegate** sees the approval in My approvals, marked "On behalf of" the approver, and decides it there or on the record's tab. The decision's history names the approver.
  - One hop: only the approver delegates.
  - The rules match request approvals:
    - the approver may still act while "Allow the original approver to act" is on;
    - a delegate who can no longer act hands the approval back, and so does turning ad-hoc delegation off;
    - taking it back works whatever the settings, until the approval is decided. After that the delegation stays on record, for requests too.
- **"Your delegated approvals" on My approvals:** with "Allow the original approver to act" off, a delegated approval is no longer the approver's to decide, so it leaves their list.
  - It then shows in this section, for all four kinds, with "Delegated to …" and only a Take back button.
  - These approvals wait on the delegate, so they are not counted as waiting for the approver.
  - Before this, nothing on screen offered Take back in that case.
  - The filter is `delegatedByScope` in `src/lib/delegation.ts`.
- **One rule for lists and decisions:** `approvalScopeFor` now returns a filter shape shared by all four approval models (`ApprovalScope`). `actingForApproval` decides problem, change and release approvals too. My approvals, its count and the record tabs all show exactly the approvals the person may decide.
  - The record tabs are the problem's Approvals tab and the change and release Stages tabs. They show "Delegated to …" beside the approver.
  - This also fixes an older mismatch. The page used to list a covered approver's own problem, change and release approvals and CAB votes, even while "original approver may act" was off and a delegate covered them. The count already left those out, and deciding them was refused. The page now follows the count.
- **Change history** now has labels for the change approval-level events (added, deleted, sent, approved, rejected), which it lacked.
- **Data:** delegatedToId and delegatedAt on ProblemApproval, ChangeApproval and ReleaseApproval. One migration.
- **Not built:**
  - **CAB votes:** a vote is a board seat, not an approval to hand on.
  - **Change and release managers delegating other people's approvals within their modules:** this is a different action (delegating without the approver), and its own phase (built in Phase 263).
- **Tests:**
  - **An integration test**, run for each of the three kinds:
    - refused while off, to anyone but the approver, to a requester and to the approver themself;
    - the delegate is emailed and decides on the approver's behalf, with history, and cannot pass it on;
    - a decided approval cannot be delegated or taken back;
    - the approver waits when not allowed to act, and finds the approval under "Your delegated approvals" until they take it back (the request test checks this too);
    - a delegate who cannot sign in, or ad-hoc delegation turned off, hands it back;
    - only the approver takes it back, and taking back works with the setting off;
    - in every case the lists and the decisions agree.

    A further case: an approver covered by a dated delegation, with the original approver kept out, finds their approvals with their delegate. The earlier approval and delegation tests still pass.
  - **Two browser tests:**
    - With the setting on, an approver delegates a problem approval from My approvals, takes it back and delegates it again. The technician then sees it "On behalf of" the approver and decides it, and the problem's history shows the delegation and the take-back.
    - With the original approver kept out, the delegated approval moves to "Your delegated approvals" with only Take back. Taken back, it returns to the approver, who decides it.

    The settings are put back afterwards.

## Phase 263 — Change and release managers delegate approvals

The reference says that besides approvers, technicians with its change manager and release manager roles "can delegate approvals within their respective modules". Phase 262 let only the approver delegate.

- **Who counts as the manager:** the record's own Change manager or Release manager (the `managerId` role on the change or release).
  - In the reference, holding the change manager role is what lets a technician be picked as a change's manager. Being that person on the record is the counterpart here.
  - No module-wide permission fits. Releases have no approve action, and the changes approve action means "may pick the workflow".
  - Problems have no manager, so only their approvers delegate.
- **What the manager may do:** on their change or release, with ad-hoc delegation on, they may delegate someone else's waiting approval on the active level to an active technician who can sign in.
  - **Never over the approver's choice:** an approval already delegated must be taken back first ("This approval is delegated already. Take it back first."). This is checked again as the delegation is saved, so if both act at the same moment the approver's choice wins. It also keeps it one hop: a manager who is themself the delegate cannot pass it on.
  - **Never to the manager themself or to the approver.**
  - **Only the current manager:** a manager replaced on the record loses the right.
  - **Taking back:** the approver or the current manager may take back any delegation on the approval, whatever the settings, until it is decided.
- **The approver is told:** the manager acts without the approver's consent.
  - When the manager delegates, the approver gets an email ("Approval delegated: …").
  - When the manager takes the approval back, the approver gets another ("Approval back with you: …"), because it waits on them again.
  - The delegate gets the usual "Approval needed" email.
- **History** stays in each module's keys. The manager is the actor, and the detail names the approver, e.g. "Submission: Lead · Ann's approval delegated to Bob".
- **Where:** the change and release Stages tabs. On the active level, beside each waiting approval, its approver and the record's manager see:
  - "Delegate this approval to (email)" while it is not delegated (and ad-hoc delegation is on);
  - "Take back" once it is.

  The approver can now delegate from there too, besides My approvals. The code is in `src/lib/approval-level-delegation.ts` and `src/components/stage-approvals.tsx`.
- **My approvals:** the delegate sees the approval "On behalf of" the approver. The approver's own card, or the section for approvals that are no longer theirs to decide, shows "Delegated to …" and Take back.
  - That section is renamed from "Delegated by you" to "Your delegated approvals", since a manager may have done the delegating.
- **No new setting and no migration.**
- **Tests:**
  - **An integration test**, for changes and for releases:
    - the manager delegates the approval; the delegate decides it on the approver's behalf; the approver and the delegate are emailed; history names both;
    - the delegate cannot pass it on;
    - refused to the manager themself, to the approver, to anyone not the manager, and over the approver's own delegation;
    - a replaced manager is refused while the new one can act, and the approver is told of the take-back;
    - the manager and the approver each take back the other's delegation;
    - the lists and the decisions agree throughout.

    Problems refuse their technician (no manager path). The Phase 262 tests expect the new refusal wording ("Only the approver or the change manager …").
  - **A browser test:** the admin, as a change's manager, delegates the E2E technician's approval from the Stages tab to the E2E editor. The editor decides it "On behalf of" the technician from My approvals, and the history shows the delegation. The setting is put back afterwards.

## Phase 264 — Date comparisons on date additional fields

Phase 224 left date additional fields with the text operators: a condition could ask whether "Needed by" contains "2026-05", but not whether it falls after a day. The custom views (Phases 173–223) had the same gap, though their date columns compare days and periods. The reference was not opened for this phase (its demo session had expired). The operators and words are those of the custom views' date columns.

- **Request conditions** (the request list's Advanced filter, SLAs, business rules, auto-assign, form rules, triggers, notifications, custom actions and the archive's exclusions, all one language in `src/lib/requests/criteria.ts`):
  - **Operators:** a date additional field takes is, is not, after, before, on or after, on or before, between, not between, is empty, is not empty. Its comparisons are worded for days.
  - **Days only:** the conditions name days (yyyy-mm-dd), not periods. The rules run without a clock to place "this month".
  - **Days or numbers, never mixed:** a comparison names days or numbers, never both. A range takes two of the same kind, in either order. A day that does not exist (2026-02-30) is refused, by the same check the date field itself uses (`src/lib/calendar-day.ts`).
  - **The same answer in the list and the rules:**
    - The Advanced filter compares the stored day as text, which sorts as the days do (`criteria-where.ts`).
    - The rules compare days as they run.
    - An emptied value or other text is never after, before or between. "Not between" keeps it, as with numbers.
    - In the database, a one-sided comparison also keeps to the days' bounds (0000-01-01 to 9999-12-31). That keeps an emptied value out of "before" and other text out of "after".
  - **The editor** offers date boxes, two for a range. A saved condition keeps an operator the field no longer offers, such as its old "contains".
- **Custom views** on the change, release, problem, project and purchase order lists:
  - **A date additional field is now a date column:** a day or a period (today, this week, last month, last 30 days and the rest), in the desk's time zone. The period is turned into its days (`daySpan` in `src/lib/record-criteria.ts`), and the filter compares from the first day to the day after the last.
  - **Ranges** are two days in the builder, as for date columns, in either order. A saved view or an address that names a period at either end still works. "Is not" and "not between" keep records without a day.
  - **Saved views keep working.** A view that used the old text operators on a date field ("contains", "starts with", "is" with plain text) still filters as before; the builder no longer offers those operators but keeps one a view already has.
- **Why text comparison is safe:** a field's type cannot change once it exists, and a date field only ever saves a real day as yyyy-mm-dd. So stored days compare correctly as text.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:**
    - days compared as days, the day itself excluded from after and before, and across years;
    - a range either way round; not between keeping an empty value and other text; neither ever after, before or between;
    - a mixed range, a day that does not exist and a day in another format refused;
    - impossible months and days (2026-13-01, 2026-05-32) refused without an error, in conditions and when a date field is saved;
    - the date words;
    - a period's days in a time zone ahead of UTC, either side of midnight;
    - a date field's operators and values in custom views, with an old view's text conditions kept;
    - the filters' day bounds.
  - **An integration test on real requests and problems:**
    - the Advanced filter and the rules agree on after, on or after, before (an emptied value left out), on or before, between either way round, not between (keeping requests without a day) and "is", alone and joined with another condition;
    - a problem date field in a custom view compares this month, a day, before this month and on or after last month;
    - a range of a period and a day either way round; is not, not between and is empty;
    - an old "contains" condition still filtering, and a comparison naming no day dropped.
  - **A browser test:** a date field made in Setup, with the operators' words in the Advanced filter. "After 1 May" keeps May and July, not March. "Between 30 June and 1 April" keeps May. "On or before 5 March" keeps March.

## Phase 265 — On-hold time reports

Phase 247 built three of the reference's Request Timespent Reports. Two more of its list have a clear meaning: "Time elapsed under On-Hold Status", with the group and the technician assigned while on hold, and "Detailed On-hold Time Periods". The reference's versions did not open in the demo (Phase 247), so their layout follows ours.

- **The library's "Request time spent" gains two reports** (`/reports/on-hold?view=time|periods`, `src/lib/reports/on-hold-report.ts`), with the same periods, permission check and 500-request cap as Phase 247. A hold is a stay in a status that stops the clock.
- **Time elapsed under on-hold status:**
  - For each request that was on hold: its time in each on-hold status, with the group and the technician it had meanwhile.
  - A hold during which the group or the technician changed is cut there, so each part counts under its own group and technician (`holdSegments` in `src/lib/requests/time-elapsed.ts`).
  - Each row's "No. of times" counts those parts; the page says so.
  - Above them, the totals by on-hold status. There "Holds" counts whole holds, and "Requests" counts the requests that had that status.
- **Detailed on-hold time periods:**
  - Each hold of each request, in time order: its status, when it began and ended, and its working time.
  - The group and the technician it began with.
  - A hold that is the request's current status reads "Still on hold" and counts until now.
- **Times are working time** of each request's site, as Phase 244's tab and Phase 247's reports measure them. Dates show in the reader's time zone.
- **Requests never on hold are left out.** The cap applies to the requests raised in the period before that, so the notice says only the newest 500 raised are looked at.
- **Shared loading:** the time-spent reports now share one loader (`loadElapsedRequests`). The Phase 247 reports read as before.
- **As in Phase 247:**
  - Hold is judged by each status's name and today's "stop the clock" flag.
  - Groups and technicians are told apart by name.
- **Not built:**
  - "Total Running, Idle and On-Hold Hours" and "Time Elapsed When Groups / Technicians Assigned and not Assigned". The reference's reports did not open, and what it counts as running and idle is not clear; building them would mean guessing.
  - The changes one by one (Time Elapsed by Changes in …) (built in Phase 271).
  - Export, scheduling and saving as custom reports.
- **Tests:**
  - **Unit tests**, on the cutting of holds:
    - a hold cut where the technician, or the group, changed;
    - one cut when both change together;
    - none for a change at the hold's own start or end;
    - separate holds kept apart, a hold from the start, and one of no length dropped;
    - a field's value at a moment, past a change of no length.
  - **An integration test on real requests:**
    - a request given to another technician while on hold, then put on hold again, shows the time under each technician, the second technician counted twice;
    - its holds in time order, the last still on hold, each with the technician it began with;
    - its two holds in the totals;
    - a request never on hold is left out, and so is a request the reader may not see;
    - the Phase 247 report reads as before.
  - **A browser test:** a request put on hold with Stop timer shows in "Time elapsed under on-hold status", reached from the report library, with its status. In "Detailed on-hold time periods" it is one period, still on hold.

## Phase 266 — Item-level cost center and GL code on the purchase order list

Three earlier notes (Phases 192–196 and 226) recorded the reference's item-level cost center and GL code as missing from our purchase order list. Each line of an order already kept its own cost center and GL code (the order form's "Line N cost centre", where "Same as the order" leaves the line without one). The list, its export and its custom views only knew the order's own.

- **What an item's value is:** a line's own cost center (or GL code), or for a line "Same as the order", the order's own, as the form says. An order without lines has none.
- **Two List view columns,** off until picked in the Columns menu: Item cost center and Item GL code (`LIST_COLUMN_SETS.purchases`, `itemNames` in `src/lib/purchases/list.ts`).
  - Each shows the order's items' values, each once, in line order.
  - They are not offered as sorts: an order can have several values, so there is no single order to sort them in.
- **The Data Export** gains the same two columns, after the order's own Cost center and GL code.
- **Custom views** gain Item cost center and Item GL code (`PURCHASE_CRITERIA`):
  - **is:** some item has one of the values;
  - **is not:** no item has, which keeps orders without lines or values, as "is not" keeps empty values elsewhere;
  - **is empty:** no item has a value;
  - **is not empty:** some item has.

  These sit beside the order's own Cost center and GL code conditions. A ref column can now be reached through a to-many relation with a fallback column (`many` and `fallback`, `src/lib/record-criteria.ts`). The order's own value is tested as set before it is compared, so "is not" keeps an order without one rather than losing it to the database's unknown.
- **Fixed:** the purchase closure rule's "a cost centre (GL code) on every line" refused lines left "Same as the order" even when the order had one. It now counts the order's own for them.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:**
    - items' values each once, in line order, a line without one taking the order's, and none for an order without lines;
    - the two columns offered, and not as sorts;
    - the conditions' filters for is, is not, is empty and is not empty, and the order's own Cost center filter unchanged;
    - the export's two columns after the order's own.
  - **An integration test on real orders:**
    - an order with lines in two cost centers;
    - one with a line in another cost center than its own;
    - one with a line "Same as the order";
    - one with neither, and one without lines.

    It checks is, is not, is empty and is not empty on the item cost center; is on the item GL code; and the order's own Cost center alone and joined with an item condition. It also checks that the closure rule takes a line "Same as the order" while still refusing one with neither, and the export's item columns.
  - **A browser test:** an order's line gets a cost centre; the List view's Item cost center column, picked in the Columns menu, shows it; the columns are put back.

## Phase 267 — Planned downtimes on the change calendar

Phase 207 gave a change its own Downtime schedule on its Planning tab, and noted the change calendar did not show those downtimes. The reference's calendar was not opened for this phase (its demo session had expired).

- **Showing gains "Planned downtimes"** (`/changes/calendar?show=downtimes`), after Changes and Freeze and maintenance windows. It draws the downtimes the Planning tab lists as the change's own (`src/lib/changes/calendar-downtimes.ts`):
  - the change's downtimes added there;
  - the downtime window from the change's own form.

  Each is drawn from its scheduled start to its end. A form window with only a start is a point on its day.
- **Left out:** release downtimes that name the change (kept on the release), downtimes kept on CIs alone, and those of changes in the trash.
- **Which changes:** only those the person may see. The site filter goes by the change's site. The services filter matches the downtime's own services affected or the change's.
- **The bars:**
  - one colour, with a one-entry legend, since downtime types have no colour;
  - each links to its change's Planning tab;
  - the card shows "Planned downtime" and the change's reference, the description, the change's title, the scheduled start and end, the downtime type, and the services affected and CIs involved when there are any.
- **The midnight rule:** a downtime ending at midnight does not spill into the next day's cell, as with the windows. Its bar ends a moment earlier while its card shows the real end (`barEnd` in `src/lib/calendar-period.ts`). One ending exactly where the period begins is not in it.
- **"Release schedule"** is offered with the changes only, since it is drawn over them. It is no longer shown while windows or downtimes are.
- **No migration and no new setting.**
- **Not built:**
  - release downtimes linked to changes;
  - a change's UAT and Release stage schedules on the calendar (Phase 205; built in Phase 268);
  - the release stages' windows on the release calendar (built in Phase 268).
- **Tests:**
  - **Unit tests:** a bar ends a moment before its end, so a midnight end stays on the day before, and an entry of no length (or the wrong way round) is a point.
  - **An integration test on real changes:**
    - the downtimes in the period, in time order: one spanning its start, one inside, and the form's window;
    - not one ending exactly at its start, one after it, a trashed change's, or one on no change;
    - the card's facts;
    - the site filter, and the services filter on the downtime's or the change's services, any case;
    - a person who may see only their own changes sees none of these, while their owner sees all.
  - **A browser test:** a downtime added on a change's Planning tab shows on September 2031 under Planned downtimes, linked to the Planning tab, with its card and the legend, and without the change itself. Back on Changes, the change shows and its downtime does not.

## Phase 268 — Stage schedules on the release and change calendars

Phases 202 and 205 gave release stages (Development to Review) and a change's UAT and Release stages their own schedules. Their notes said the calendars did not show them. The evidence is those notes; the reference's calendars were not opened for this phase (its demo session had expired).

- **"Showing: Stage schedules"** on both calendars:
  - **Release calendar** (`/releases/calendar?show=stages`): it gains a Showing control, with Releases and Stage schedules.
  - **Change calendar** (`/changes/calendar?show=stages`): a fourth choice, after Planned downtimes.
- **What a stage draws** (`stageWindow` in `src/lib/releases/stage-schedule.ts`):
  - its scheduled dates when either is set;
  - else its actual dates, as a dashed bar (a change's Release stage has only those);
  - nothing when none is set.

  A start or an end alone is a point on its day. When both scheduled and actual dates are set, the scheduled ones are drawn and the card shows both.
- **Which records:** only those the person may see, not in the trash, with the site and services filters going by the record (`src/lib/stage-calendar.tsx`). The database reads the rows that may fall in the period, and the bars are checked again against it, so the two agree (`windowInPeriod`). At most 500 stage rows are read, the earliest first, and the page says so when more matched.
- **Which stages:** only those the person's release or change roles show them (Setup > Release / Change roles: View), as the record's Stages tab does. A stage that tab hides for them is not drawn either.
- **The bars:**
  - a colour per stage, with a legend of the stages and a note on dashed bars;
  - labelled with the record's reference and the stage ("RL-12 Testing");
  - each links to the stage on the record's Stages tab;
  - the card shows the stage, the record's title and status, and the scheduled and actual dates ("—" when not set).

  As with downtimes, a window ending at midnight stays on its day, and one ending exactly where the period begins is not in it.
- **No migration and no new setting.**
- **Not built:** reminders or notices when a Next review on comes (built in Phase 270).
- **Tests:**
  - **Unit tests:**
    - a stage's window: scheduled only, actual only (drawn as actual), both (the schedule wins), one-sided scheduled and actual, and nothing;
    - a window in a period: overlapping, ending where it begins (out), starting where it ends (out), and points.
  - **An integration test on real releases and changes:**
    - stages in the period in time order: one spanning its start, one inside, and an actual-only one drawn as actual;
    - not one ending exactly at its start, one with nothing set, or a trashed record's;
    - the site filter, and only the person's own records for someone who may see only theirs;
    - a person holding a release role that shows Development and Review but not Testing sees that release's Testing left out, and others' releases in full;
    - the card's dates;
    - a change's UAT from its schedule and its Release from its actual dates.
  - **A browser test:** a release's Testing schedule set on its Stages tab shows on December 2032 under Stage schedules on the release calendar, linked to the stage, with its card and the stages' legend, and without the release itself. The change calendar lists the same choice.

## Phase 269 — Comments on a request's status change

Phase 157's note said the reference's free "Comments" on a status change was not built: the box appeared only when the request settings asked for a reason. The evidence is that note; the reference was not opened for this phase (its demo session had expired).

- **Where the box is:** always, in both places a person changes a request's status:
  - **The request's properties** (`#panel-reason`): labelled "Comments" when the settings ask for no reason (the default), else "Reason for a status change", with " *" when the reason is required.
  - **The Activities board's status dialog:** "Comments" when the move asks for no reason, else "Reason", with " *" when required. The closing dialog has it too, after Closure comments.

  Up to 500 characters.
- **The asked reason keeps its rules** (Setup > Request settings): required only on the moves the settings name (on hold, or any change), optional on the others.
- **Where it goes:** to the request's History, after the entry's label ("Updated · Checked the cable first"):
  - with the change it came with;
  - **alone when nothing else changed** (a comment saved from the properties with the same status). This is kept only for a person and only from the properties (`keepComment` on `updateRequest`). Other flows and the system's own updates write nothing when nothing changed, as before.
- **Who sees it:** the technicians' History only. The requester's History in the portal never shows comments, and it leaves out a comment-only entry altogether (it has no change they may see). No notification template places it.
- **The dialog scrolls:** the board's dialog overlay now scrolls, so the taller closing dialog keeps its buttons in reach on short screens.
- **No migration and no new setting.**
- **Tests:**
  - **An integration test:**
    - a comment goes to the History with the status change, when no reason is asked;
    - a comment with nothing else changed is kept, by the person who wrote it; it is not kept without `keepComment` or from the system; the requester's History leaves it out;
    - with the settings asking on hold (required), another move needs no reason and keeps its comment, and the on-hold move without one is refused; with "any change" required, every move without one is refused.
  - **A browser test:** a request picked up and moved to In Progress in its properties with Comments, then to On Hold on the Activities board with the dialog's Comments; its History shows both comments.

## Phase 270 — Reminders when a change's or a release's review comes

Phase 205 gave the Review stage of changes and releases a "Next review on" date and time. Its note, and Phase 268's, said nothing reminded anyone when it came. The evidence is those notes; the reference was not opened for this phase (its demo session had expired), so the rules' wording and defaults are ours.

- **Two notification rules** (Setup > Notification rules):
  - **Change > "Change review due"**: to the change roles picked on the rule (built-in and custom, and the CAB members). At first the Reviewer and the Change owner.
  - **Release > "Release review due"**: to the release roles picked on it. At first the Reviewer and the Release manager.
  - **When:** "Notify before the review (hours)". Empty or 0 means when the review time comes.
  - Both are on by default.
  - Their text can use `{{change.reviewAt}}` / `{{release.reviewAt}}`: the date in each reader's own format and time zone (My account), as the downtime notices do.
- **The worker** (every 15 minutes, `src/lib/review-reminders.ts`, shown on System log as "Change and release review reminders"):
  - **Which records:** changes and releases not in the trash and not closed (cancelled ones are closed too), whose Next review on, less the rule's hours, has come.
  - **Once per date:** each record keeps the date its reminder was for (`reviewSentFor`), so it is reminded once per date, and again when the date moves.
  - **Rule off:** the date is kept as dealt with, so switching the rule on later sends no old news.
  - **Records left alone:** keeping the date does not change the record's "updated" time.
  - At most 500 records per run, the earliest review first. The rest go on the next run.
- **Who hears:**
  - only active people whose roles on the record show them the Review stage (Setup > Change / Release roles: View), as the record's Stages tab does;
  - technicians get a link to the Review stage on the record's Stages tab; others get the mail without a link.
- **Migration `20261221090000_phase270_review_reminders`:**
  - a `reviewSentFor` column on changes and releases;
  - review dates already past are marked as dealt with, so the first run sends nothing old.
- **Tests:**
  - **An integration test on real records:**
    - **A change:**
      - nothing a minute before its review time;
      - at the time, the owner, the reviewer, a CAB member and a custom role showing Review hear once; a custom role showing only Planning does not;
      - the stamp leaves its "updated" time alone;
      - a later run sends nothing more;
      - a new date reminds again only when it comes.
    - **Records left out:** closed and trashed changes, neither reminded nor stamped.
    - **Rule off:** the date is stamped, and nothing is sent after the rule is switched on.
    - **A release with 24 hours before:**
      - nothing at 25 hours; at 23 hours, the manager and the reviewer hear;
      - a custom role showing only Development does not;
      - the reviewer's mail has the date in their own zone, the release's title and the link to its Review stage.
  - **A browser test:**
    - **Change rule:** it lists the change roles, the hours box's meaning and `{{change.reviewAt}}`; the picks and hours stay after a save and reload, and it is put back after.
    - **Release rule:** it lists the release roles, the hours box and `{{release.reviewAt}}`.

## Phase 271 — Time elapsed by changes in status, group and technician

The reference's Request Timespent Reports list "Time Elapsed by Changes in Status, Group and Technician" (Phase 247). That report did not open in its demo, so its columns here are ours, built from its name: the changes one by one, where Phase 247 built the totals.

- **The report** (`/reports/time-elapsed?view=changes&by=status|group|technician`, `timeChangesReport` in `src/lib/reports/time-elapsed-report.ts`):
  - **Where:** the report library's "Request time spent" lists the three, after the totals. The page's Report box switches between the totals and the changes, keeping the status, group or technician and the period.
  - **Rows:** for the requests raised in the period, each stay one by one, in time order: the value, From, To, the working time, and Changed by.
  - **First row:** the value the request was raised with; Changed by is who raised it, marked "(raised)".
  - **Other rows:** each begins with the change that set it, by the person who made it ("System" for the system's own).
  - **Last row:**
    - while the request is open, it reads "Still now";
    - on a completed request its closing status has no time ("—"), since the request's life ends there.
- **Same reading as the totals:**
  - the working hours of each request's site, with the life ending at completion;
  - group and technician times leave out time on hold;
  - the same periods, access rules and 500-request cap.

  Each value's rows therefore add up to its line in the totals report, time and number of times.
- **Who raised it:** read from the request's history. Where the history does not say, it is who created the request, else "—". The names come in one extra query, only for this report; the totals and on-hold reports read the history as before.
- **Fixed on the way:** the request's properties panel kept the values it was first drawn with. After Pick up or Assign on the page, its next Update put the old technician back and unassigned the request. After a change made on the page, the panel now starts again from the request's current values. Its own "Updated." message stays.
- **Not built:** a page someone else changed meanwhile still holds their old values. Its next Update can put them back, because the panel sends every field. Sending only the fields changed is a change of its own (built in Phase 272).
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** who made each change is carried from the history to the stays it began, never to the first stay; read without people, the stays are as before.
  - **An integration test on real requests with their history moved back in time:**
    - **A worked request,** its statuses in order:
      - Open, raised by Tech;
      - On Hold, by Second;
      - In Progress, by the system, still running;
      - each row's From and To.
    - **Its technicians and group** read the same way.
    - **A closed request:** its Closed row has no time, and its technician stops at the closing.
    - **Who raised it,** from who created it when the history does not say.
    - **The totals check:** for each of status, group and technician, each value's rows add up to the totals report's time and number of times.
  - **A browser test:**
    - **Setup:** a request picked up and moved to In Progress keeps its technician, and "Updated." stays shown.
    - **Status:** the library's "Time elapsed by changes in status" shows Open (raised by E2E Admin) and In Progress (still now).
    - **Technician:** switched to technician, it stays on the changes, with Unassigned then E2E Admin.
    - **Back:** the totals, and the request's link to its analysis.

## Phase 272 — The request page saves only the properties changed on it

A request page stays open while other people work on the request. Its properties panel and its Assign form sent every property they showed. So a page drawn before someone else's change put the old values back with its next save, even though the person had changed only something else: the status Updated on a stale page dropped a new priority, and Assign of a group unassigned a technician who had picked the request up meanwhile.

- **What the page sends** (`TrackChanges` and `RevealOnChange track` in `src/components/screens-client.tsx`, `src/lib/changed-fields.ts`):
  - **Changed fields only:** the panel and Assign name each field that now differs from the value the page drew it with, in hidden "changed" fields.
  - **Put back:** a field changed and then put back to its drawn value is no longer named.
  - **The marker:** the form also says it names its changes, so the save knows the rest were not touched.
- **What the save changes** (`quickPatch` in `src/lib/requests/quick-patch.ts`, used by the page's quick update):
  - **From such a form:** only the properties named among status, priority, group and technician; a property changed to none is cleared.
  - **The others** keep the values they have now, whoever set them.
  - **Comments** saved with nothing else changed are still kept in the history (Phase 269).
  - **Close and Cancel** in the action bar send only what they set, as before.
- **Assign:** its fields are also drawn again from the request's values after any change made on the page, as the panel's were in Phase 271.
- **Not built:**
  - **The same property changed in two places:** the later save wins, with no warning that it overwrote the other.
  - **The Edit page** still saves every field of the request (it asks before replacing changes made since it was opened, from Phase 273).
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:**
    - **A field against its drawn value:** a select, including one drawn with nothing chosen and one with several choices; a box; and text.
    - **The changed names:** read whether one name or several.
    - **The patch:** every property without the marker; Close's own fields; only the named properties with it; a cleared one is null; nothing changed sends nothing.
  - **An integration test on real requests,** each drawn before another person picks it up:
    - **The panel:** a priority saved from the stale page keeps the new technician. The same post with every property sent would unassign it.
    - **Assign** with only the group changed keeps the technician.
    - **A comment** with nothing changed is kept, and the technician stays.
  - **A browser test** with two tabs on one request:
    - **Priority:** the other tab sets High. The first tab, still showing the old priority, moves the status to In Progress, and High stays.
    - **Assign:** the other tab picks the request up. Assign on the first tab, still showing it unassigned, changes only the group, and E2E Admin stays the technician.
    - **Checked against the old code:** with the fix switched off, the test fails at the priority, put back to Medium.

## Phase 273 — The request's Edit page asks before replacing changes made since it was opened

The Edit page sends every field it shows. A page opened before someone else's change put the old values back when saved, with no word: picked up in another tab while the page was open, the request went back to unassigned. The page cannot tell which fields the person meant to change (form rules, the rich-text editor and the additional fields all write values), so it does not merge: it stops and asks. This is the usual check for two people editing at once.

- **What the page has seen** (`seenMark` in `src/lib/requests/edit-collisions.ts`):
  - **The mark:** the time of the request's newest history entry, read as the page is drawn and sent with the form.
  - **Not the record's own update time:** that moves on writes that change no field (seen flags, SLA stamps) and would ask for nothing.
  - **Read before the request:** a change landing in between counts as not seen, so the page only asks.
- **The check** (`updateRequest`'s `unseenSince` option, inside its transaction):
  - **Fields changed since:** those in history entries after the mark, each with its latest change. Entries that changed no field (a comment alone, a note) do not count.
  - **Refused:** when this save would change one of those fields. Only the fields the page sent count: the SLA's own dates and a business rule's settings do not.
  - **The message:** "This request was changed after you opened this page", then each field with what it was changed to, by whom and when, in the person's time zone ("Technician: changed to Rahul by Meera, 19 Nov 2026, 10:42 pm."). Nothing is saved.
  - **Saved as usual:** when the save changes only other fields, sends the values they now have, or nothing changed since.
  - **A stale page in practice:** it sends the old value of every field it shows, so almost any change made since to a field on the form stops the save. That is what the check is for.
  - **Your own changes from another tab** count like anyone's.
- **On the page** (`OverwriteBox` in `src/components/action-form.tsx`):
  - **A box above the message** lists the changes.
  - **"See it as it is now"** opens the request in a new tab.
  - **"Save anyway, replacing those changes with the values here"** saves the page's values on the next Save.
  - **What was typed** stays in the form throughout.
- **Not built:**
  - **A per-field merge** (keeping their change where the person left the field alone).
  - **The edit pages of the other modules** (problems, changes, releases, assets and the others) and the requester's own edit form in the portal. Problems, changes and releases were built in Phase 274.
  - **The properties panel** when both change the same field: the later Update still wins (Phase 272).
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:**
    - **The collisions:** only the fields this save changes, an additional field included.
    - **The lines:** each change worded, "to none" for a cleared one, and long values shortened.
    - **The mark:** read back from the form, nothing else accepted.
  - **An integration test on real requests,** each opened and then changed by someone else:
    - **Refused:** a save that would undo a technician change, and the system's priority change, names both. Nothing is saved, the subject included.
    - **Other fields:** a page that does not send the technician (the template hides it) saves, and the technician stays. So does one sending the technician the other person set.
    - **A comment alone** since then does not stop the save.
    - **Saved anyway:** without the mark, the page's values go back.
    - **Opened after the change:** saves as usual.
  - **A browser test:**
    - **The refusal:** a request is picked up in another tab while its Edit page is open with a new subject typed. Save is refused, naming the technician change by E2E Admin, the typed subject is still there, and the link opens a new tab.
    - **Save anyway:** ticking the box saves the new subject and the page's unassigned technician.
    - **Checked against the old code:** with the check switched off, the test fails at the refusal.
  - **Other browser tests:** those that save through the request's Edit page (and the portal's) still pass.

## Phase 274 — Problem, change and release edit pages ask before replacing changes made since they were opened

Their edit pages send every field they show, as the request's does, so the same stale page put another person's title, technician or additional field back with no word. The Phase 273 check now covers them.

- **One check for all four** (`src/lib/edit-collisions.ts`, moved from `src/lib/requests/`):
  - **The mark:** each edit page takes its mark from the record's history (`seenMark` with "Request", "Problem", "Change" or "Release") before reading the record.
  - **The refusal:** `collidingLines` compares the save's field changes with those made after the mark.
  - **Save anyway:** `seenOptions` reads the mark from the form, or nothing when the person ticked "Save anyway".
  - **The message** names the kind of record: "This problem was changed after you opened this page."
- **In each save** (`updateProblem`, `updateChange`, `updateRelease` take `unseenSince` and `zone`):
  - **Where:** the check runs inside the save's transaction, after the field changes are worked out and before anything is written.
  - **What counts:** the fields the page sent, the additional fields, the linked assets and CIs, and (changes and releases) the custom role holders. All of them come from the form.
  - **Undone with the refusal:** links and roles already synced at that point.
  - **Not counted:** the workflow a change type brings on its own during submission.
- **On the page:** each edit page puts the mark and the box (the same `OverwriteBox` as the request's) with its additional fields. The box therefore sits there, not by Save. Typed values stay, and files chosen for upload are kept too, as any refused save keeps them.
- **Not built:**
  - **A stale page without the right to assign:** ~~it is stopped by "You cannot change who …" before the check runs (requests, problems and changes), and Save anyway does not help it. Reloading does.~~ Built in Phase 334, releases too.
  - **The other modules' edit pages:** assets, CMDB, contracts, purchases, projects and the others (assets, CMDB, contracts and projects were built in Phase 275).
  - **The requester's portal edit form**, and a per-field merge.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:**
    - **Save anyway:** the mark is not read from a form whose person ticked it.
    - **The message:** names the record.
  - **An integration test, run for a problem, a change and a release:**
    - **Refused:** a save that would undo another person's title is refused, naming Title, by whom and when. Nothing is saved, the description included.
    - **Saved:** a save sending their title, an entry since then that changed no field, saving anyway (their title replaced), and a page opened after the change.
  - **An additional field:** a problem's field set since the page opened is not emptied again; the save is refused, naming it.
  - **A browser test, run for each of the three:**
    - **Refused:** a title saved in another tab stops this tab's save, naming the new title, and this tab's typed title stays.
    - **Save anyway:** saves this tab's title.
    - **Checked against the old code:** with the check switched off, all three fail at the refusal.
  - **Other browser tests:** those that save through these edit pages (problems, changes, releases and Phases 10, 11, 127, 128, 132, 139, 194 and 206) still pass.

## Phase 275 — Asset, CMDB, contract and project edit pages ask before replacing changes made since they were opened

These edit pages also send every field they show. Their history records field changes the same way, so the Phase 273-274 check covers them too.

- **The records:** `EditedRecord` gains "Asset", "Ci", "Contract" and "Project". `SeenOptions` (the mark and the zone) is the one type the saves take.
- **In each save:** `updateAsset`, `saveCi`, `saveContract` and `saveProject` take the options and refuse inside their transaction, before anything is written.
  - **Asset:** only the fields the page sent (and its additional fields) count. The state an asset takes on its own when its user changes does not.
  - **CI, contract and project:** everything they compare came from the page. A project's summed effort is kept as it is, so it never counts.
  - **The message:** "This asset (CI, contract, project) was changed after you opened this page."
- **On the page:** each edit page takes its mark before reading the record and puts the mark and the box with its additional fields, as in Phase 274. Only an edit is checked; adding a record is not.
- **Not built:**
  - **A stale page that may not hand the project to someone else:** ~~it is stopped by "Only the project manager can hand the project to someone else." before the check runs, as in Phase 274.~~ Built in Phase 334.
  - **The remaining edit forms:** purchase orders, solutions, milestones and tasks (purchase orders and milestones were built in Phase 276).
  - **The requester's portal edit form** (built in Phase 276), and a per-field merge.
- **No migration and no new setting.**
- **Tests:**
  - **An integration test, run for an asset, a CI, a contract and a project:**
    - **Refused:** a save that would undo another person's name (a project's title) is refused, naming it, by whom and when. Nothing is saved.
    - **Saved:** a save sending their name, an entry since then that changed no field, saving anyway (their name replaced), and a page opened after the change.
  - **A browser test, run for each of the four:**
    - **Refused:** a name saved in another tab stops this tab's save, naming the new name, and this tab's typed name stays.
    - **Save anyway:** saves this tab's name.
    - **Checked against the old code:** with the check switched off, all four fail at the refusal.
  - **Other browser tests:** those that save through these edit pages (assets, operations and Phases 11, 12, 38, 83, 112 and 147) still pass.

## Phase 276 — Milestone, purchase order and portal request edit forms ask before replacing changes made since they were opened

Three more forms send every field they show: a project milestone's edit form, a purchase order's, and the requester's own edit form in the portal. Milestones already recorded their field changes, so they take the check as it is. Purchase orders recorded only "Updated" with no fields, so they first learn to record their field changes. The portal form saves through the request's save, which has had the check since Phase 273, so only its page and its action change.

- **The records:** `EditedRecord` gains "ProjectMilestone" and "PurchaseOrder".
- **Milestones** (`write` and `saveMilestone` in `src/lib/projects/milestones.ts`):
  - **Where:** the check runs on what the page sent, before the project's rules fill in actual dates and hours, before Restrict changes to completed milestones, and before anything is written (moving or closing the milestone's tasks).
  - **Same fields as the history:** it compares the same fields the history records, so changes since the page opened match field for field.
  - **The form:** gains a slot for the mark and the box. Adding a milestone is not checked.
- **Purchase orders now record their field changes** (`savePurchase` in `src/lib/purchases/service.ts`, `src/lib/purchases/line-history.ts`):
  - **"Updated" lists the fields changed:** the order's header fields with the form's labels, its additional fields, and its lines as one field, "Lines", summed up as "2 × 27-inch monitor at 280.00; 1 × Cable at 5.00" (with the tax rate when there is one). When only details the summary leaves out changed, it says which: "… (changed: line 1 part number and cost centre)".
  - **Unchanged values record nothing:**
    - **Dates** compare by the day the form shows: Duplicate and older orders can carry a time of day the form drops.
    - **Amounts** are rounded once, half up as the database rounds, to the two places it keeps (1.005 becomes 1.01). What is written and what is compared are then the same.
    - **Line prices and tax rates** compare as stored.
    - **A save that changes nothing** writes "Updated" with no fields.
  - **Still as before:** saving a rejected order returns it to draft (the save always writes).
  - **The check** then runs as on the other records, before the lines are replaced. Adding an order is not checked.
- **The portal** (`src/app/portal/requests/[number]/edit/page.tsx`, `portalEdit`):
  - **The mark and the save:** the page takes its mark before reading the request, through the portal's own scope. The save passes it to the request's save.
  - **Only the requester's own fields:** the refusal can only name fields the requester view lets them change, because only those are sent. A technician's change to the technician, the priority or another field outside that view never stops the requester's save.
  - **Not the form rules' fill-ins:** the request's save now counts only the fields the page posted, taken before the form rules fill any in. On the portal, it counts only the additional fields the page posted. A rule that fills a field outside the requester view (one a technician emptied meanwhile) is the rule's doing, not the requester's, and no longer names that field to them.
- **Found in review, fixed:** the History tabs (records, requests and the portal) read any value starting like "2026-11-20T…" as a date. A title, note or subject such as "2026-11-20T10:00 call with the vendor" became an invalid date, and formatting it broke the whole tab. Purchase orders now write such text to their history. Only a whole, valid date and time is read as one now (`historyDate` in `src/lib/history-values.ts`); anything else stays text.
  - **The link** "See it as it is now" opens the request in the portal, not the console.
- **Not built:**
  - **Solutions:** their history records no field changes, and five saves write them: the edit (a revision or the published text), revision approval, Move and Share. Which text a page is compared with (the pending revision or the published one) is still to decide.
  - **Tasks** (request, problem, change, release and project tasks): no task save records field changes. Several task forms share one page, so one mark per page would not be reliable there.
  - **Portal answers:**
    - **Service answers:** a stale portal page still puts back a service answer a technician changed in the request's resources, because answers are compared after the check. (Built in Phase 328, with the console's Edit resources the other way.)
    - **Wording:** ~~the refusal names people and statuses as the console does ("by Meera"), not "You" or "Service desk".~~ Built in Phase 336.
  - **Milestones:** changes the project's rules make (auto-schedule moving its dates, auto-close closing it, hours added up from tasks) are not in the milestone's history, so a stale page can put those back without a word, as for projects. (Moved and closed: built in Phase 329. Added-up hours are not typed on the form while that rule is on.)
  - **Purchase orders:**
    - **One field for the lines:** any change to any line by one person stops a stale save from another, even on a different line.
    - **Order steps** (sent, approved, rejected, ordered) change no form field and do not stop a save. A page opened before the order moved past rejected is stopped by "Only draft or rejected orders can be changed."
    - **Older "Updated" entries** have no field list and never count.
    - **The base currency:** ~~an order whose stored currency has since become the base currency cannot be shown by the form as such. Its next save records "Currency: EUR → empty" though it stays the same currency.~~ Built in Phase 333.
    - **Day-only dates in the History:** ~~Required by and Expected by are recorded as UTC midnight and shown as a date and time in the viewer's zone, which reads as the day before west of UTC.~~ Built in Phase 332, for every record's day fields.
  - **Milestone dates:** ~~an actual end stamped with a time of day (by closing) is saved back as that day's midnight by any later form save, and recorded as a change.~~ Built in Phase 330.
  - **The portal's mark:** ~~it is the time of the request's latest history entry, so a requester could read in the page source when the request last changed, even by a step they do not see.~~ Built in Phase 331.
  - **A per-field merge.**
- **Known problem, not changed here:** the purchase order form offers 8 line rows. Saving an order with more lines (from replenishment or a duplicate) from its edit page drops lines 9 and after. The new "Lines" entry in the history now shows it. (Fixed in Phase 277.)
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:**
    - **The messages:** name the milestone and the purchase order.
    - **The lines:**
      - **Unchanged:** a stored 10.00 equals a posted 10, and an empty tax rate and empty ids equal stored zeros and nones.
      - **Changed:** swapped lines, and a changed quantity, price, part number, cost centre, GL code, tax rate, description or product.
      - **The summary** reads as above; identical lines give no change.
    - **Dates by day:** two times on the same UTC day are the same (the form draws and posts dates as UTC days).
    - **History values:** a whole date and time is read as a date; text that only begins like one, an invalid date and an empty value are not.
  - **Integration tests:**
    - **Milestones and purchase orders:** the five cases of Phase 275 (refused, other fields, an entry that changed no field, saving anyway, opened after the change).
    - **Milestones:**
      - **Closed elsewhere:** a milestone closed by someone else stops the stale page with this check, not with the completed-milestone rule, so the check runs first.
    - **Purchase orders:**
      - **Lines and additional fields:** another person's line change refuses a stale save, naming Lines; so does their change to an additional field.
      - **The history:** a save records only the field it changed; a stored time of day, a posted "10" price and an empty tax rate count as unchanged; a second identical save records no fields.
      - **Rejected:** a rejected order saved with the mark goes back to draft.
      - **Duplicated:** a duplicated order whose dates carry a time of day records nothing on its first unchanged save.
      - **Amounts:** 1.005 is written and recorded as 1.01, and typed again it records nothing.
    - **The portal:**
      - **Refused:** a technician's new subject stops the requester's stale save, naming Subject.
      - **Saved:** changes outside the requester view; a form rule filling in a field outside that view that a technician emptied meanwhile (this fails with the fill-in counted as sent); and saving anyway.
  - **A browser test:**
    - **Milestone and purchase order:** each refused after another tab saved a new title, keeping the typed title, then saved anyway.
    - **The portal:** a requester's portal edit refused after the technician saved a new subject, with the link staying in the portal, then saved anyway.
    - **The History:** an order whose notes begin like a date and time ("2026-11-20T10:00 call with the vendor") lists both changes as text. With the old date check the tab breaks and this fails.
    - **Checked against the old code:** with the check switched off, all three refusal tests fail at the refusal.
  - **A read-only review** of the whole change (three lenses, each serious finding put to two skeptics) found the History crash and the portal fill-in. Both are fixed above, with the smaller amount and Lines findings.
  - **Other browser tests:** those that save through these forms still pass (Phases 24, 28, 49, 82, 122, 126, 145, 147, 180, 194 and 266, operations and the portal, and Phases 273-275).

## Phase 277 — A purchase order form with a row for every line

Saving a purchase order replaces all its lines with the rows the form sent. The form drew eight rows and its action read eight, but an order can hold more: restocking raises one line per consumable, and Duplicate copies every line. Such an order lost every line after the eighth the first time anyone opened it and saved, even to change only its title.

- **The form** (`src/app/(console)/purchases/line-rows.tsx`, `src/lib/purchases/line-rows.ts`):
  - **Rows:** a new order starts with eight rows, as before. An order with more lines gets a row for each line and two empty rows after them (an order with seven or eight lines gets nine or ten rows).
  - **Add line** under the table adds one more row and puts the focus in its Product box. What is typed stays when a row is added and when a save is refused.
  - **At 100 rows** Add line is switched off and the form says "An order holds up to 100 lines." (announced to screen readers and tied to the button). The rows of an order already holding more are all drawn.
- **The save:**
  - **Every row posted:** the action reads the row numbers from the posted field names, so it takes as many rows as the page had, in order. Empty rows are still ignored.
  - **The most lines:** 100, as before; a save with more is refused with the same words, before any line is looked up.
  - **A page with too few rows** cannot delete lines: the action tells the save how many rows the page had, and when the order has more lines than that, the save is refused before anything is written: "This order has 12 lines and this page shows 8, so saving would delete the rest. Open the order again to change it." This covers a page opened before this change. Lines added by someone else since the page was opened are first named by the Phase 276 check ("Lines: changed to …"); "Save anyway" then replaces them knowingly and is not held to the row count. The form posts a marker (`lineRowsDrawn`) saying it drew a row for every line; a page without it (one drawn before this change) is held to the row count even when saved anyway, because its refusal may have named only other fields (found in review).
- **Restocking** more than 100 consumables of one vendor at once now says so in words ("An order holds up to 100 lines. Tick fewer consumables of one vendor at a time.") instead of showing an error page. Orders already started for other vendors in the same go stay as drafts.
- **Templates** (Setup > operations templates): a purchase order template holds up to 100 lines, as many as an order holds (it was eight, as many as the form had). The New order form shows them all.
- **The history's "Lines" entry:** the summary is cut short at 300 characters, so a long order's change could read the same before and after. The cut summary now ends with how many lines there are ("… (13 lines)"). When the summary still reads the same, the entry names the lines that changed out of sight ("(changed: line 12)", or "line 10 part number"), the first six and then "and 4 more".
- **Not built:**
  - **Large orders:** each row draws the full product, cost centre and GL code lists, so a 100-line order's form is heavy. A picker that loads on demand would be lighter.
  - **Add line** before the page has loaded its script does nothing; the two empty rows are there meanwhile.
  - **Removing a row** is done by clearing it; there is no remove button, and the rows cannot be reordered. (Remove came in Phase 320, Move up and down in Phase 325.)
  - **The lines are still one field** for the Phase 276 check: a change to any line by one person stops a stale save from another.
- **Found in the same sweep, not changed here:** a read-only search for other forms that draw only part of a list and then save the whole list from it found five that a skeptic could not refute. Each can delete stored rows when someone opens the form and saves without touching them:
  - **"Assets involved" and "CIs involved"** on problem, change and release edit forms: the pickers offer only what the editing person may see (at most 1000 each), so links someone else made outside that scope are removed on save (`src/lib/involved.ts`). (Fixed in Phase 278.)
  - **Technician group members** (Setup > Technician groups): only active technicians are drawn, so an inactive technician's membership is removed on save. (Fixed in Phase 279.)
  - **A technician's groups** (Setup > Users): only active groups are drawn, so membership of an inactive group is removed on save. (Fixed in Phase 279.)
  - **The priority matrix:** only active impacts and urgencies are drawn and the save deletes every cell first, so cells of an inactive impact or urgency are lost. (Fixed in Phase 280.)
  - **Service request answers:** only the template's current questions are drawn, so answers to a question since removed from the template are dropped when the request's answers are edited. (Fixed in Phase 281.)
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:**
    - **Rows:** eight for a new or short order; every line plus two for a longer one; never more than 100 added, and never fewer than the lines stored.
    - **Posted rows:** read from the field names in order, once each, leaving out anything that is not a line field (and numbers written with leading zeros, which the form never writes).
  - **A read-only review** (three lenses, two skeptics per finding) kept one finding, the "Save anyway" path from a page drawn before this change, fixed above with the marker; the leading-zero rows and the screen reader note came from findings the skeptics judged minor.
    - **Templates:** twelve lines are kept and read back whole; 100 is accepted and 101 refused.
    - **History:** a cut summary ends with the line count; a line added past the cut shows; a change past the cut is named by its line; many changes name six and count the rest.
  - **Integration tests:** an order raised with twelve lines keeps them in order; saved again from a page that showed them all it changes nothing (no "Lines" entry); changing only the title records only the title; a page with eight rows is refused and nothing is written; lines cleared on a full page are removed and recorded; lines added on empty rows are kept; lines someone added since the page was opened are asked about first and saving anyway puts the page's lines back; a duplicated twelve-line order copies and edits whole; 100 lines are kept and 101 refused, for a new order and an existing one.
  - **Browser tests:**
    - **Twelve lines made without the form** (as restocking makes them): renaming the order keeps all twelve. With the old eight-row form this fails: the order keeps eight.
    - **Add line:** a new order gets a ninth and tenth row and saves ten lines; its edit form shows the ten and two empty rows; renaming it records only the title; a page with rows for only eight of them is refused; clearing a line removes it and the history shows it.
    - **Kept on refusal:** an added row keeps what was typed when the save is refused for a missing title.
    - **The most lines:** Add line stops at 100 rows with the note.
  - **Other browser tests** that use the order form still pass (Phases 12, 24, 53, 58, 69, 82, 92, 180, 192, 195, 196, 225, 226, 266 and 276, and operations).

## Phase 278 — Involved assets and CIs the editor cannot see stay linked

The edit pages of problems, changes and releases offer "Assets involved" and "CIs involved" as lists to pick from, holding only what the editing person may see, and at most a thousand of each. Saving replaced the record's links with what was picked. So a link someone else made (from the record's Assets or CIs tab, or before the person's access narrowed) to an asset or CI outside the editor's view was never on the form, and the editor's next save, even one that only changed the title, removed it without a word. The same happened to a link beyond the first thousand choices. This was the first of the five forms named in Phase 277.

- **The save** (`syncAssets` in `src/lib/assets/links.ts`, `syncCis` in `src/lib/cmdb/links.ts`): the edit actions pass what the form could show the person (`involvedWithin` in `src/lib/involved.ts`: their view scope of assets and of CIs). A linked asset or CI outside it stays linked whatever the form sent; one inside it is unlinked when unticked, as before. A person who sees no assets or CIs unlinks none. The history's "Assets involved" and "CIs involved" entries now show what the record keeps, the unseen links included.
- **The choices** (`involvedOptions`): besides the first thousand of each, the edit page always offers every asset and CI the record already links that the person may see, sorted in with the rest. Copying a release does the same for the copied links.
- **Unchanged:** new records only add links; the record pages' Assets and CIs tabs link and unlink one at a time; an end-of-life CI stays only if it was linked already.
- **Not built:**
  - **The other four forms** named in Phase 277 (technician group members, a technician's groups, the priority matrix, service request answers). (Built in Phases 279–281.)
  - **The record's Assets and CIs tabs** still list only what the person may see, with no note that others are linked. (They did already say "N more linked … are outside your access"; the edit form says so from Phase 312.)
  - **Downtimes:** a change's or release's downtime has its own "CIs involved" among the change's CIs, not changed here. (Built in Phase 315.)
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests,** for problems, changes and releases alike: a person who sees only their own asset and CI saves what they were shown and the record keeps all four links, recording nothing; unticking their own unlinks only those and records what remains; a person who sees none unlinks nothing; one who sees everything unlinks what they untick; and, without the limit, the old behaviour unlinks the unseen ones. The edit page's choices hold the record's own links, sorted and once each.
  - **A browser test:** a technician who sees only their own asset and CI renames a problem linked to two of each; an administrator then still finds all four, and the technician's unticking of their own asset leaves the other. With the limit switched off it fails: the administrator finds one asset.
  - **Other browser tests** on these edit pages still pass (Phases 32, 194, 199 and 274, problems and changes).

## Phase 279 — Group memberships the forms do not list stay

A technician group's form (Setup > Technician groups) lists only active technicians as members to tick, and a technician's own form (Setup > Users) lists only active groups. Both saves replaced every membership with the boxes ticked. So a member switched off (or turned into a requester), or a membership of a group switched off, was lost the next time anyone saved either form, even to change only the description. The group's notify lists ("Technicians to notify") list only active technicians too, and dropped such a member from them as well. These were the second and third forms named in Phase 277.

- **The saves** (`src/lib/group-members.ts`):
  - **A group's form** (`saveGroupMembers`) replaces only the members it lists: the active technicians ticked are the members among them; members it does not list stay. Their places on the three notify lists stay too; the lists still hold only members.
  - **A technician's form** (`saveUserGroups`) replaces only the active groups; memberships of inactive groups stay. Saving a person as a requester still removes every membership, as before.
  - **The forms** take their lists from the same rules the saves use (`groupFormMember`, `userFormGroup`), so they cannot drift apart.
- **Not built:**
  - **The forms do not say** that unlisted members or groups exist; they show again when the person or group is switched back on. (The group's form names them, with Remove, from Phase 310; the technician's form from Phase 311.)
  - **The other two forms** named in Phase 277 (the priority matrix, service request answers).
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** a list saved from a form that drew only part of it holds what was ticked and the stored entries the form never drew; a drawn entry left unticked goes; each entry once.
  - **Integration tests:** a group keeps an inactive technician and a requester among its members while taking the technicians ticked, and unticking everything removes only the listed technicians; a new group starts with those ticked; a technician keeps an inactive group's membership while the active groups follow the ticks.
  - **A browser test:** saving a group with an inactive member keeps the member and their place on the notify list; saving E2E Tech's form keeps their inactive group; unticking the active group removes only it. With the old saves it fails at once: the inactive member is lost.
  - **Other browser tests** on these forms still pass (admin, requests, Phases 19, 59 and 252).

## Phase 280 — The priority matrix keeps the cells it does not show

The priority matrix (Setup > Priority matrix) draws a cell for each active impact and active urgency, offering the active priorities, and its save deleted every cell before writing back those posted. So the cells of an impact or urgency switched off were lost on the next save, and they were missing when it was switched back on. And a cell set to a priority since switched off showed as "—" (the list had no such choice) and was cleared on save, so requests with that impact and urgency silently lost their matrix priority. This was the fourth form named in Phase 277.

- **The save** (`savePriorityCells` in `src/lib/priority-matrix.ts`): changes only the cells the page posted. A chosen priority is set, an empty choice clears that cell, and cells the page did not post (an impact or urgency switched off) stay as they are. Cells naming an impact, urgency or priority that no longer exists are skipped. The audit entry counts the cells set and cleared.
- **The page:** a cell whose priority is switched off offers it, selected, as "Name (inactive)", until another is chosen. The description says impacts and urgencies switched off are not shown and their cells are kept.
- **Not built:** the matrix cannot show or edit the cells of an impact or urgency switched off; switch it on to change them.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** the posted cells are read from the cell fields (empty as none), leaving out anything that is not a whole cell field, and files.
  - **Integration tests:** a save keeps the three cells of an inactive impact or urgency while setting the one posted; an empty posted cell is cleared and only it; a cell's inactive priority posted back stays; cells naming a missing impact, urgency or priority are skipped.
  - **A browser test:** a cell of an inactive priority shows it, selected; an inactive impact has no row; saving keeps both cells; choosing an active priority replaces it while the hidden cell stays. With the old page it fails at the cell (shown as "—"); with the old save it fails at the hidden cell (deleted).
  - **Other browser tests** on requests still pass (requests, Phase 272).

## Phase 281 — Answers to questions taken off a service stay

A service request's answers are edited on two forms: the console's Resources (technicians) and the portal's edit form (the requester). Both ask the service's current questions, and both saves replaced every stored answer with those given. So an answer to a question since taken off the service, or re-added under a new id, was lost the next time anyone saved either form, and the portal's save recorded it as removed. The request's details show every stored answer, so the loss was visible only afterwards. This was the last of the five forms named in Phase 277.

- **The saves** (`withUnaskedAnswers` in `src/lib/requests/catalog.ts`, used by `updateResources` and `portalEdit`): the answers given to the questions asked replace those questions' answers; stored answers to questions no longer asked stay, after them. An answer to a question still asked and left empty is removed, as before. Stored values that are not answers, and repeats, are left out.
- **Unchanged:** a new request stores the answers to its questions; changed answers still restart the service's approvals when that setting is on (the kept answers are not counted as changes).
- **Not built:** the forms cannot change an answer to a question no longer asked; put the question back on the service to change it.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** the answers to save keep those to questions no longer asked, after the answers given; an answer still asked and left empty goes; odd stored values and repeats are left out.
  - **Integration tests:** saving the Resources keeps the removed question's answer while changing and clearing others, and records nothing for it; a portal edit (as its action builds the answers) keeps it with only the changed answer recorded; without keeping, the answer is lost and recorded as removed.
  - **A browser test:** a request answered "Cost centre" before that question was taken off its service keeps the answer after a technician changes the model in Resources. With the old save it fails: the answer is gone from the details.
  - **Other browser tests** on answers and the portal still pass (Phases 62, 126 and 276, and the portal).

## Phase 282 — Downtime changes and schedule assets the form does not list stay

Two more forms from the Phase 277 search (among those it had not yet confirmed) drew only part of a list and saved the whole of it.

- **A release downtime's "Associated changes"** (Planning > Downtime): the form lists the release's changes the person may see that are not in the trash, and saving replaced the associations with those ticked. A change outside the person's view, or one moved to the trash, was dropped by their next save, even one that only moved the time. The save (`saveReleaseDowntime` in `src/lib/releases/downtimes.ts`) now takes what the form could show (`changesWithin`, the person's change view scope) and keeps every associated change outside it; the ones it lists follow the ticks, as before.
- **A maintenance schedule's assets:** the form lists at most 500 assets, and the schedule's own were among them only when they fell within those 500 by tag; past them, an asset had no choice and the next save dropped it. The choices (`loadMaintenanceOptions`) now hold the first 500 the person may see and every one of the schedule's own (in the trash excepted), sorted together.
- **Not built:** the downtime form does not say that associated changes outside the person's view exist (built in Phase 313). A trashed asset still leaves a schedule on its next save, as before (the save refuses assets that no longer exist).
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests:** a person who sees only their own change saves a downtime associated with two and both stay; unticking theirs removes only it; a change in the trash stays; someone who sees every change removes what they untick; without the limit, the change not listed is dropped (the old behaviour). A schedule's own asset whose tag sorts after 500 others is offered only when it is the schedule's.
  - **No new browser test:** the pages are unchanged; the existing browser tests on release downtimes and maintenance pass (Phases 70, 71, 132, 152, 154, 155, 158, 207, 255, 267 and 268, and operations).

## Phase 283 — User group members and approval level approvers the form does not list stay

Two more forms from the Phase 277 search dropped people who had been switched off.

- **A user group's members** (Setup > User groups): the form lists active people only, and saving replaced the members with those picked, so a member switched off since was dropped by the next save. The save (`saveUserGroupMembers` in `src/lib/group-members.ts`) now keeps members the form does not list.
- **A purchase approval level's approvers** (Setup > Purchase approval levels): the form lists active technicians whose role may approve purchases, and saving replaced the approvers with those ticked. An approver switched off since, or whose role no longer approves purchases, was dropped. When that was the level's only approver, the level was left with nobody named, which means anyone who may approve purchases decides it: a save that only renamed the level widened who may approve. The save (`levelApproversAfterSave`) now keeps approvers the form does not list. An order needing such a level is then refused on sending (nobody can approve it), as before for a named approver who cannot. The form names the approvers it does not list: "Also named, but switched off or no longer able to approve purchases (kept when you save): …".
- **The forms** take their lists from the same rules the saves use (`userGroupFormMember`, `levelFormApprover`).
- **Not built:** removing an approver or member the form does not list means switching them back on first (or editing their role). (Phase 310 adds a Remove box beside each.)
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests:** a user group keeps an inactive member while taking those picked, and unpicking everyone leaves only them; a level keeps an approver switched off and one whose role no longer approves, never becomes empty because its only approver was switched off, and takes only active technicians from what was ticked.
  - **A browser test:** a level whose only approver is switched off names them on its form and keeps them when renamed; a user group keeps its inactive member when saved. With the old saves it fails at the level: its approvers are emptied.
  - **Other browser tests** on these pages still pass (admin, Phases 53, 69 and 279).

## Phase 284 — Settings keep choices switched off after they were made

Four settings lists offered only active choices, and saving them replaced the stored list with the boxes ticked. A choice switched off after it was made had no box, so the next save of the page dropped it, even one that changed something else.

- **Request settings > Closure:** "Archive requests in these statuses" (active completed statuses) and "Never archive requests from these templates" (active templates). With no status ticked every completed status is archived, so dropping the only status ticked widened archiving to all of them.
- **Request settings:** the on-hold statuses a requester's reply moves a request on from (none ticked: any of them), the same way.
- **Triggers:** "Run these actions" listed active custom actions only.
- **Organization roles:** "Who holds it" offered the first 2000 active people; a holder switched off, or past them, showed as "— Nobody —" and was removed when the holders were saved.
- **The fix** (`listedOrChosen` and `choiceLabel` in `src/lib/kept-choices.ts`): each list also holds the choices already made, ticked, and marked "(inactive)" when switched off, so they stay until someone unticks them. A role's holder is offered for their scope and kept when posted back; a new holder must still be active. A trigger still runs only its active actions, as before.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** the choices already made are added to what is listed (nothing added when none is chosen); a switched-off choice is labelled so.
  - **A browser test:** a trigger lists its inactive action ticked and keeps it on save; the archive settings list the inactive status archived, ticked, and keep it (the closure setting is put back afterwards); a role's inactive holder is offered, marked, and kept. With the old forms it fails at the first: the inactive action is not listed.
  - **Other browser tests** on these pages still pass (Phases 21, 29, 34, 68, 75, 76, 80, 89, 90, 250 and 251).

## Phase 285 — Additional field values whose option was removed stay

A single or multiple choice additional field (on requests and on every record that has them) offers its options now. An option removed from the field after a record chose it had no choice on the record's form, so the form showed "Choose…" and the next save (even one that changed only the title) cleared the value; a value posted back was refused as "Choose from the list."

- **The forms** (`CustomFieldInput`, `removedChoices` in `src/lib/requests/custom-fields.ts`): the record's values the field no longer offers are listed after the options, marked "(removed)", and selected.
- **The saves** (`applyCustomValues`, `acceptedKeys`): a choice field accepts its options and the values the record already holds, so a removed value posted back stays. Nothing new outside the options can be chosen: a removed value the record does not hold is still refused. Choosing another option, or none, replaces it as before.
- **Not built:** fields edited in the request list's spot edit and the side panel's properties use the same inputs and saves, but were not checked separately.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** a removed value posted back is kept (single and multiple choice); another value outside the options, or a removed one the record does not hold, is refused; picking an offered option replaces it; the removed values a record holds are named.
  - **Integration tests:** a problem keeps its removed values when its form posts them back with a new title; choosing others replaces them, after which the removed value can no longer be chosen.
  - **A browser test:** a problem's edit form shows its removed value, selected and marked, and keeps it when only the title changes. With the old code it fails: the field shows "Choose…".
  - **Other browser tests** on additional fields still pass (Phases 8, 12, 33, 84, 94, 107, 114, 117, 124, 215, 216, 222, 224 and 264, and the gaps tests).

## Phase 286 — A request template keeps choices switched off since they were made

A request template's form offered its service category, its portal visibility sites and its approval stages' people and organization roles from active choices only (the people from the first thousand).

- **What was lost:**
  - **Service category:** a category switched off after it was chosen showed as "— None —" and was cleared on the next save, taking the service off its place in the portal catalog.
  - **Portal sites:** a site switched off after it was chosen was dropped. With no portal choice left, everyone may use the template, so the save widened who could request the service.
  - **Approvers:** a stage's person (switched off, or past the first thousand) or organization role (switched off) was not shown. It stayed only while nobody touched that stage; editing the stage dropped it.
- **The fix** (`listedOrChosen`, `choiceLabel` from Phase 284): the page lists the choices the template already holds besides the active ones, marked "(inactive)" when switched off, and selected, so the save keeps them until someone changes them.
- **Not built:** the template's lists of user groups and departments already offered every one; its additional fields' per-template settings still list only active fields (switching a field off keeps its stored settings, but saving the template drops them). (Fixed in Phase 287.)
- **No migration and no new setting.**
- **Tests:**
  - **A browser test:** a service template whose category, portal site and stage approver were switched off shows each, marked and selected, and keeps all three when saved. With the old page it fails at the category ("— None —").
  - **Other browser tests** on templates and the portal still pass (Phases 17, 21, 61, 101, 102, 105, 113, 114, 116, 117, 120 and 122, and the portal).

## Phase 287 — A template keeps the settings and places of additional fields switched off

A request template's page lists only active additional fields: in the field settings (hidden, mandatory) and in the form layout and requester view designers. Saving rebuilt the settings and both layouts from what the page listed, so a field switched off lost its per-template setting and its own place in the layouts. Switched back on, it came back optional and in the block of additional fields.

- **The save** (`withUnlistedFieldConfig` and `withUnlistedPlacements` in `src/lib/requests/template-kept.ts`): the stored settings of additional fields the page did not list are kept beside those posted, and their places in each layout are put back in the same section and column, at the same position where it can be (sections the posted layout lacks are added, untitled). A layout saved as the standard form keeps them on top of the standard form. "Reset" on a layout still resets it entirely.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** stored settings of unlisted fields are kept and listed ones follow what was posted; unlisted placements go back to their section and column, sections are added where missing, the standard form is built on when the page asked for it, nothing changes when every field is listed, and no field is placed twice.
  - **A browser test:** a template that made a field (switched off since) mandatory and placed it on its own keeps both when saved. With the old save it fails: the setting is gone.
  - **Other browser tests** on templates and their layouts still pass (Phases 61, 101, 102, 105, 113, 114, 116, 117, 120, 122 and 286, and the gaps tests).
- **The full browser run** for Phases 235–287 (production build, 555 tests): 549 passed and 2 skipped. The three dev-only tests failed there as they always do (Phase 159's two local mail server tests and Phase 166's backup row) and passed on the dev server. One real failure: Phase 23's report library test looked for the "Time spent" folder heading by a loose name, which since Phase 247 also matches "Request time spent". The test now matches it exactly, and passes.

## Phase 288 — Announcements, contracts and notification rules keep choices switched off since

Three more forms offered only active choices, and lost or refused those made before they were switched off.

- **An announcement's "Share with" technician groups** listed active groups only. An announcement shared only with a group switched off since showed nothing ticked and could not be saved ("Pick who to share it with."); one shared with others as well lost that group. `shareOptions` now also lists the groups the announcement is shared with, marked "(inactive)".
- **A contract's type, vendor and "Also remind"** listed active ones only, so a contract whose vendor or type was switched off had it cleared by its next save, and an inactive technician to remind was dropped. The edit page lists the contract's own, marked.
- **A notification rule's technicians and roles** listed the first 500 active technicians and active change or release roles, and its save accepted only active ones. A technician picked earlier (switched off since, or past the first 500 as more were added) or a role switched off was dropped. The page lists the rule's own picks, marked, and the save accepts a pick the rule already holds; new picks must still be active. (Nobody picked still means nobody is told.)
- **Seen while testing:** the announcement page loads its message editor slowly, and a Save pressed before the page's script has started does nothing; the browser test repeats it. Other pages with the editor behave the same.
- **Not checked:** other record edit pages may offer active lookups only in the same way (categories, sites and the like); they were not reviewed here.
- **No migration and no new setting.**
- **Tests:**
  - **A browser test:** an announcement shared only with an inactive group, a contract with an inactive type, vendor and person to remind, and the "Approvers missing from organisation roles" rule picking an inactive technician each show their choice, marked, and keep it when saved (the rule is put back afterwards). With the old code it fails at the first: the group is not listed.
  - **Other browser tests** on announcements, contracts and notification rules still pass (Phases 32, 43, 46, 47, 48, 52, 53, 57, 63 and 275, and operations); Phase 53's purchase request test failed once there and passed on retry and alone.

## Phase 289 — Rules whose conditions no longer read

A rule's conditions are stored as one list and read back as a whole. When one condition no longer passed the rules for conditions (a comparison the rules have since tightened, such as "greater than" on text, or a field taken out), the whole list was treated as having no conditions.

- **SLAs and triggers matched every request.** An SLA with such a condition matched every new request, so if it came first by order it took them all; a trigger with one ran its actions on every request. Both now match nothing until the rule is saved again with conditions that read. A rule that really has no conditions still matches everything, as before.
- **The editor opened empty.** The business rule, form rule, SLA and trigger pages showed no conditions at all for such a rule, so saving it, even only to rename it, kept none and made it match every request. The editor now reads the conditions one by one: it shows those that read, and a warning above it lists the others in words ("subject gt abc") and says that saving keeps only the conditions shown. A stored list that cannot be read at all still opens with no conditions and no warning, as before.
- **Not changed:** business rules and form rules were already matching nothing for an unreadable list; only their editors change.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** the editor gets the conditions that read and a description of each of the others (a wrong operator, a removed field, a value that is not a condition at all); a stored rule that does not read never matches, and one with no conditions always does.
  - **An integration test:** an SLA first by order whose only condition no longer reads does not take a request; the next SLA does. With the old code the unreadable SLA takes it.
  - **A browser test:** a trigger with one readable and one unreadable condition shows the warning naming "subject gt abc" and the readable condition, and saving keeps only the readable one. With the old page it fails: there is no warning.
  - **Other browser tests** on the rule editors still pass (Phases 8, 20, 29, 34, 74, 95 and 284, gaps and requests).

## Phase 290 — An SLA keeps its site and escalation technicians switched off since

The SLA page offered active sites and active technicians only, and its save stores what the form sends.

- **The site** of an SLA switched off after it was chosen showed "— All sites —", so the next save, even only to change a target, cleared it and the SLA applied to requests from every site. The page now lists the SLA's own site, marked "(inactive)".
- **"Also notify" and "Reassign to"** on each escalation listed active technicians only, so a technician switched off since was dropped from "Also notify" and "Reassign to" fell back to "Do not reassign". The page now lists the technicians the escalations already name, marked; new picks still come from active technicians.
- **Not changed:** what an escalation does with a technician switched off (it still notifies and reassigns as stored). The condition editor still hides values switched off since (they are kept unless that condition's values are changed); that is a later phase.
- **No migration and no new setting.**
- **Tests:**
  - **A browser test:** an SLA for an inactive site whose first resolution escalation notifies and reassigns to an inactive technician shows all three, marked, and keeps them when saved. With the old page it fails: the site shows "— All sites —".
  - **Other browser tests** on SLAs still pass (Phases 14, 23, 47, 75, 91, 110 and 213).

## Phase 291 — Conditions show values switched off or removed since

The condition editor offered active values only (statuses, priorities, categories, groups, technicians, sites, templates and the other lists). A condition naming a value switched off since showed nothing picked in its box. The value was still saved as long as nobody touched that box, but picking anything there replaced the whole selection and dropped it without a word.

- **Values switched off** are now added at the end of their list, marked "(inactive)", and shown picked. New picks can still be any value in the list.
- **Values since removed** (a record deleted, or an additional field's choice taken out) are listed as "A removed value" (an additional field shows its old choice, marked "(removed)"), picked, so they can be seen and unpicked.
- **Where:** every page with the condition editor that keeps conditions: business rules, form rules (requests and the other modules), SLAs, triggers, auto-assign exclusions, the junk notification filter, the archive exclusions in request settings and a timer action's "abort when". The request list's own search keeps active values only.
- **Not changed:** a custom action's other settings (task and checklist templates, users, other actions) still offer active ones only; not reviewed here.
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests:** the values a condition names that its list does not offer are found per list (text and additional fields left alone); they are added, marked, at the end, and lists nobody needs are passed through.
  - **A browser test:** a trigger whose condition picks an inactive category and a value since removed shows both picked; picking one more category keeps both, and the save stores all three. With the old editor it fails: neither is shown picked.
  - **Other browser tests** on the pages above still pass.

## Phase 292 — A custom action shows and keeps choices switched off since

A custom action's settings editor offered active choices only. The settings are kept in the page as they were stored, so an untouched save kept a choice switched off since, but the page showed nothing picked for it, and picking anything in the same box dropped it without a word.

- **Choices kept:** an approval's approvers, a task's template, group and owner, a checklist's template, a timer's "when the timer ends" and "when the timer is aborted" actions, and the values a field update sets. Each is now listed, marked "(inactive)", and shown picked; new picks still come from active ones.
- **Choices removed since** (the record deleted) are listed as "A removed value", picked, so they can be seen and unpicked.
- **Not changed:** what a custom action does with a choice switched off (it still uses what is stored). The business rule page's own site and actions are a later phase.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** the choices a stored action names are found per kind (task, checklist, approval, timer, field update grouped by the list each value comes from); odd settings name nothing; every settable field has a list.
  - **An integration test:** an action's own group and status switched off since are added to the editor's lists, marked; listed values are not repeated and removed ones are left to the editor.
  - **A browser test:** an approval with an inactive and a removed approver shows both picked and keeps them when another is picked; a task with an inactive template and group and a timer whose follow-up action is inactive show and keep them. With the old editor it fails: neither approver is shown picked.
  - **Other browser tests** on custom actions, business rules and triggers still pass (Phases 8, 29, 74, 95, 161, 246, 284, 289 and 291). Two of them failed once on a freshly started development server (pages still compiling) and passed when run again.

## Phase 293 — Rules, triggers, groups and people keep their site and choices switched off since

Four more pages offered active choices only, and their saves store what the form sends.

- **A business rule's and a trigger's site** switched off after it was chosen showed "— All sites —", so the next save, even only to rename it, cleared it, and the rule or trigger then ran on requests from every site.
- **A technician group's site** showed "— All sites —" the same way and was cleared by the next save.
- **A person's site and "Reports to"** showed "— None —" when switched off, and the next save cleared them. An inactive manager is not asked for manager approvals meanwhile (as before); keeping the link means approvals reach them again once switched back on, and the person stays among their reportees.
- **A business rule's actions** ("Set … to …" and "Run custom actions") listed active values and custom actions only. They are kept in the page as stored, but showed nothing chosen, and picking in the custom actions box dropped the old one.
- Each page now lists its own choices, marked "(inactive)", and keeps them; new picks still come from active ones. A value or custom action since removed shows as "A removed value".
- **Not changed:** a business rule whose stored actions no longer read opens with no actions and cannot be saved until one is added (it is not saved emptied); reading them one by one is a later phase.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** the custom actions and values a rule's actions name are found per list, one action at a time; actions that do not read are skipped.
  - **A browser test:** a business rule, trigger and technician group for an inactive site, the rule setting an inactive status and running an inactive custom action, and a requester at that site reporting to an inactive manager each show their choices, marked, and keep them when saved. With the old pages it fails at the first: the rule's site shows "— All sites —".
  - **Other browser tests** on these pages still pass.

## Phase 294 — Rule editors keep the actions that read

A rule's actions are stored as one list, like its conditions (Phase 289), and an action can stop reading when the rules for actions change (a field taken out, a value left empty).

- **Business rules** read their actions all or nothing. A rule with one action that no longer reads did not run (still the case) and its editor opened with no actions. A save then needed an action added, and replaced all the stored ones with it. The editor now reads the actions one by one: it shows those that read, and a warning above it lists the others in words ("set removedField x") and says the rule does not run until it is saved again.
- **Form rules** gave the editor no actions at all when the rule's conditions did not all read, so it showed its starting "Show" action instead, and a save (even only to rename the rule) replaced the rule's actions with that one. Actions that did not read were also dropped without a word. The editor now reads the actions one by one whatever the conditions, warns about those that do not read ("left out when the rule runs"), and no longer adds its starting action to a rule that has stored actions.
- **Saving keeps only the actions shown**, as the warning says.
- **Not changed:** when a rule runs: a business rule with an unreadable action is skipped, and a form rule applies the actions that read.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** a business rule's and a form rule's actions are read one by one; those that do not read are described; a form rule's actions are read even when its conditions are not; the description of a stored item.
  - **A browser test:** a form rule with an unreadable condition and action shows its readable "Hide" action, not the starting "Show", and names the other; a business rule shows its readable abort action and names the other; saving keeps the readable ones. With the old pages it fails: there is no warning.
  - **Other browser tests** on business rules and form rules still pass.

## Phase 295 — Every select keeps a stored choice its list no longer offers

Most forms offer only active choices (types, priorities, sites, vendors, life cycles, people...). When a record's choice was switched off after it was made, a browser showed the select's placeholder, or its first option when it has none, and posted that, so the next save, even only to rename the record, cleared it or quietly changed it. Phases 284 to 293 fixed this page by page; this phase fixes it in the select all forms share.

- **The select** now lists such a value after its options as "Current choice (not in this list)", chosen, so a save keeps it until someone picks another. The label is neutral because a list can also be narrowed for other reasons (a group's technicians, what a person may pick). Pages that name their choices (Phases 284–293) still show the name and "(inactive)".
- **Lists that follow another field** (sub category after category, item after sub category, technician after group, on the request, problem, change and release forms) keep the stored choice only while that field is unchanged; once it changes, the old choice no longer belongs and is not offered.
- **Saves that refused a held choice** now accept the one the record already has, while a new pick must still be active: a change template's workflow, the Delegation settings' organization role, a solution topic's owner, a change's and a CI's downtime type. **A project's type**, which the save quietly dropped when switched off, is kept the same way.
- **Examples:** a department's site and head, a problem template's life cycle (cleared, it let the template's problems make any status change), a project's type, a licence's vendor, a CI's type, a work template's task type and priority, an announcement's type.
- **The request edit page** already saved only the fields changed on it (Phase 272), so its untouched choices were kept; it now shows them instead of a placeholder.
- **A default is not a stored choice:** a new site's time zone starts from the server's, which may not be in the list; only a site's own stored time zone is kept that way, so a new site still starts from a listed one.
- **Not changed:** plain selects that do not use the shared one: purchase order lines (product, cost centre, GL code), the project tasks and members panels, task layouts and roles, and the filters of lists, logs and reports (a stale filter in the address now shows as its current choice where the shared select is used).
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** the select lists a stored value it does not offer, chosen, with or without a placeholder and when controlled; it adds nothing for a listed or empty value, several choices or when told not to.
  - **An integration test:** a CI downtime keeps its type switched off since when saved again, and a new downtime cannot pick it. With the old save it fails: the downtime's own type is refused.
  - **A browser test:** a problem template's inactive life cycle, a department's inactive site and head and a project's inactive type show as the current choice and are kept when saved. With the old select it fails at the first: the life cycle shows "None (any status change)".
  - **Checked afterwards (Phase 296):** of the plain selects named under "Not changed", purchase order lines already listed their own cost centre and GL code, and role scopes, task layout sections and the project panels' new-entry choices are fixed lists or defaults; only the change and release status forms needed a fix.
  - **The full browser suite** on a production build: 556 passed. Besides the three development-only checks (they pass on the development server), it caught the new site's time zone (fixed above; its test passes) and once failed Phase 137's change approval test, which passed alone, after every spec before it on the same build, and on the development server.

## Phase 296 — A change's and release's status form keeps their own status

The stage band of a change and of a release has a "Status in <stage>" form (a status and a comment) listing the stage's active statuses that people may pick. A record on a status the list no longer offered (switched off since, or a status the system sets) showed the first listed one instead, so "Update status", to add a comment, say, moved the record to that status without anyone choosing it.

- **The form** now lists the record's own status, marked "(current)", chosen.
- **The save** takes the record's own status as no change (as before for a listed one); a status switched off since, or set by the system, can still not be picked anew.
- **No migration and no new setting.**
- **Tests:**
  - **An integration test:** a change and a release on a status switched off since keep it when it is sent back, and another status switched off is refused. With the old saves the record's own status is refused.
  - **A browser test:** a change on a status switched off since shows it as current, and "Update status" with a comment keeps it. With the old page it fails: the first status, "Requested", is shown.
  - **Other browser tests** on the change and release stage bands still pass.
  - **Test hardened:** Phase 42's reminder test ticked the new reminder's row while the "New reminder" panel (left open to show "Reminder set.") was still over it; with few reminders listed the panel covers the row and the tick never lands. It passed before only when other reminders pushed the row lower. The test now closes the panel first; the page is unchanged.

## Phase 297 — A change window keeps its change types switched off since

A freeze or maintenance window can be limited to some change types; ticking none means it applies to every change. The page listed active change types only, so a window limited to a type switched off since showed nothing ticked, and its next save (even only to move its dates) stored no types: the window then froze or opened every change.

- **The page** now lists the window's own change types, marked "(inactive)", ticked; new ones still come from the active types. The save already stored what was ticked.
- **Checked in the same sweep, no change needed:** every other page with several choices either already keeps the ones it holds (Phases 278–294), lists every choice whether switched off or not (life cycle and response template groups, solution groups, contract sites, a CAB's own members, product types), or only adds new entries (report schedules, task templates, mentions). Single choices from lists capped at a number of people (change and release owners, topic owners) are covered by Phase 295's select.
- **No migration and no new setting.**
- **Tests:**
  - **A browser test:** a window limited to an inactive change type shows it ticked, marked, and keeps it when saved. With the old page it fails: the type is not listed.
  - **Other browser tests** on change windows still pass (Phases 142 and 268, and changes).

## Phase 298 — Automation sets only values still switched on

Phases 284–297 kept the choices people made on forms after those choices were switched off. That leaves what automation then does with them. Automation set request fields from what was stored when it was set up, so a request could be handed to a technician who has left, put in a group or status no longer used, or sent for an approval nobody active could decide.

- **Business rules** ("Set … to …") set only values still switched on; a technician must be an active technician. The others are left out, as the rules' emails already leave out people switched off.
- **A category's default group and technician** fill a new request only while switched on.
- **An SLA escalation's "Reassign to"** reassigns only to an active technician; its notices already went only to people switched on.
- **Custom actions:** a field update sets only values still switched on, and fails with "Nothing set: … switched off since." in the request's history when none is left; a task's owner or group switched off is left empty (the task is added unassigned); an approval goes to the active approvers only, and fails with "None of the approvers is active." when none is left, instead of holding the request for an approval nobody can give.
- **People choosing on forms** are not affected (their lists offer active values, Phase 295 keeps a record's own).
- **Not changed:** auto-assignment and leave moves already pick among active technicians; a request already assigned to someone switched off keeps them until someone reassigns it.
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests:** values switched off, a requester as technician and approvers switched off are left out; a business rule and a category default do not assign a technician switched off (the default does once switched on); a custom action's field update, task owner and approval leave out a technician and approver switched off, fail visibly when nothing is left, and send the approval to the active approver only. With the old code the request is assigned to the technician switched off and all three actions run.
  - **Other browser tests** on business rules, triggers, custom actions and SLAs still pass (15 specs). On a freshly started development server six of them timed out on ordinary fills and clicks; all of them pass on a production build of this phase.

## Phase 299 — Scheduled and duplicated requests start only with values still switched on

Two more places raise a request from stored values, as Phase 298 found for rules and custom actions.

- **Maintenance schedules** raised their request or change with the technician, group, priority, change type and request fields saved on the schedule, so a weekly schedule kept assigning to someone who had left, or raising changes of a type no longer used. The request or change now gets only values still switched on; a technician switched off is left out, so the record goes to the group or to auto-assign. A **task** schedule still fails its run for an owner switched off, so the schedule shows "Failed" until it is given an active owner (Phase 152), since a task needs an owner.
- **Duplicating a request** copied its group, site, priority, impact, urgency, level, request type and category as they were; the copy now starts only with those still switched on (its rules and defaults fill in the rest). The technician was never copied.
- **Checked, no change needed:** a contract's renewal request already skips an owner switched off; commands in a request raised by email already name only active technicians and categories.
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests:** a request schedule and a change schedule whose technician, priority and change type were switched off raise records without them, while a task schedule's run still fails; a duplicated request leaves out a category switched off and the original keeps it. With the old code the request goes to the technician switched off and the copy keeps the category.
  - **Other browser tests** on maintenance schedules and request duplication still pass.

## Phase 300 — A person's page shows what is still with them

Switching a technician off leaves their open requests, tasks and approvals where they are, and the setup that names them as it is; since Phases 298 and 299 automation silently skips them. Nothing showed what was left to hand on.

- **Setup > Users, a person's page** now has a "Still with this person" panel, shown when anything is still tied to them (and, for someone switched off, also when nothing is, to say so):
  - **Open work:** open requests assigned to them (linked to the request list's Open view filtered to them), open request tasks they own, open problems assigned, open changes they own or manage, open releases they manage or engineer, and approvals of requests, problems, changes and releases waiting on them (theirs and not delegated, or delegated to them). Requesters, who can be manager approvers, see the approvals line only.
  - **Named in setup:** SLA escalations that notify or reassign to them, business rules that set them as technician, custom actions that name them (approvers, task owner, a field update), categories with them as default technician, maintenance schedules (as technician or a task's owner), and organization roles they hold, each linked to its page.
- **Once they are switched off** the panel says so and that automation no longer gives them work, but what is listed stays with them until handed on.
- **Not built:** a one-step "hand on their open requests" (the reference's behaviour when a technician is switched off or deleted was not checked; to be built to match it). (Phase 301 builds it as the reference does: switching off leaves the work in place, and "Change to requester" unassigns their unfinished requests, problems and changes.) CAB membership and votes, and purchase order approvals, are not listed (CAB membership and purchase approvals came in Phase 308). The counts other than open requests are not linked, as their lists have no filter by person yet (Phase 302 links the problem, change and release counts; Phase 314 lists the tasks and approvals).
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests:** a technician switched off with an open and a closed request, a task, an approval, an SLA escalation, a business rule, a custom action, a category default and an organization role gets the right counts and links (the closed request and an unrelated action left out); a requester gets the approvals line only, and someone with nothing gets nothing.
  - **A browser test:** a technician switched off with an open request and an escalation shows both, and the count's link opens the request list showing that request. With the old page it fails: there is no panel.
  - **Other browser tests** on the user pages still pass.

## Phase 301 — Change a technician to a requester

Phase 300 left a one-step hand-on of a technician's work to be built as the reference does it. The reference's documentation (its Cloud and on-premises admin FAQs) describes it: switching off a technician's login leaves their work where it is, while deleting a technician or changing them to a requester keeps their closed requests, problems and changes assigned to them as a record and moves those in any other status, resolved included, to unassigned. People here are not deleted (their history stays), so the change to a requester is built.

- **A technician's page** in Setup > Users has "Change to requester" (not on one's own page). After a confirmation that names what happens, in one step:
  - their **requests** not closed or canceled (open, in progress, on hold and resolved) become unassigned; closed and canceled ones stay theirs;
  - their **problems** not closed or cancelled become unassigned;
  - the **changes** they own that are not completed or canceled lose their owner;
  - they **leave their technician groups**, their roles become the **Requester** role, and any purchase approval limit is cleared;
  - each record's history says the technician was removed, with the reason "Technician changed to requester".
- **The page** then shows how many requests, problems and changes became unassigned.
- **As in the reference it is one bulk step:** no notices go out and business rules do not run on the records changed. Their groups stay, so they show in their groups' unassigned work.
- **Not changed:** a change's other roles (manager, implementer and the like), releases, request tasks and approvals stay with the person (Phase 300's panel lists them). Canceled requests stay theirs, as closed ones do; the reference's documentation names only the closed status. A person already anonymized cannot be changed. (Phase 326 adds their open project tasks and milestones, and their project memberships; Phase 327 the releases they engineer and their request, problem, change and release tasks. A release's manager, a change's other roles and approvals still stay.)
- **No migration and no new setting.**
- **Tests:**
  - **An integration test:** a technician with open, resolved, closed and canceled requests, an open and a closed problem, and an open and a completed change is changed to a requester: the open and resolved requests, the open problem and the open change are unassigned, the others kept; they become a requester with the Requester role and no groups; the history records it; a second time, and on oneself, it is refused.
  - **A browser test:** "Change to requester" on a technician with an open request leaves it unassigned and says so; the button is gone afterwards. With the old page it fails: there is no button.
  - **Other browser tests** on the user pages still pass.

## Phase 302 — Problem, change and release lists for one person

Phase 300's "Still with this person" linked only its open requests count, as the other lists had no filter by person.

- **The problem, change and release lists** take `?person=<id>` alongside any view: problems assigned to them (technician), changes they own or manage, releases they manage or engineer. A line above the list says whose records are shown, with "Show everyone's" to go back. Paging, sorting, layout and page size keep the filter; picking another view starts afresh.
- **"Still with this person"** now links its problem, change and release counts to those lists. Problems are counted as the list's views count them: "Open problems assigned" (Open, In progress) and "Pending problems assigned" (Pending), each linked to its view, so a count is always what its link shows (Phase 300 counted every problem not closed, resolved ones included).
- **Not built:** a person filter on the request tasks list and the approvals lists (their counts stay unlinked). (Phase 314 lists each task and approval on the panel instead, linked.)
- **No migration and no new setting.**
- **Tests:**
  - **An integration test:** for a technician with open, in-progress, pending and resolved problems, an open and a completed change and a release they engineer, the panel's counts and links are right, and each list's own view query with the person filter finds the same number.
  - **A browser test:** the panel's open problems link opens the problem list narrowed to the person, saying so and leaving out another problem; "Show everyone's" shows it again. With the old page it fails: the count is not a link.
  - **Other browser tests** on the problem, change and release lists and the user pages still pass.

## Phase 303 — The properties panel asks before replacing a change made meanwhile

Phase 272 made the request page's properties panel send only the properties changed on it, but left one case: when someone else changed the same property after the page was drawn, the later Update replaced it without a word. The Edit page has asked in that case since Phase 273.

- **The panel's Update** now carries when its page was drawn. A property it changes that someone else changed since is refused with the Edit page's box, "Changed since you opened this page", naming each such change (who, when, to what), with a link to see the request as it is now and "Save anyway, replacing those changes with the values here". What the person picked stays in the panel; ticking the box and pressing Update saves it.
- **A different property** still saves at once, keeping the other change (Phase 272).
- **Not changed:** Assign, Close and Cancel still save without the check (they post no mark; Phase 304 adds it), and neither does the request list's spot edit.
- **No migration and no new setting.**
- **Tests:**
  - **A browser test:** a page drawn before another tab set the priority to High refuses its own change to Low, naming the change; Save anyway then saves Low. With the old panel it fails: Low replaces High at once. Phase 272's test (another property changed meanwhile) still passes.
  - **Other browser tests** on the request page still pass.

## Phase 304 — Assign, Close and Cancel ask too

Phase 303 left the request page's Assign, Close and Cancel saving without the check: a page drawn before someone else picked the request up could assign someone else over them, and a page drawn before a status change could close or cancel over it, without a word.

- **Assign, Close and Cancel** now carry when their page was drawn, as the properties panel does. A change they would make to a field someone else changed since (Assign's group or technician, Close's status and closure code, Cancel's status) is refused in their own popover with the same box, "Changed since you opened this page", naming each change, with the link to see the request as it is now and "Save anyway". Ticking it and pressing the button again saves.
- **Only what the save would change counts:** Assign still sends only the group or technician changed in it (Phase 272), so changing the group alone keeps a technician picked up meanwhile without asking.
- **Not changed:** the request list's spot edit and Pick up still save without the check.
- **No migration and no new setting.**
- **Tests:**
  - **A browser test:** a page drawn before another tab picked the request up refuses its Assign to someone else, naming the pick-up, then Save anyway assigns them; after another tab sets In Progress, its Cancel is refused naming the status, then Save anyway cancels. With Phase 303's page it fails: Assign replaces the pick-up at once.
  - **Other browser tests** on the request page (Phases 269, 272, 273 and 303, the request and portal specs) still pass on a production build.

## Phase 305 — Pick up takes unassigned requests only

In the reference, technicians pick up the unassigned requests; one that already has a technician is given to someone else with Assign. Here Pick up was offered on any request not already the person's own, and taken without a word, so a page or list drawn before someone else picked a request up could take it from them.

- **The request page** offers Pick up only while the request has no technician.
- **Pick up is refused** for a request someone else holds by then (on a page drawn earlier, or in the list): "Already assigned to Meera. Use Assign to give it to someone else." The request stays with them. A request already the person's own is taken again without complaint.
- **The list's Pick up** takes the unassigned ones among those ticked and reports each one held by someone else ("#12: Already assigned to …"), as it reports other refusals.
- **Two people picking up at once:** the request row is locked first, so one gets it and the other is told who did.
- **Assign** still gives a request to anyone, whoever holds it.
- **Not changed:** the problem, change and release lists' Pick up still take a problem, change or release whoever holds it (Phase 306 changes that).
- **No migration and no new setting.**
- **Tests:**
  - **Unit:** Pick up is offered only without a technician; the refusal names the holder.
  - **Integration:** an unassigned request is taken, and again by its own technician; one held by Ann is refused for Ben, naming Ann, and stays with her, while Assign still gives it to Ben; two pick-ups at once leave it with one of them and tell the other who. With Phase 304's service the refusal and the two-at-once tests fail.
  - **A browser test:** after someone else picks the request up, the page drawn before shows the refusal, and after a reload offers Pick up no more; the list's Pick up reports it and leaves it with them. With Phase 304's code it fails: the old page takes it at once.
  - **Other browser tests** that use Pick up (Phases 156, 157, 244, 247, 269, 271–273 and 304, and the request spec's bulk Pick up) still pass on a production build.

## Phase 306 — Pick up on problems, changes and releases

The reference's help says the same of problems and changes as of requests: technicians pick up the unassigned ones. Here the problem page and the problem, change and release lists took any, whoever held it.

- **The problem page** offers Pick up only while the problem has no technician. A problem someone else picked up after the page was drawn is refused there, naming them: "Already assigned to Meera. Use Assign to give it to someone else."
- **The problem, change and release lists' Pick up** take only the problems without a technician, the changes without a change owner and the releases without a release engineer (what Pick up sets on each). One held by someone else is left with them, and the list says why: "1 problem(s) updated. 1 could not be changed: Already assigned to …" (the first refusal is now named whatever the action; it used to give only the count).
- **Two people picking up at once:** the record's row is locked first, so one gets it and the other is told who did.
- **Assign** still gives any of them to anyone.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** for a problem, a change and a release each: taken while nobody holds it, and again by its holder; one held by Ann is refused for Ben, naming Ann, and stays with her, while Assign still gives it to Ben; two pick-ups at once leave it with one of them. With Phase 305's services six of the nine fail.
  - **A browser test:** a problem picked up by someone else after its page was drawn is refused there, and after a reload Pick up is gone; the problem list's Pick up reports it. With Phase 305's code it fails: the old page takes it at once.
  - **Other browser tests** for problems, changes and releases (their specs, Phases 174 and 302) and Phase 305's still pass on a production build.

## Phase 307 — Pick up on the change and release pages

The reference's change page has Pick up next to Assign, as its request and problem pages do. Here the change and release pages had only Assign; Pick up was on their lists alone.

- **The change page** shows Pick up, beside Edit and Assign, while the change has no change owner, to people who may assign changes. It makes the person the change owner.
- **The release page** does the same for the release engineer, as the release list's Pick up does.
- **Someone else took it after the page was drawn:** refused, naming them (Phase 306's check): "Already assigned to Meera. Use Assign to give it to someone else."
- **No migration and no new setting.**
- **Tests:**
  - **Unit:** the Pick up offer now takes the holder (technician, owner or engineer) of any record.
  - **A browser test:** on a new change and a new release with nobody holding them, Pick up takes it and goes away; freed again and then taken by someone else after the page was drawn, Pick up is refused, naming them, and is gone after a reload. With Phase 306's pages it fails: there is no Pick up to press.
  - **Other browser tests** for changes and releases (their specs, Phase 172) and Phases 305 and 306 still pass on a production build.

## Phase 308 — Purchase approvals and CABs in "Still with this person"

Phase 300's panel left out the change advisory boards a person sits on and the purchase orders waiting on their approval, so a technician being switched off or handed over could still hold up a purchase without the page saying so.

- **Open work** gains "Purchase orders waiting on their approval": orders waiting for approval whose current step (the first one still pending) names them, each listed by its number and title and linked to the order (the purchase list has no filter by approver). A step that names nobody is open to everyone allowed to approve purchases, so it is no one's in particular and is not counted; nor are orders that are decided, trashed or their own. Requesters, who cannot approve purchases, do not get the line.
- **Named in setup** gains:
  - "Change advisory boards (member)": each CAB they sit on, linked to it;
  - "Purchase approvals": "Default approvers" when they are among the purchase default approvers (linked to the operations settings), and each purchase approval level that names them.
- **Not built:** a separate line for CAB votes waiting on them (built in Phase 309), and a person filter on the purchase list.
- **No migration and no new setting.**
- **Tests:**
  - **An integration test:** a technician named by the current step of two orders (one at its second step), but not by an order whose current step names someone else, one whose step names nobody, a decided one, their own and a trashed one, gets those two orders listed and linked; their CAB (not another) and the default approvers and a level naming them are listed; a requester gets no purchase line. With the old code it fails.
  - **A browser test:** a technician on a CAB and named by an order's current step shows both; the order's link opens it. With the old page it fails: there is no purchase line.
  - **Other browser tests** on the user pages (Phases 300–302) still pass on a production build.

## Phase 309 — CAB votes and stage sign-offs in "Still with this person"

A person's own approvals page counts their CAB votes and the change and release stage sign-offs they may give, but their page in Setup > Users did not, so a CAB member or change approver being switched off could still hold up a change unseen.

- **Open work** gains two lines, each record listed by its number and title and linked to it:
  - "CAB votes waiting on them": their own vote, not yet given, in the current undecided round of a change at its CAB stage (as their approvals page counts it);
  - "Stage sign-offs waiting on them": changes and releases in a stage a role of theirs may sign off and not yet signed off, with the stage named, such as "(Submission)".
- **Not only technicians:** like the approvals line, both lines are worked out for requesters too, so a CAB member who only uses the portal shows their votes (not covered by a test).
- **Not changed:** votes and sign-offs delegated to them are counted on their approvals page as before; this panel lists their own.
- **No migration and no new setting.**
- **Tests:**
  - **An integration test:** a technician with a vote waiting in a change at its CAB stage, a vote already given, a vote in an old round, a vote on a change past its CAB stage and a change waiting for their sign-off as its change approver gets the waiting vote and the sign-off listed and linked, the others left out; the other voter's line counts only their own vote. With the old code it fails.
  - **A browser test:** a technician whose vote a change at its CAB stage waits for shows it, and its link opens the change. With the old page it fails: there is no votes line.
  - **Other browser tests** on the user pages (Phases 300–302 and 308) and the change spec still pass on a production build.

## Phase 310 — Remove a switched-off person from a group or an approval level

Phases 279 and 283 made the technician group, user group and purchase approval level forms keep the people they cannot list (switched off since, no longer technicians, or no longer able to approve purchases), so a save no longer drops them unasked. But there was no way to take them off without switching them back on first, and since Phases 308–309 a person's page points at exactly these places.

- **The three forms** now name the people they keep, in a box above the list to tick, each with a Remove box:
  - **A technician group:** "Also members, but switched off or no longer technicians (kept when you save, with their places on the lists to notify)". Removing someone also takes them off the group's lists to notify.
  - **A user group:** "Also members, but switched off (kept when you save)". The form used to say nothing about them.
  - **A purchase approval level:** "Also named, but switched off or no longer able to approve purchases (kept when you save)", which replaces Phase 283's sentence naming them. It adds: "With nobody named left, anyone who may approve purchases decides this level", as removing every named approver opens the level to anyone allowed to approve purchases, as leaving every box unticked does.
- **Remove only takes off people the form keeps:** it cannot take off someone ticked in the list, nor add anyone.
- **The CAB form** is unchanged: it already lists every member, switched off or not, to untick.
- **No migration and no new setting.**
- **Tests:**
  - **Unit:** a kept entry asked to be removed goes, and only it; Remove does not take off what was ticked or add a stranger; the Remove boxes are read once each.
  - **An integration test:** a technician group and a user group lose the switched-off members ticked Remove and keep another; a level loses a kept approver ticked Remove, even its last named one (then nobody is named), and keeps them without Remove. With the old code it fails.
  - **A browser test:** a technician group's switched-off member is named and removed with Remove, leaving the list to notify too; a level's and a user group's are removed the same way. With the old forms it fails: there is no Remove box.
  - **Phases 279 and 283's browser tests** now look for the listed boxes by their exact names (the Remove box names the person too) and for the level's new box; they still pass on a production build, as does Phase 293's.

## Phase 311 — Remove a technician from a switched-off group on their own form

Phase 279 made a technician's form in Setup > Users keep their memberships of switched-off groups, which it does not list to tick, but it said nothing of them (Phase 279's open note), and they could only be ended from the group's own form once the group was switched back on.

- **A technician's form** now names those groups above the boxes, "Also in groups that are switched off (kept when you save)", each with a Remove box (the box Phase 310 added to the group forms). Ticking Remove and saving takes the person out of that group only.
- **Remove only takes out of groups the form keeps:** a group ticked in the list stays, and Remove never adds the person to a group.
- **No migration and no new setting.**
- **Tests:**
  - **An integration test:** a technician in an active group and two switched-off ones leaves the one ticked Remove and keeps the others; Remove beside a ticked group, or a group they are not in, changes nothing; without Remove a switched-off group stays. With the old code it fails.
  - **A browser test:** E2E Tech's form names the switched-off group with a Remove box; ticking it and saving takes them out of it and leaves them in the active group. With the old form it fails: the group is not named.
  - **Phase 279's browser test** looks for the listed group boxes by names starting with the group's (the Remove box names it too); it and the user-page tests (Phases 283, 293, 300, 301 and 310) still pass on a production build.

## Phase 312 — The edit form says which links it cannot show

Since Phase 278 the edit pages of problems, changes and releases keep the assets and CIs linked outside the editor's access: "Assets involved" and "CIs involved" do not offer them, and the save leaves them linked. The record's Assets and CIs tabs already said "N more linked … are outside your access", but the edit form said nothing, so an editor could think the record held only what was listed.

- **The two pickers on those edit pages** now say, below each, how many more of the record's links are outside the person's access, such as "1 more linked asset is outside your access: it is not listed here and stays linked when you save." Nothing is shown when every link is offered.
- **New records** (and a release copied from another) show no note: they only link what was picked, as before.
- **No migration and no new setting.**
- **Tests:**
  - **Unit:** the count is of the record's links its choices do not hold, once each, and zero when all are offered.
  - **A browser test** (Phase 278's set-up): a technician who sees one of a problem's two assets and one of its two CIs gets both notes on its edit page; an administrator, who sees all four, gets none. With the old page it fails: there is no note.
  - **Other browser tests** on these pages (problems, changes, releases, Phases 274 and 278) still pass on a production build.

## Phase 313 — A release downtime says which associated changes it cannot list

Since Phase 282 a release downtime's "Associated changes" (Planning > Downtime) lists only the release's changes the person may see that are not in the trash, and the save keeps the downtime's other associations. The form said nothing of them (Phase 282's open note), and the downtime's row named every associated change, including those the person may not see.

- **A downtime's Edit form** now says, below "Associated changes", how many more are associated but not listed, such as "2 more associated changes are not listed here (outside your access, in the trash or no longer this release's) and stay associated when you save." The reasons are all three the save keeps: a change outside the person's view, one moved to the trash, and one no longer among the release's changes (taking a change off a release leaves its downtime associations). Nothing is shown when every association is listed, nor on Add downtime.
- **The downtime's row** ("Changes: …" under its description) names only the changes the form lists, in number order, and counts the others: "Changes: CH-12, 2 more not listed".
- **No migration and no new setting.**
- **Tests:**
  - **Unit:** the note's wording for one and several, none for zero; the count is of the associations the listed changes do not hold; the row's line with and without unlisted changes.
  - **A browser test:** a person who may edit releases but sees only their own changes opens a downtime associated with their change, someone else's and one of theirs in the trash: the row names theirs and "2 more not listed", the Edit form says two more are kept, and saving a new end time keeps all three. An administrator sees both live changes named and one more kept. With Phase 312's page it fails: the row names all three and there is no note.
  - **Other browser tests** on release and change downtimes (Phases 132 and 207, the release and change specs) still pass on a production build. Phase 282's integration tests already cover what the save keeps.

## Phase 314 — "Still with this person" lists the tasks and approvals themselves

Phase 302 left the panel's "Open request tasks owned" and "Approvals waiting on them" as counts alone: no list narrows to one person's request tasks or approvals (Activities shows a time window of every kind of task, and a person's approvals page shows only their own), so an admin had to find them some other way.

- **Both lines now list their records,** each linked, as Phase 308 did for purchase orders:
  - **Tasks:** each open request task they own, as "Check toner (INC-12)", linked to the task's page; by request number, then oldest task first.
  - **Approvals:** each request, problem, change and release whose approval waits on them (theirs and not delegated, or delegated to them), as "INC-12 Printer", linked to where it is decided (a request's or problem's Approvals tab, a change's or release's Stages tab, as their approvals page links them); requests first, then problems, changes and releases, each by number. A requester, who can be a manager approver, gets this line too.
- **At most 50** are listed on a line; its count still says how many there are, and "and N more" follows the list when there are more.
- **Not changed:** the counts themselves, the requests, problems, changes and releases lines (linked to their lists since Phases 300 and 302), and Phase 308's purchase line.
- Corrected in passing: Phases 192 and 196 still named filtering on the total cost as not built; Phase 226 added custom view conditions on it.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** a technician switched off with two open tasks on one request, a completed one and one on a request in the trash gets the two listed and linked; their approvals listed are a request's, one delegated to them, a problem's, a change's and a release's, but not one they delegated away, one decided or one in a stage not yet active; 51 tasks list 50 and count 51; a requester's line lists their approval. Phase 300's test now compares the requester's line without its new items. With the old code all three fail.
  - **A browser test:** a switched-off technician's page links their task, which opens the task, and the request whose approval waits on them. With Phase 313's panel it fails: there is no task link.
  - **Other browser tests** on the user pages (Phases 300–302 and 308–311) still pass on a production build.

## Phase 315 — A change or release downtime keeps the CIs its record no longer has

A change's or release's own downtime (Planning > Downtime) covers some of the record's CIs. Its "CIs involved" listed only the record's CIs not in the trash, so a CI taken off the change or release since (its CIs tab or Edit page leaves its downtimes as they are), or moved to the trash, was not on the form, and the next save, even one that only moved the time, removed it from the downtime without a word. Phase 278 left this open. The CI's own downtime form (its Downtimes tab) already keeps offering the CIs a downtime covers.

- **The form** (`downtimeCiChoices` in `src/lib/cmdb/downtime-cis.ts`) now offers, after the record's CIs, the downtime's other CIs, chosen and marked: "Mail relay (no longer this change's)" (or "this release's") and "Old host (in the trash)". Unticking one removes it from the downtime; once removed it cannot be picked again, as it is not the record's.
- **The saves** (`saveChangeDowntime`, `saveReleaseDowntime`) accept the CIs the downtime already covers as well as the record's live CIs; a new pick must still be one of the record's ("Pick CIs of this change." / "… release."). A CI unticked is recorded on it as removed, as before.
- **The downtime's row** names its CIs with the same marks ("CIs: A, B (no longer this change's)"), the record's first, then the others, each by name. Unlike Phase 313's associated changes, nothing here is outside the person's access, so every CI is named.
- **Found on the same forms:** a release downtime whose downtime type was switched off since could not be saved at all: the form showed the type as its current choice (Phase 295) and the save refused it ("Choose an active downtime type."). It now keeps the type it already has, as a change's downtime has since Phase 295; a new downtime must still pick an active one.
- **Not changed:** unlinking a CI from a change or release, or moving it to the trash, still leaves the record's downtimes over it (they show on the CI's Downtimes tab as before); the CI's own downtime form is unchanged.
- **No migration and no new setting.**
- **Tests:**
  - **Unit:** the choices are the record's CIs, then the downtime's others marked, by name and once each; a CI in the trash is marked so even when also taken off; the labels.
  - **Integration,** for a change and a release each: a downtime over A, B and C, with B then taken off the record and C moved to the trash, keeps all three when saved with a new end, recording no removal; unticking B removes only it and records it; B cannot be picked again, and a new downtime cannot pick C. A release downtime keeps a type switched off since, while a new one cannot pick it. With the old saves all five fail.
  - **A browser test:** a change's and a release's downtime over such CIs name them marked in the row, offer them chosen in Edit, and keep all three when the end is moved. With the old pages it fails: the row names them unmarked and the form offers only A.
  - **Other browser tests** on change and release downtimes (Phases 132, 207 and 313) still pass on a production build. Phases 132, 136, 207, 267, 282 and 295's integration tests still pass.

## Phase 316 — Remove a request's files

Phase 179 gave problems, changes, releases and projects a Remove beside each file, as the reference's records have, but left request files out: a file attached to a request (on its New form, with its resolution, or by email) could be downloaded but never taken off.

- **The request's side panel**, Attachments (the paperclip list), now has Remove beside each of the request's own files for people who may edit the request. It asks "Do you want to delete the attachment?", as Phase 179's Remove does, and the file goes from the list and from the disk.
- **Who:** technicians whose request edit scope reaches the request (`removeRequestFile` in `src/lib/requests/files.ts`). Someone who may only view it, a requester, and anyone on an archived or trashed request get "You cannot remove this file."
- **Which files:** the request's own. A file attached to a reply or note stays with it (it belongs to the conversation, and is not in the panel's list), as do solution files and the files of other records and of request tasks. The file is found by its id and the request by the file, never by the page.
- **History:** "Attachment removed" with the file's name, by the person who removed it. Removing a file already gone (in another tab) records nothing.
- **A button without its own form:** with spot edit on, the panel's properties are one form, so a Remove form inside it was dropped by the browser and its button did nothing (the first browser run showed it). `ConfirmActionButton` (in `src/components/action-form.tsx`) asks and calls the action directly, with no form, so it works inside the panel's form or out of it.
- **Not built:** removing a solution's files (built in Phase 317), and a conversation's files (a note's came in Phase 321; replies and requester messages keep theirs).
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** a technician who may edit the request removes its file: the row and the stored file are gone, and the history names the file once (again finds nothing and records nothing); someone who may only view it, a requester, a technician whose scope is their own requests, and anyone on an archived request are refused and the file stays; a note's file and an unknown id are refused. Which files are a request's own. The tests need the new service, so with the old code they cannot run.
  - **A browser test:** on a request with two files and a note's file, Remove (confirmed) takes one off, leaving the other and the note's, which has no Remove; History shows "Attachment removed" with its name. With the old side panel it fails: there is no Remove.
  - **Other browser tests** on the request's side panel and files (Phases 70, 179, 248, 272 and 303) still pass on a production build.

## Phase 317 — A solution's files on its Edit form

A solution took files only on its New form: its Edit form had no Attachments, so a file could be neither added later nor removed. Phase 194 gave the other records' edit forms an Attachments box; solutions were left out.

- **The Edit form** (`src/app/(console)/solutions/[number]/edit`) now has Phase 194's Attachments box: the solution's files, each with a Remove box to tick, and a drop box for new ones. The New form keeps its drop box.
- **The save** (`checkSolutionFiles` and `applySolutionFiles` in `src/lib/solutions/files.ts`): before anything is saved, the ticked files must be the solution's own ("That file is not one of this solution's."), the new ones within the usual limits (10 MB a file, 25 MB and 10 files an upload, programs and web pages refused), and the solution within the 50-file cap once the ticked ones are gone. After the solution is saved, the new files are attached and the ticked ones removed (from the disk too); a failed save leaves no new file behind.
- **Files are not versioned:** the Versions card already says attachments are not part of versions, so a change to the files takes effect when the edit is saved, even when the text waits for approval as proposed changes.
- **Who:** whoever may edit the solution, as for the rest of the form (editors, and the author until it is published).
- **History:** "File attached" and "Attachment removed", with the names, on the solution's History tab.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** a solution's edit attaches a new file and removes a ticked one (row and stored file gone, the other kept), recording both; a ticked file of another solution, of a request or unknown is refused, and applied anyway it is left alone with nothing recorded; the 50-file cap counts the ticked files as gone; a program is refused; which files are a solution's own. They need the new service, so with the old code they cannot run.
  - **A browser test:** a draft solution's Edit form lists its two files; ticking Remove on one and attaching another, then Save draft, leaves the kept and the new file on the article (the new one downloads), and History shows both. With the old page it fails: the form lists no files.
  - **Other browser tests** on solutions (the knowledge base spec, Phases 19, 45, 73, 144, 169 and 248) and Phases 194 and 316 still pass on a production build.

## Phase 318 — Edit and delete a request's notes

A request's notes could only be added: a mistake, or a note on the wrong request, stayed for good. The reference has Edit and Delete beside each note for technicians (its admin guide on adding notes, and its notes API's edit and delete operations); a note that came in by email is kept as it arrived. The reference was not opened for this phase.

- **On the Conversations tab** a note now shows, under its text:
  - **"Edit note"** for its author while they may edit the request: the note's text opens in the editor, with its formatting, and "Save note" saves it. Its visibility (internal or visible to the requester) and its files stay as they are.
  - **"Delete note"** for its author while they may edit the request, and for anyone who may delete the request. It asks first ("Delete this note?", or "Delete this note and its files?") and takes the note's files with it, from the disk too.
- **Not for every note:** a note that came in by email cannot be edited (it can be deleted); replies and requester messages were sent or received as mail and have neither.
- **Mentions:** an edited note keeps mentioning the people still named in it as @[Name]; someone whose name was taken out is no longer marked. Nobody new is notified: mentions are made when a note is added.
- **History:** "Note edited", with the text before and after (each cut at 300 characters), and "Note deleted", with its text and the names of the files that went with it. Saving the same text records nothing. The rules live in `src/lib/requests/note-edits.ts` (`noteRights`, `editNote`, `deleteNote`).
- **Not built:** the same on problems', changes' and releases' notes (their Edit came in Phase 319; they already had Delete for the author), and editing a note's visibility or files (built in Phase 321).
- **Phase 241's browser test** now folds a note by the fold's own summary: a note's "Edit note" is a summary too.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** the author changes their note's text (trimmed), recorded with before and after, and the same text again records nothing; another technician, the author without the right to edit the request, a requester, an empty note, a reply and a note that came by email are refused, and the note stays; a mention stays while its name is in the text and goes when taken out; the author deletes their note with its file (row and stored file gone, recorded with the file's name); someone who may only edit the request cannot delete another's note, someone who may delete the request can; the rights and the history's cut. They need the new service, so with the old code they cannot run.
  - **A browser test:** the administrator's own note has Edit and Delete, E2E Tech's has Delete only; editing theirs shows the new text, deleting E2E Tech's removes it, and History shows both. With the old tab it fails: there is no "Edit note".
  - **Other browser tests** on conversations, notes and the portal (the request and portal specs, Phases 60, 169, 239, 240 and 241) still pass on a production build.

## Phase 319 — Edit the notes of problems, changes, releases and projects

A problem's, change's, release's and project's notes (their Conversations or Notes tab) could be added and deleted by their author, but not edited. Phase 318 gave requests' notes Edit, as the reference has it beside each note.

- **Edit** now sits under each of the person's own notes on those tabs, for people who may change the record (as Delete beside it): the note's text opens in a box, and "Save note" keeps it (`editNote` in `src/lib/work/items.ts`, shown by `src/components/work-note-edit.tsx`). The rules are those of adding a note: not empty, at most 20,000 characters. Someone else's note has no Edit and is refused.
- **History:** "Note edited", with the text before and after (each cut at 300 characters); saving the same text records nothing. "Note deleted" now names the note's text. The Project feeds name the three note entries too (they read "Added" and "Deleted" before).
- **A locked closed change** (the ITSM setting "lock closed changes") already refused new notes, tasks and time; its notes now can be neither edited nor deleted either. (Corrected in Phase 322: the pages already refused every note change on a completed change, whatever the setting; it was the service's own delete that did not check it.)
- **Not changed:** who may delete a note (its author; Phase 322 adds whoever may delete the record), and requests' notes (Phase 318).
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** the author changes their change's note (trimmed), recorded with before and after, and the same text records nothing; someone else, an empty or too long text, and another change's note are refused, the note unchanged; on a locked closed change editing and deleting are refused, and once unlocked deleting records the note's text; the history's cut. They need the new service, so with the old code they cannot run.
  - **A browser test:** on a change's Conversations tab the administrator's own note has Edit and E2E Tech's has none; editing theirs shows the new text and History shows "Note edited". With the old tab it fails: there is no Edit. A project's Notes tab uses the same Edit (not covered by a browser test).
  - **Other browser tests** on problems', changes' and releases' notes and conversations (the problems spec, Phases 44, 197, 200 and 318) still pass on a production build.

## Phase 320 — Remove a purchase order line

The purchase order form's lines (Phase 277) had no way to remove one but to clear every box of its row; the reference has a delete beside each item.

- **Each row** of the lines table (New and Edit) now ends with a Remove button (✕, "Remove line 3" to screen readers). It empties the row and hides it, and in its place says "Line 3 is removed and goes when you save." with **Undo**, which puts back what the row held. The focus moves to Undo, and back to Remove after Undo.
- **The save is unchanged:** a removed row is posted empty, as a cleared row was, so its line is dropped and recorded in the history's "Lines" entry; the row stays in the form, so Phase 277's check that the page drew a row for every line still holds.
- **Not built:** reordering the lines (built in Phase 325).
- **No migration and no new setting.**
- **Tests:**
  - **No unit or integration test:** the change is the form's own behaviour in the browser; the save it posts is the one Phase 277's integration tests cover.
  - **A browser test:** an order made with three lines is edited: Remove on line 2 hides it with its note and Undo, Undo brings back its description and quantity (focus following), and removing it again and saving leaves the order with lines 1 and 3. With the old form it fails: there is no Remove.
  - **Other browser tests** that use the order form (the operations spec, Phases 12, 24, 53, 58, 69, 82, 92, 180, 192, 195, 196, 225, 226, 266, 276 and 277) still pass on a production build.

## Phase 321 — A note's visibility and files on its Edit

Phase 318's Edit changed a request note's text only: a note added as internal that the requester should see (or the other way round), or a file attached to the wrong note, could only be fixed by deleting the note and writing it again.

- **The note's Edit form** now also has, as its Add form does:
  - **"Visible to the requester"**, ticked for a note the requester sees in the portal. Changing it is recorded; it sends no mail (a note's mails go when it is added).
  - **Attachments:** the note's files, each with a Remove box, and a drop box for new ones (Phase 194's box). The usual limits apply (10 MB a file, 25 MB and 10 files an upload, programs and web pages refused), and a note keeps at most 50 files. A ticked file must be the note's own ("That file is not one of this note's."). New files belong to the note, as files added with it do; removed ones go from the disk.
- **History:** the visibility as "Note visibility: Internal → Visible to the requester" in the "Note edited" entry, and the files as "File attached" and "Attachment removed" with their names. A refused save changes nothing and leaves no new file behind.
- **Who:** the note's author, as Phase 318's Edit (`editNote` in `src/lib/requests/note-edits.ts`).
- **Not built:** files and visibility on problems', changes' and releases' notes (they have neither), and removing a reply's or requester message's files.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** a note made visible is recorded and sends no mail, and an edit that leaves the box out keeps the visibility; new files attach to the note (and its request) and ticked ones go, from the disk too, each recorded; another note's file and the 50-file cap are refused with nothing changed. Phase 318's tests still pass. They need the new service, so with the old code they cannot run.
  - **A browser test:** an internal note with old.txt is made visible, old.txt removed and a new file attached in its Edit; the note then reads "visible to requester" with only the new file, and History shows all three. With Phase 320's tab it fails: there is no visibility box.
  - **Other browser tests** on requests, the portal and conversations (the request and portal specs, Phases 60, 169, 239, 240, 241, 316 and 318) still pass on a production build.

## Phase 322 — Whoever may delete a record may delete its notes

On problems, changes, releases and projects only a note's author could delete it, while a request's notes may be deleted by anyone who may delete the request (Phase 318, as the reference lets technicians delete notes). A wrong or sensitive note left by someone else, or by someone since gone, stayed.

- **Delete** now shows beside anyone's note for a person who may delete the record and work on it (`mayDeleteAnyNote` in `src/lib/work/access.ts`): their delete scope on the problem, change or release, or their project role's delete right on a project, and the right to change the record's notes (Phase 197's). The action checks it again (`deleteNote`'s `anyNote`). Everyone else still deletes only their own notes.
- **Edit** stays with the note's author.
- **History:** "Note deleted" names who deleted it and the note's text (Phase 319).
- **Corrected in passing:** Phase 319's note said a locked closed change's note could still be deleted before; the pages already refused that.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** someone who may edit and delete a problem may delete another's note on it, recorded with their name and the text; someone who may only edit it, or may delete but not edit it, may not, and the note stays; the author still deletes their own without the delete right. They need the new check, so with the old code they cannot run.
  - **A browser test:** on a change, the administrator (who may delete changes) has Delete but not Edit beside E2E Tech's note, deletes it, and History shows "Note deleted" with its text. With Phase 321's code it fails: E2E Tech's note has no Delete.
  - **Other browser tests** on problems', changes' and releases' notes (the problems, changes and releases specs, Phases 44, 197, 200 and 319) still pass on a production build.

## Phase 323 — Hand over a project member's work

The reference's help says a project member made inactive is "kept in the bench" and that their milestones and tasks can be given to other members. Here (Phase 185) their tasks and milestones kept them as owner, and each had to be given away separately from the Tasks and Milestones tabs.

- **The Members tab** has **Hand over work** beside Assign project role and Assign user status, for people who may manage the members: on the selected members, "Give their open tasks and milestones to" one of the project's active members, or **Nobody (unassigned)** (`handOverWork` in `src/lib/projects/members.ts`).
- **What goes:** their tasks not completed or canceled, and their milestones not closed, of the project and not in its trash. Finished work keeps its owner. A selected member who is also the new owner keeps their own work. Active and benched members alike can be selected.
- **How:** each task and milestone goes through the Tasks and Milestones tabs' own Assign owner, so the person's task and milestone rights, the project's rules, the owners' notices and each item's history apply as there. The message is theirs ("2 task(s) …", "1 milestone(s) …"); with nothing open it says "The selected members have no open tasks or milestones."
- **Refused:** a new owner who is not an active member ("Choose an active member of the project, or Nobody."), someone who may not manage the members, and no selection.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** a benched member's open and in-progress tasks and open milestone go to an active member while their completed and canceled tasks and closed milestone stay, and a second go finds nothing; Nobody leaves them unassigned and other members' work as it is; a benched or outside new owner, a watcher, no new owner and no selection are refused; the new owner selected too keeps their own work. With the old code they cannot run.
  - **A browser test:** E2E Tech, benched with two open tasks, a completed one and an open milestone, is handed over to E2E Admin from the Members tab, which offers only active members and Nobody; the open ones go to E2E Admin and the completed one stays. With the old tab it fails: there is no Hand over work.
  - **Other browser tests** on project members, tasks and milestones (Phases 176, 182, 185 and 186) still pass on a production build.

## Phase 324 — "Still with this person" lists their project work

A person's page in Setup > Users (Phase 300) listed their requests, problems, changes, releases, tasks and approvals, but nothing of projects: a technician switched off could still own project tasks and milestones, manage projects and sit on project teams without the page saying so.

- **Open work** gains three lines for technicians, each record listed and linked (at most 50 a line, with "and N more", as Phase 314's):
  - "Open project tasks owned": tasks not completed or canceled, as "Fit racks (PRJ-3)", linked to the task's page;
  - "Open project milestones owned": milestones not closed, as "Racks (PRJ-3)", linked to the milestone's page;
  - "Open projects managed": projects not in a completed status, as "PRJ-3 Office move", linked to the project.
- **Named in setup** gains "Projects (member)": each project they are a member of, marked "(on the bench)" when inactive there (Phase 185), linked to the project's Members tab, where Hand over work (Phase 323) gives their open tasks and milestones to someone else.
- **Left out:** projects in the trash, and milestones and tasks in a project's trash. Requesters, who cannot reach projects (they are worked in the console), get none of these lines (`projectWork` in `src/lib/users/work-with-person.ts`); since Phase 326, changing a technician to a requester unassigns their open project work.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** a technician on the bench of one project, managing an open one, a closed one and one in the trash, with an open and a completed task, a task in the trashed project, and an open and a closed milestone, gets the open task, the open milestone and the open managed project listed and linked, and their membership marked on the bench; the trashed project is not named; as a requester they get no project lines. With the old code it fails.
  - **A browser test:** a switched-off technician's page links their project task and milestone and names their membership "(on the bench)"; its link opens the Members tab with Hand over work and them inactive. With Phase 323's panel it fails: there is no project task line.
  - **Other browser tests** on the user pages (Phases 300–302, 308, 309 and 314) and Phase 323's still pass on a production build.

## Phase 325 — Move purchase order lines up and down

Phase 320 gave the order form's lines a Remove; they still kept the order they were typed in, so a line in the wrong place meant typing the lines again.

- **Each row** of the lines table (New and Edit) now has **↑** and **↓** before its Remove ("Move line 3 up" and "Move line 3 down" to screen readers). They change places with the nearest row above or below that is not removed, everything the two rows hold (product, description, part number, quantity, price, tax, cost centre and GL code), and the focus follows the line to its new place. The first row's ↑ and the last row's ↓ are switched off.
- **The save is unchanged:** it keeps the rows' order, so the order's lines are saved in the new order; the history's "Lines" entry records the change.
- **No migration and no new setting.**
- **Tests:**
  - **No unit or integration test:** the change is the form's own behaviour in the browser; Phase 277's integration tests cover the save keeping the rows' order.
  - **A browser test:** an order made with three lines is edited: the first row's ↑ is off; line 3 moved up takes line 2's place with its quantity, the focus following it; line 1 moved down and back up is as it was; saved, the order lists items 1, 3 and 2. With Phase 324's form it fails: there is no Move.
  - **Other browser tests** on the order form (Phases 276, 277 and 320) still pass on a production build.

## Phase 326 — Changing a technician to a requester also hands back their project work

Phase 301's "Change to requester" unassigns a technician's requests, problems and changes that are not finished, as the reference's documentation describes, but left their project work as it was: a requester cannot reach projects (they are worked in the console), so their open project tasks and milestones stayed with someone who could no longer work on them, and they kept their places on project teams. The reference's documentation does not mention projects; its rule (what is not finished becomes unassigned) is applied to them here.

- **In the same step** (`changeToRequester` in `src/lib/users/to-requester.ts`):
  - their **project tasks** not completed or canceled become unassigned;
  - their **project milestones** not closed become unassigned;
  - they go **on the bench** (inactive, Phase 185) of the projects they are a member of, except the projects they manage: the project manager stays an active member (as Phase 185 requires), as a change's manager stays with the person (Phase 301). Those projects then show on their page's "Still with this person" no more (it is for technicians), so change the manager first where needed.
- **Left as they are:** finished tasks and milestones, and projects in the trash with their work.
- **History:** each project records each change ("Task updated", "Milestone owner changed", "Member status changed") with the reason "Technician changed to requester" (from Phase 329 each milestone's own history records its owner change too). As in Phase 301 it is one bulk step: no notices go out and the projects' rules do not run.
- **The page** says how many were unassigned and benched: "Now unassigned: 1 request(s), 0 problem(s), 0 change(s), 2 project task(s) and 1 milestone(s). On the bench of 1 project(s).", and the confirmation names the project work.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** a technician with an open and a completed task, an open and a closed milestone, a project they manage and a membership of a project in the trash is changed: the open task and milestone become unassigned, the finished ones and the trashed project's task stay; they are benched on the project they work on but stay active where they manage and on the trashed project; each change is in the project's history with the reason. Phase 301's test now expects the project counts too. With the old code it fails.
  - **A browser test:** a technician owning a project task and milestone is changed to a requester; the confirmation names the project work, the page counts one task and one milestone, and both are then unassigned. With Phase 325's code it fails: the page has no project counts.
  - **Phase 301's browser test** now expects the longer message; it and the user-page tests (Phases 300 and 324) still pass on a production build.

## Phase 327 — Changing a technician to a requester also hands back their tasks and releases

After Phase 326, "Change to requester" still left two kinds of work with the person (Phase 301's open note): the releases they engineer (who builds and deploys a release, as a change's owner does a change) and their tasks on requests, problems, changes and releases. A requester can work on neither. The rule of Phases 301 and 326 (what is not finished becomes unassigned) now covers them too.

- **In the same step** (`changeToRequester`):
  - the **releases they engineer** that are not completed lose their release engineer; completed ones keep them as a record;
  - their **request tasks** and **problem, change and release tasks** not completed or canceled become unassigned.
- **Left as they are:** a release's manager (as a change's manager stays, Phase 301), finished tasks and releases, records in the trash, and approvals (requesters can approve).
- **History:** each release records "Release engineer: Name → empty", each request "Task updated" with the task and who no longer owns it, and each problem, change and release "Task updated" likewise, all with the reason "Technician changed to requester". As before, no notices go out.
- **The page** counts them: "Now unassigned: 1 request(s), 0 problem(s), 0 change(s), 1 release(s), 3 task(s), 0 project task(s) and 0 milestone(s). On the bench of 0 project(s).", and the confirmation names them.
- **No migration and no new setting.**
- **Tests:**
  - **Integration:** a technician engineering an open and a completed release and managing a third, with open, completed and trashed request tasks and open, in-progress and canceled tasks on a problem, a change and a release, is changed: the open release and the four open tasks are unassigned, the rest stay; the histories say so with the reason. Phases 301 and 326's tests now expect the two new counts. With the old code it fails.
  - **A browser test:** a switched-off technician with an open request task (Phase 314's set-up) is changed to a requester; the confirmation names their tasks, the page counts one task, and the task is then unassigned. With Phase 326's code it fails: the confirmation does not name them.
  - **Phases 301 and 326's browser tests** expect the longer message; they and the user-page tests (Phases 300 and 314) still pass on a production build.

## Phase 328 — A service request's answers are not put back by a page opened before they changed

A service request's answers (its service's questions) are changed in two places: the requester's edit form in the portal and the console's Edit resources on the request's Details tab. Each sends every answer it shows. Phase 276's note left a gap: the portal compared its answers only after its check, so a page opened before a technician changed an answer put the old one back without a word. The console's Edit resources had no check at all, so a technician's page opened before the requester's portal edit did the same the other way.

- **The portal's edit form:** its answers are now compared before the check and all count, as the form sends every answer. A save that would change an answer someone changed after the page opened is refused, as for its other fields (Phase 276).
- **Edit resources** now sends the page's mark, as the side panel does (Phase 272). A save that would change an answer someone changed since is refused in the same way: the requester in the portal, or another technician here. That includes an answer the page only sends back unchanged.
- **The refusal** is the one the edit pages show: "This request was changed after you opened this page.", a line per answer ("Laptop model: changed to Large by Meera, …"), "See it as it is now", and "Save anyway". What the person typed stays.
- **Not refused:**
  - a change since to anything other than an answer (Edit resources sends only answers);
  - giving the same answer the other person gave;
  - an answer to a question taken off the service, which neither form sends (Phase 281 keeps it).
- **History:** Edit resources now records each answer as the portal does (`answer.<question>`, `answerField` in `src/lib/requests/catalog.ts`). Before, it recorded the question's bare id, so the two did not match. A question whose id was a request field's name ("subject") was also taken for that field, and could refuse an edit page's save of the real field. Entries recorded before this change keep the bare id: a page opened before the update does not see an answer changed before it.
- **Locking:** a checked Edit resources save locks the request row first, so of two Edit resources saves at once the second sees the first. A portal save takes no lock before its check (as on the other edit forms, Phases 273–276), so it and an Edit resources save at the same moment can still miss each other.
- **Not built:** ~~the portal refusal's wording (it names people as the console does, Phase 276)~~ (built in Phase 336), and the request page's mark, which is still taken just after the request is read (Phases 272 and 303), as before.
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests:**
    - **The portal:** a portal page opened before a technician's resources change is refused and saves nothing. Saving anyway puts the requester's answer back. Giving the technician's answer, or one to a question since taken off the service, saves.
    - **Edit resources:** it is refused after the requester's portal edit and after another technician's change (also for an answer only sent back). A change since to the subject alone does not refuse it, and saving anyway works.
    - **History:** the resources' history records `answer.subject` for a question named "subject", and a console edit opened before it still renames the request.
    - **Old code:** five of the eight fail.
  - **Browser tests,** one each way: the requester's portal edit, opened before a technician's Edit resources, is refused naming the change and then saved anyway; Edit resources, opened before the requester's portal edit, likewise; a second save from the same open form then goes through (it is not refused for the person's own first save). With the old code both fail: no refusal is shown.
  - **Other browser tests** still pass on a production build: Phase 276's edit forms and portal edit, and Phase 281's resources.

## Phase 329 — A milestone's history records what the project's rules and Change to requester do to it

Three saves change a milestone without going through its own save, so its history said nothing:
- a project's start moved with auto-schedule on moves its milestones' dates;
- a project closed with auto-close on closes its open milestones;
- Change to requester (Phase 326) takes the person off the milestones they own.

A milestone edit page opened before one of them compared its fields with that history (Phase 276), found nothing, and put the old dates, the open status or the old owner back without asking.

- **Each milestone changed** now gets an "Updated" entry in its own History, field by field as its edit records them, by the person whose save made the change, with the reason:
  - "Moved with the project's schedule (auto-schedule)": Schedule start and Schedule end;
  - "Closed with the project (auto-close)": Status and, where it had none, Actual end;
  - "Technician changed to requester": Owner.
- **The milestone's edit page** therefore asks before replacing them, with the box of Phase 276 ("Schedule start: changed to … by Meera, …", "See it as it is now", "Save anyway").
- **Not recorded, as before:**
  - a milestone already closed, which auto-close leaves alone;
  - tasks moved or completed by the same rules (task saves record no field changes yet, Phase 276);
  - hours added up from the tasks, which the milestone form does not send while that rule is on.
- **The labels** of a milestone's fields now live with the project's rules (`MILESTONE_FIELDS` in `src/lib/projects/rules.ts`), so its edit and the rules record the same names; the milestone save uses them as before.
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests:**
    - **Auto-schedule:** a project's new start moves its milestone and records both dates by the person who moved it. A milestone page opened before is refused, naming both dates; one opened after saves, and saving anyway moves it back. Without auto-schedule nothing moves and nothing is recorded.
    - **Auto-close:** closing the project closes its open milestone and records the status and actual end. A milestone closed before is not recorded again. A page opened before is refused, naming the status.
    - **Change to requester:** a milestone of a project the person manages loses its owner and records it. A page opened before is refused instead of giving it back.
    - **Old code:** the three recording tests fail; the one where nothing moves passes on both.
  - **A browser test:** a milestone's edit page is open while another tab moves its project's start. The milestone's History says it moved with the project's schedule, and the first tab's save is refused, naming both dates, with the typed title kept. With the old code it fails: nothing is in the history, and without that check the save goes through with no refusal.
  - **Other browser tests** still pass on a production build: Phase 276's edit forms, Phase 147's project rules and Phase 326's Change to requester.

## Phase 330 — Saving a milestone keeps the time its actual end was stamped

The milestone form shows each date as a day and sends back that day's midnight. Closing a milestone stamps its actual end with the time of day, and the "actual time from the tasks" rule can do the same to its actual start. Any later save of the form, even one that only renamed the milestone, put midnight back in place of that time, and the milestone's History recorded "Actual end" as changed (Phase 276 noted it as not built).

- **A date sent as the same day** as the one stored now keeps the stored time. This covers Schedule start, Schedule end, Actual start, Actual end and Projected end, so the History records only what was really changed.
- **Taken as sent, as before:**
  - another day;
  - a date cleared on the form;
  - a precise time sent by code rather than the form.
- **Order of the steps:** this happens before the edit page's check (Phase 276), before auto-schedule works out how far the tasks move, and before the completed-milestone check. None of them sees a date the person did not touch.
- **The day compared** is the one the form draws, the UTC day. The milestone page shows its dates as days in the viewer's zone. For a close late in the day, the two can differ by one, west and east of UTC. **Not changed here.**
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** the same day sent as midnight keeps the stored time. Another day, a cleared date and a precise time are taken as sent. A date not sent is left alone.
  - **Integration tests:**
    - **Renaming:** a milestone with a stamped actual end and actual start is saved through the form, renamed. Both times stay, and the History entry lists only the title. Saving it again untouched records nothing.
    - **A real close:** a milestone closed with Close keeps its actual end when its description is saved.
    - **Typed dates:** another day is saved as that day and recorded; a cleared actual end is cleared.
    - **The edit page's mark:** a page opened after the close saves without asking. A page opened before the close is still refused, naming Actual end.
    - **Old code:** the renaming and real-close tests fail, with the time put back as midnight.
  - **A browser test:** a closed milestone with an actual end at 15:45 UTC is opened for editing. The form shows that day, the milestone is renamed and saved. The actual end keeps 15:45, and the History entry lists only the title. With the old code it fails: the actual end comes back as midnight.
  - **Phase 329's browser test** still passes on a production build.

## Phase 331 — The portal's edit page no longer shows when the request last changed

The requester's edit page in the portal (Phase 276) carries a hidden mark: the time of the request's newest history entry. It lets a save ask before replacing a change made after the page was drawn. Anyone reading the page source could see when the request last changed, even by a step the requester does not see, such as a note, an assignment or an approval.

- **The mark is now sealed** with the server's key, the one that already keeps the mail servers' passwords and two-factor sign-ins (SETTINGS_SECRET_KEY). The page source holds an unreadable value, sealed afresh each time the page is drawn.
- **A save** opens the mark and checks it as before: a page opened before someone else's change to a field it sends is still refused, naming the change, until the requester ticks "Save anyway".
- **A mark that cannot be opened** reads as no mark, so the save is not checked, as with a page that sent none:
  - one sealed with another key, after the key was changed;
  - one that has been altered.
- **Without a key** set on the server, the page carries the time it was drawn instead. It is nothing the requester does not know. A change still being saved while the page is drawn is then taken as seen, which the newest entry's time would have caught.
- **The console's edit pages** keep the plain mark: technicians see the history anyway. A plain mark is still read, so a portal page drawn before the update saves as before.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:**
    - **Sealed:** the mark holds no time and reads back to the same time. Two marks of the same moment differ.
    - **Unreadable:** another key, an altered mark or a mark that is not base64 reads as none.
    - **Without a key:** the mark is the time the page is drawn.
    - **Plain marks** are still read.
  - **Integration tests:**
    - **Refused:** a portal save carrying the sealed mark is still refused when a technician changed the subject after the page was drawn, and nothing is saved.
    - **Saved:** it saves when nothing it sends changed since.
    - **Old code:** the file does not load, since the old code has no way to seal a mark.
  - **A browser test:** the requester's edit page holds a sealed mark, with no time in it. With the old code it fails: the mark is the newest entry's time.
  - **Other browser tests** still pass on a production build: Phase 328's (the portal's sealed mark still refuses a stale answer) and Phase 276's.

## Phase 332 — Day fields read as the day typed, in the History and the edit pages' refusals

Some fields hold a day, not a moment: a date box on the form, kept as that day's midnight UTC. The History showed such a value as a date and time in the viewer's zone ("14 Jan 2027, 5:30 am"), which reads as the day before west of UTC (Phase 276 noted it for purchase orders). An edit page's refusal (Phases 273–276) wrote any date as the stored text: "Required by: changed to 2027-01-14T00:00:00.000Z".

- **The day fields,** record by record (`DAY_FIELDS` in `src/lib/history-values.ts`):
  - **Purchase orders:** Required by, Expected by;
  - **Contracts:** Starts, Ends;
  - **Assets:** Purchase date, Warranty ends;
  - **Software licences:** Purchased, Expires;
  - **Projects:** Starts, Ends, Projected end;
  - **Milestones:** Schedule start, Schedule end, Actual start, Actual end, Projected end.
- **In the History** (the record pages' History tab), such a field kept at midnight UTC shows the day alone, the same in every zone ("14 Jan 2027", in the desk's date format).
- **Still a moment:** a day field carrying a time keeps it, shown in the viewer's zone as before. That covers a milestone's actual end stamped by Close (Phase 330) and an order's date copied with a time. Other records' dates (requests, problems, changes, releases) are moments and are shown as before.
- **The refusal** writes a changed value as the History does: "Required by: changed to 14 Jan 2027 by Meera, …" for a day, and the date and time in the person's zone for a moment ("Due by: changed to 14 Jan 2027, 3:00 pm …").
- **On the record pages,** the asset page's Warranty ends, Purchased (Financials) and its Contracts tab's end dates, and the licence page's Purchased / expires, now show the day kept, not the viewer's day of it. The other pages already showed these as days.
- **What the history stores is unchanged,** so entries written before read as days too.
- **Not built:**
  - **Loans:** ~~an asset loan's return date is kept as 23:59 of the day in the server's zone, not as a day, and is still shown as the viewer's day of it (the asset and the portal's My assets pages).~~ Built in Phase 335: read in the lender's zone, kept a moment.
  - **Tasks and solutions:** their saves record no field changes, so their History has no dates to show (Phase 276).
  - **Additional fields of the Date type** are kept as text ("2027-01-14") and already read as typed.
  - **The milestone form** draws its dates as UTC days (Phase 330), unchanged.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:**
    - **The fields:** each record's day fields are named; the same name on a change, another field and no record are not.
    - **A day:** midnight UTC in a day field reads "14 Jan 2027" in New York, Kolkata and Auckland.
    - **A moment:** a stamped actual end keeps its time; midnight UTC in another field reads as a date and time in the zone ("13 Jan 2027, 7:00 pm" in New York).
    - **Text:** text, text that only begins like a date and an empty value are not dates.
    - **The refusal:** a Required by reads as the day in New York; a request's due date as its time in Kolkata.
  - **Integration tests:**
    - **A purchase order:** a stale save is refused, naming "Required by: changed to 14 Jan 2027", and the history keeps the value as before.
    - **A milestone:** a stale save is refused naming the schedule start as a day and the actual end stamped by Close with its time.
    - **Old code:** both refusals write the stored text.
  - **A browser test:** an order's edit page, opened before another tab set Required by, is refused, naming the day with no time. Saved anyway, the History lists both changes as days. The checks accept any date format the desk uses. With the old code it fails: the refusal shows "2027-01-14T00:00:00.000Z" and the History "…, 5:30 am".
  - **Other browser tests** still pass on a production build: Phases 276, 329 and 330.

## Phase 333 — An order whose currency became the base currency keeps it

The order form lists the base currency as its empty choice ("EUR (base currency)") and the other currencies (Setup > Currencies) after it. An order with no currency stored is in the base currency. An order raised in a listed currency keeps its code, "EUR". When EUR later became the base currency (Operations settings) and was taken off the list (the list refuses the base currency), the form had no "EUR" choice. Phase 276 noted that its next save then stored no currency and recorded "Currency: EUR → empty". Since then, a select keeps a stored value it does not list, so the form kept "EUR" but showed it as "Current choice (not in this list)". Choosing "EUR (base currency)" instead cleared the code and recorded the change. From then on the order followed the base currency: changing the base again would have changed the currency of its amounts.

- **The form** shows such an order's currency as the base currency's choice, "EUR (base currency)" (`src/app/(console)/purchases/purchase-form.tsx`).
- **A save posting the base currency's empty choice** for an order whose stored code is the base currency keeps the code (`savePurchase` in `src/lib/purchases/service.ts`). This also covers a page drawn before this change and saves made by code:
  - the History records nothing for the currency;
  - the edit page's check (Phase 276) sees no change to it;
  - the order stays in EUR if the base currency moves on.
- **As before:**
  - an order with no currency stays in the base currency;
  - an order in another currency moved to the empty choice changes to the base currency, and the History says so;
  - choosing the base currency's own code, as a page or code may post it, stores it.
- **Not built:**
  - an order with no currency stored (raised in the base currency of its day) still follows a later change of the base currency, as its amounts are kept without a code; changing the base currency with orders on the desk is left to the person doing it;
  - a new order made from such an order (Duplicate) or from a template holding the base currency's code is saved with no code, as the base currency.
- **No migration and no new setting.**
- **Tests:**
  - **Integration tests:**
    - **Kept:** an order whose stored code is the base currency, saved with the empty choice and a new title, keeps its code; the entry lists the title alone.
    - **Stale page:** another person's save of the notes with the empty choice records the notes alone, and a page opened before it saves its title without being refused.
    - **As before:** an order in no currency stays so; one in another currency moved to the empty choice changes and records the currency; the base currency's code chosen is stored.
    - **Old code:** the two "kept" tests fail: the code is cleared and the entry lists the currency.
  - **A browser test:** an order stored in the base currency's code opens with "(base currency)" chosen, is renamed and saved. It keeps its code, and the History lists the title and no currency. With the old code it fails: the form shows "Current choice (not in this list)".
  - **Other browser tests** on the order form still pass on a production build: Phases 276, 277, 320, 325 and 332.

## Phase 334 — A stale edit page of someone who may not assign no longer stops on the assignment

Someone who may edit a record but not assign it gets the assignment on their edit page as it was: hidden fields on problems and releases, the role fields left as they are on changes, the technician and group on a request's form, the project manager on a project's. When someone assigns the record after that page was drawn, the page sends the old assignment back. The save then stopped on "You cannot change who this problem is assigned to." ("… who works on this change / release", "You do not have permission to assign requests.", "Only the project manager can hand the project to someone else."), though the person had changed nothing of it. Save anyway did not help, as Phases 274 and 275 noted; reloading did.

- **The rule** (`skipStale` in `src/lib/edit-collisions.ts`): among the assignment fields, one the page sent different from the record now, and changed in the record's history after the page's mark, is the page's old value. It is taken out of the save, so the record keeps the new assignment and the rest of the page is saved.
  - **The mark** is read even when Save anyway is ticked (`pageMark`): saving anyway replaces others' changes with the page's values, it gives no rights the person lacks.
  - **Still refused:** an assignment field the page sent different from the record when nobody changed it since the mark. That is a choice the person may not make.
  - **No mark** (a form without one): nothing is taken out, as before.
- **Where:**
  - **Problems:** the technician and group (`saveProblem`). The check now looks only at the fields the page sent.
  - **Changes:** the built-in roles and the group (`saveChange`).
  - **Releases:** the built-in roles and the group (`saveRelease`).
  - **Requests:** the technician and group on the edit form (`skipStaleAssignment` in `src/lib/requests/patch-permissions.ts`), for someone the request's scope does not let assign. The form lets them pick a technician too. A pick of theirs on a field reassigned since is dropped the same way, without a message: they could not make it anyway.
  - **Projects:** the project manager, for someone who may not manage the members.
- **As before:**
  - people who may assign are not affected;
  - the stale-page check of Phases 273–275 runs on what is left;
  - closing rights ("You cannot close problems.") are unaffected: a stale page sends the old status, which is no closing.
- **Not built:**
  - **Custom change and release roles:** their fields are not on the page of someone who may not assign, so they send nothing and are never stopped. Unchanged.
  - **The Assign popover and the request's side panel** send only what was changed (Phase 272); they are not edit pages.
- **No migration and no new setting.**
- **Tests:**
  - **A unit test:** the page's mark is read from a form whose person ticked Save anyway.
  - **Integration tests:**
    - **Run for a problem, a change, a release and a project:**
      - **Reassigned since:** the field is taken out, and the rest saves with the page's mark, keeping the new assignment.
      - **Kept:** an assignment nobody made since (the person's own choice), a field sent as it is now, and a page with no mark.
    - **A request:** the technician given since is taken out for someone who may not assign, and the save keeps it. Nothing is taken out for someone who may assign, nor a technician nobody gave since.
    - **Old code:** the helpers do not exist.
  - **Browser tests:**
    - **A problem:** a technician who may edit problems but not assign them has the edit page open; an administrator assigns E2E Tech. Their new title is saved and E2E Tech stays.
    - **A request:** the same for E2E Editor (edits requests, may not assign) on a request's edit form.
    - **Old code:** both fail: the saves stop on "You cannot change who this problem is assigned to." and "You do not have permission to assign requests."
  - **Other browser tests** on these edit pages still pass on a production build: Phases 273, 274, 275 and 278.

## Phase 335 — A loan is due back on the day picked, in the lender's zone

An asset is lent until a day: the Lend form's "Due back" and Extend's "New due date" are date boxes. The loan is due by the end of that day, 23:59. The day was read in the zone the server process runs in, not the person's. On a server running in UTC with the desk in India, a loan picked for 14 January came due at 23:59 UTC, which is 05:29 on 15 January in India. The asset page, the portal's My assets and the reminders then showed and sent the 15th, and the loan turned overdue five and a half hours late. Phase 332 noted it.

- **The day picked** is now 23:59 of that day in the zone of the person picking it: their own (My account), else the desk's (`loanDueAt` in `src/lib/assets/loan-dates.ts`), as the date-and-time fields are read. The server's own zone no longer matters.
- **The date boxes** draw their days in the viewer's zone too:
  - Lend's default is today plus the default loan length (Asset settings), counted in that zone;
  - Extend's default is the due day plus that length, and its earliest day is the day after the due day (the due day itself was refused).
- **Shown** on the asset page (badge and Loans tab) and in the portal's My assets as the day in the viewer's zone, in the desk's date format. The old pages cut the date and time format at its comma, which left a time in the formats without one.
- **The mails** (lent, extended, returned, due back, and the department ones) give the due day as each reader reads it: their own zone and format, else the desk's. They gave the UTC day as "2031-01-15".
- **The History** ("To Meera, due 2031-01-14", "Due 2031-01-20") names the day as the lender picked it.
- **A due day is a moment,** not a day kept apart from zones: the loan turns overdue when that day ends where it was picked. Someone in another zone reads the day it then is there; in Auckland, a loan due at the end of the 14th in India reads the 15th.
- **Not built:** loans made before keep the moment they were stored with. One made on a server whose zone differs from its lender's still shows the day after (or before) until it is extended or returned. Reports list the due date and time as stored.
- **No migration and no new setting.**
- **Tests:**
  - **Unit tests:** the end of the 14th in India, Auckland, New York and UTC, each reading back as the 14th; what is no day; a moment's day in a zone; days later by the calendar.
  - **Integration tests:**
    - **Lent in New York** for the 14th: due at 04:59 UTC on the 15th. The borrower's mail and due notice read the 14th; a technician in Auckland told of it reads the 15th. The History says "due 2031-01-14".
    - **Extended** to the 20th: the mail reads the 20th and the History "Due 2031-01-20".
    - **Older tests** of loans and their mails (Phases 35, 51 and 66) still pass.
  - **A browser test:** a technician whose own zone is Auckland lends an asset to a department until 14 January 2031. It is due at 10:59 UTC (23:59 in Auckland), the page shows "On loan until" the 14th, and Extend starts on the 15th. With the old code it fails: the loan is stored at 18:29 UTC (23:59 in the development server's zone, India).
  - **Other browser tests** on loans still pass on a production build: Phases 23, 35, 51 and 66.

## Phase 336 — The portal's refusal names people and statuses as the portal does

The requester's edit form in the portal is refused when it would replace a change made after it was opened (Phases 276 and 328), naming each change. It named them as the console does. The requester's own save from another tab read "by Asha" (their own name), a change made by automation "by The system", and a status that stops the clock by its console name ("On hold"). The portal's History says "You", "Service desk" and "Waiting" for the same entries. Phases 276 and 328 left this open.

- **The portal's refusal** (`PortalVoice` in `src/lib/edit-collisions.ts`, passed by the request's save for portal saves) now speaks as the portal's History does:
  - **the requester's own change** is "by you": "Subject: changed to Scanner on floor 3 by you, 3 Dec 2026, 4:10 pm.";
  - **a change by the system** (a business rule, a workflow), or by someone no longer known, is "by the service desk";
  - **a technician** keeps their name, as in the History;
  - **a status** reads as requesters see it: "Waiting" for one that stops the clock, as the History shows it (`requesterStatusName` in `src/lib/portal-history.ts`, which the History tab now shares). A status appears only when the requester view lets them change it (Phase 113).
- **The console's refusal** is unchanged: it names the requester by name and an automation "The system".
- **No migration and no new setting.**
- **Not built:** the request page's mark is still taken just after the request is read (Phases 272, 303 and 328). A change saved in between is then taken as seen. No test can make that moment happen on demand, so it is left as it was.
- **Tests:**
  - **Unit tests:** on the portal, the requester's own change is "you", a system change and one by someone no longer known "the service desk", a technician by name, and a paused status "Waiting"; the console's wording is unchanged. The requester's status names: "Waiting" for a paused status, Resolved and the others by name.
  - **Integration tests:**
    - **The portal's refusal:** after the requester's own save from another page ("by you"); after an automation's change to the subject ("by the service desk"); after a technician paused the request, the page sending the old status back ("Status: changed to Waiting by P336 Tech").
    - **The console's refusal:** for the same kinds of change it names the requester, "The system" and the status's own name.
    - **Old code:** the three portal tests fail; the console test passes.
  - **A browser test:** the requester opens the portal edit form in one tab and saves another subject from a second tab. The first tab's save is refused "Subject: changed to … (B) by you". With the old code it fails: the refusal reads "by E2E Requester".
  - **Other browser tests** on the edit forms' refusals still pass on a production build: Phases 273, 276, 328 and 331.

## Phase 337 — Technicians from people already in the desk

- **Technicians > Add from existing people** lists the requesters (people synced from Microsoft Entra ID or created from email), with a search. "Make technician" opens the technician form for that person; saving it turns the requester into a technician, keeping their history.
- **New technician** refuses an address that already belongs to a requester, and points to Add from existing people.
- **Tests:** a browser test adds a requester, is refused on New technician with their address, then makes them a technician from the list.

## Phase 338 — Automatic senders that raise requests

Mail from machine addresses (noreply@, postmaster@...) and mail marked automatic is skipped, so two systems cannot answer each other forever. A monitoring system's alerts arrive exactly like that ("Problem: Windows: High memory utilization" from noreply@), and the support team wants them as requests, as the old helpdesk logged them.

- **Setup > Mail server settings > Incoming settings > "Automatic senders that raise requests":** one address per line, or "@domain" for every address there (commas and spaces also separate them; at most 50). A listed sender's mail passes the automatic-mail checks and becomes a request, or a reply on one, like anyone's. The sender check (Phase 161) still applies, and mail from the desk's own addresses is still never a request.
- **The desk never emails them:** the outbox leaves out listed senders and every machine address (noreply@, no-reply@, donotreply@, do-not-reply@, postmaster@, mailer-daemon@), the same way it leaves out ".invalid" addresses (Phase 252). Nobody reads them, and mail to them only came back as a bounce. A mail whose every recipient is left out is not queued.
- **No migration:** the list is part of the mail settings and starts empty, so nothing changes until an address is added.
- **Each alert is its own request:** a "Resolved" alert does not close the "Problem" request it follows, as in the old helpdesk.
- **Tests:**
  - **Unit tests:** an address, or every address of an @domain (not a subdomain, not a look-alike domain), is on the list; a listed sender's automatic mail passes, unlisted machine mail and the desk's own address do not.
  - **Integration tests:** an alert from noreply@ is skipped, then becomes a request once its domain is listed, with no mail queued back to it; the outbox drops machine and listed addresses from To, Cc and Bcc and queues nothing when no one is left; Setup saves the list one per line, lower-cased without duplicates, and refuses what is not an address or @domain.

## Phase 339 — Requester portal quick wins

A comparison of the requester portal with the reference (its Requester Portal settings, read live, and its published notes) found five small gaps. All five are built here; no migration.

- **Approvers open the request:** on My pending approvals, a requester who is asked to approve a request (or was handed that approval) now has a link to it, as the reference's "View details". The same holds for everyone the Approvals page lists the approval for: a person covering the approver through My account delegation, leave or an organization role, while that cover runs. It opens the request in the portal on its Approvals tab, read only: replying, closing, cancelling and editing stay with the requester. A note says "You can read this request because you are asked to approve it", and while the approval waits on them a band links back to the Approvals page to decide. Technicians still open the console's request.
- **Why someone else can read a request:** the note on a request page read by someone other than its requester used to say "raised in your department" in every case. It now names the reason: named to fill in its details, asked to approve it, shared with them, raised by someone who reports to them, or their department.
- **My team's requests:** a manager allowed to see their direct reports' requests (the user's "sees reportee requests" setting) gets a "My team's requests" view in the portal's request list, with a Requester column. Before, those requests could only be opened by search or address. No view without the setting or without direct reports.
- **Knowledge base by topic:** the portal's Solutions page has the topic tree on the left, as the catalog has its categories. Each topic counts the articles the requester may read in it and in every topic below it; topics with nothing to read are left out, and "Other articles" holds those under no topic. A topic shows its own articles and those below it, and a search keeps to the topic picked.
- **Popular solutions on Home:** the portal home shows the five most read articles the requester may open (by views, then helpful votes), while the knowledge base is on for requesters. With all four widgets the home lays them out two, then four, to a row.
- **The portal's top bar:** it showed a fixed "SVNT Help Center" and an "S" badge. It now shows Setup > Portal settings > "Portal title", or the instance name when that is blank, beside the instance logo (Setup > Instance settings), as the console's top bar does. The setting starts blank, so the portal now shows the instance name until a title is entered.
- **Tests:**
  - **Unit tests:** the topic tree nests topics, counts each with everything below it, leaves out empty topics, opens the branches holding the topic picked, and adds "Other articles".
  - **Integration tests:** the approver and the person handed the approval can read the request, nobody else can, and neither can act on it; someone covering the approver through My account delegation can read it while the delegation runs and not after (this case fails on an approver rule that looks only at the approver and the person handed the approval); the reasons in order; the team view only with the setting and direct reports; per-topic counts of what a requester may read, a topic's articles by reads, the loose articles; the portal title setting.
  - **Browser tests:** a requester approver opens the request from Approvals and goes back to decide (the approval is removed afterwards, and so is the test article); the team view appears once the colleague is the requester's manager with the setting; a topic and the most read article on Home; the portal title from Setup, then the instance name.

## Phase 340 — Requester custom views

The reference lets requesters create custom views of their requests. Built here with the console's custom view builder (Phase 173), cut down to the requester; no migration (views are kept in SavedView under their own list name, `portal-requests`, apart from the console's).

- **The builder:** the filter icon next to the title on the portal's request list opens it: a name, "all" or "any" of the conditions, Apply to see the result, Save to keep it. The columns are only what a requester already sees on a request: Subject, Description, Request type, Open or closed, Status (in the portal's words, so "Waiting" covers every status that stops the clock), Template (those the person may use), Technician, Requester, Created and Last updated. No groups, sites, priorities or categories.
- **Private:** every view belongs to the person who made it ("Only you see this view"). It is listed under My views in the view menu, with Edit and Delete. Nobody else can list, open, change or delete it; a link to it shows them "That view is gone".
- **Never wider:** a view only narrows the requests the person may read anyway (their own, shared with them, asked to approve, their department's or team's when those are on). A condition written into the address by hand on a console column is left out, with a note saying so.
- **Not built:** the reference's release notes mention "Requests Approved by Me" and "Rejected by Me" filters for requesters, but that could not be confirmed, so they are left for later.
- **Tests:**
  - **Integration tests:** the columns offered and the status wording; a view never shows another person's request (this fails when the read bound is removed); an address condition on a console column is dropped; open, closed and "Waiting"; privacy between two requesters; names and conditions required.
  - **Browser test:** a requester applies conditions, saves the view, edits it to "any" of two, another requester cannot open it, and it is deleted.

## Phase 341 — Everything issued to a requester on the portal's Assets tab

The reference's Assets tab is one place for everything allocated to the person: their assets, consumables, software licences and loaned assets, with a filter by acknowledgement status. Ours listed only assets. No migration.

- **Views:** the view menu offers My assets, Loaned to me, Consumables given to me and My software licences.
- **My assets** keeps the receipt bands and Report an issue, and gains a receipt filter: All, Waiting for you, Confirmed, Not with you, and Not asked (no acknowledgement requested). An asset lent to the person is listed here too (lending makes the borrower its holder), with its return date.
- **Loaned to me:** only the lent assets, with the day each was lent and when it is due back.
- **Consumables given to me:** each issue at the amount it gives now (a later change to the issue counts; an issue taken back to nothing is left out), the day it was given, and the request it was given for when that request is the person's own. Issues to a department are not listed.
- **My software licences:** the software, the licence, when it was allocated and when it expires. Only licences allocated to the person by name; a licence allocated to a computer they hold is not listed. The licence key is never read for this page.
- **Department and team views:** built in Phase 342.
- **Tests:**
  - **Integration tests:** the person's assets only, lent ones with their return date, each receipt filter; consumable issues with increases and decreases, taken-back ones left out, and other people's and departments' issues left out; the request link only for the person's own request; licences by name only, never the key (fails when the loader returns the licence row whole), not a computer's.
  - **Browser test:** the receipt filter, the consumable at its changed amount, and the licence without its key.

## Phase 342 — Department and team assets on the portal's Assets tab

The reference's Assets tab has extra filters for department heads and reporting managers: the items of their department or team. No migration.

- **Who gets them:** "My department's assets" only for the head of a department (Setup > Departments > Head); "My team's assets" only for someone with direct reports who may see their reports' requests (the Phase 339 rule). Nobody else sees the views, and asking for one in the address shows the person's own assets instead.
- **My department's assets:** for each department the person heads, the assets assigned to it, the assets its members hold, and the assets lent to it and not yet returned (the department is shown as the holder, with the return date).
- **My team's assets:** the assets the person's direct reports hold. The manager's own are on My assets.
- **Read only:** asset, product, holder, department (department view), return date and receipt. The receipt is the current holder's answer only; a former holder's confirmation is not shown. No serial number, no confirm buttons and no Report an issue; changes go through a request.
- **Tests:**
  - **Integration tests:** the department view only for the head (not for a member or the head of another department), the team view only with the permission; the department's assigned, members' and lent assets, without someone else's, a returned loan or a deleted asset; only the current holder's receipt; the reports' assets without the manager's own. Each of the four checks (head, permission, holder's receipt, loan returned) was removed in turn and a test failed.
  - **Browser test:** a department head opens the view and sees the assigned printer and the lent projector with no confirm or report buttons; after the headship ends, the address falls back to My assets.
## Phase 343 — Approve and Reject buttons in approval emails

The reference's request approval emails can carry Approve and Reject buttons instead of only a link to the approvals list. Ours linked to My approvals. One migration (upgrades stored templates; no schema change).

- **The buttons:** the "Approval requested", "Approval reminder" and "Requester answered" emails to approvers show Approve and Reject buttons (in the plain-text mail, the two links), then a link to all the approver's approvals. Admins can place them in any request email template with `{{approval.buttons}}`, or use `{{approval.approveLink}}` and `{{approval.rejectLink}}` on their own.
- **What a button does:** it opens My approvals with that request's approval first, highlighted, and the decision chosen. The approver signs in if needed (the form or Microsoft sign-in returns to the same address) and presses Submit decision, with a comment if they like. Opening the link records nothing: mail scanners open every link in an email.
- **No authority in the link:** the page lists only the signed-in person's own pending approvals (their own, those they cover, those delegated to them). Someone else who opens a forwarded link sees only "Request N has nothing waiting for your decision"; the page never looks the request up by number. Our choice over the reference, whose forums report that a forwarded approval email let someone else decide.
- **Stored templates:** the migration gives the three emails the new wording only where the stored text is still exactly the old default; a template an admin changed is left alone (add `{{approval.buttons}}` to it by hand).
- **Not built:** buttons in problem, change and release approval emails (they still link to the record), and approving by replying to the email. (Phase 348 adds the buttons to problem, change and release approval emails.)
- **Tests:**
  - **Integration tests:** the approval email's text has both links and its HTML both buttons, and sending it decides nothing; the buttons come from the request number only, whatever values the template is given; the three default templates; the migration upgrades the old default and leaves a changed template alone; the address gives only a request number and a known decision; the request's approval goes first and a request not among the person's approvals is found nowhere. Removing the button path, the migration's "still the old default" check, or the decision check each fails a test.
  - **Browser tests:** signed out, the Reject link goes through sign-in to the approval with Reject chosen, still pending until Submit decision, then rejected; a person who is not the approver opens the link and sees nothing of the request, and it stays pending.
## Phase 344 — Portal home pages per user group

The reference's Requester Portal Customization lets an admin build portal home pages and give each user group its own. Our portal had one home for everyone, its widgets following the portal tabs. One migration (the PortalPage table).

- **Setup › Self-service portal › Portal home pages:** a list of pages with who gets each, its widgets, its order and whether it is on, with Preview, Switch on/off, Set as default (or Not default), Copy and Delete. New page and Edit set the name, description, user groups, a position (or Not shown) for each widget (My summary, Announcements, Popular solutions, My assets), 1 to 4 widget columns, the order number, and whether the welcome card with the search and the shortcut cards show.
- **Who gets which page:** a requester gets the first switched-on page, lowest order number first (then by name), shared with one of their user groups; otherwise the switched-on default page; otherwise the standard home, exactly as before. A page that is neither the default nor shared with a group reaches no one. Setting a page as the default clears its user groups and takes the default from any other page; a switched-off default falls back to the standard home. A copy starts switched off and not the default.
- **Layouts never widen access:** a page only chooses and orders widgets. A widget still shows only when the portal would show it anyway (its tab on in Portal settings; for Popular solutions, the knowledge base on in the portal), and its content is the same as on the standard home.
- **Preview:** someone who may manage the portal opens /portal?page=<id> to see any page, on or off, with a note that widgets follow their own access. Anyone else's ?page= is ignored.
- **Removed user groups:** a deleted group's id stays on the page and never matches; the list shows it as "(removed group)", and the next save drops it.
- **Not built:** the reference's drag-and-drop (GUI-based) builder with panels, buttons, lists and snippets; its HTML code editor and visual templates; URL widgets (pages embedded from other sites, which the app's content security policy blocks); pages for customers (the reference's ESM customers).
- **Fixed alongside:** the Phase 343 integration test used a regular-expression flag the project's TypeScript target rejects, which would have stopped a production build.
- **Tests:**
  - **Integration tests:** a group page beats the default and the order number (then the name) decides between two; switched-off pages are skipped and a switched-off default gives the standard home; the access level shown; widget keys cleaned (unknown ones dropped, each once), columns kept to 1–4, positions turned into the widget order and the column classes; a widget the portal settings hide is never shown; from the database, a group member gets their page, others the default, the standard home once the default is off, preview of a switched-off page, and a removed group that no longer matches. Removing the switched-off check or the settings gate each fails a test.
  - **Browser test:** the requester in the page's group sees Announcements alone in one column, no shortcut cards, the search still there; another requester keeps the standard home; the admin swaps Announcements for My summary and the requester's home follows; switched off, the requester is back on the standard home.

## Phase 345 — Live chat

The reference sells live chat as an add-on: requesters chat from the portal with chat representatives, routed to technician groups, and a chat can become a request. Our desk had no chat. One migration (the ChatSession and ChatMessage tables, and two columns on users: whether a representative is online and when their chat page last checked in). Live chat is off until an admin switches it on. Chatting sends no email; a request raised from a chat sends the usual new-request notifications (Setup › Notification templates), as when a technician logs one for a requester.

- **Setup › Self-service portal › Live chat:** switch chat on or off, put the chat button docked in the portal's corner or as a link in its footer, choose the representatives (active technicians) and, optionally, the technician groups requesters choose between. Chat cannot be switched on with no representatives; people who are no longer active technicians and groups that no longer exist are dropped on save.
- **Representatives:** a representative gets a Live chat button in the console header with the number of chats waiting for them, and the /chats page: Go online or Go offline, the chats waiting (Accept) and their own chats. Someone counts as online only while they are switched to Online and a chat page of theirs checked in within the last 90 seconds, so a closed tab stops offering chats. A chat for a team waits for that team's representatives; a chat with no team, for every representative.
- **Requesters:** Chat with us (/portal/chat) starts a chat with a topic, the team when teams are offered, and optionally one of their open requests it is about. With nobody online, the page says so and points to raising a request. A requester has one chat going at a time; starting again returns to it. A chat that ended in the last half hour stays readable on the page, and the page points to the request the last chat went on.
- **The chat:** both sides see new messages within about three seconds (the page asks the server for messages after the last one it has, while the tab is in view; sending does not wait for it). Two representatives who press Accept together cannot both get the chat: one is told someone else picked it up. Once picked up, only the requester and the representative who accepted it write; other representatives who may see it read. The requester, the representative in it, or (while it waits) any representative who may see it ends it, and nobody writes after that.
- **Onto a request:** the representative in the chat raises an incident from it (the topic as the subject, the conversation as the description, assigned to them, mode Chat), once; or adds the conversation to one of the requester's own requests that they may edit, as an internal note that emails nobody. The chat shows the request's number on both sides.
- **Who sees a chat:** its requester, and representatives of its team (any representative when it has no team). Anyone else gets a 404 from the page and the polling address.
- **Not built:** files in chat; the reference's chatbot, its chat window embedded in other web pages, supervisor and associate roles, canned replies and chat reports; a separate chat transcript tab on requests. The privacy setting that anonymises a removed requester does not yet scrub their chat messages.
- **Tests:**
  - **Integration tests:** starting is refused while chat is off, while nobody is online, when the only representative's page went quiet, and when the only one online is not a representative; a second start returns the same chat; a follow-up must be the requester's own request; another requester, a technician who is not a representative (with and without a team) and a representative of another team cannot read; only the agent writes once picked up, nobody after the end; of two simultaneous Accepts exactly one wins; polling returns only messages after the one asked for; the request raised from a chat has the requester, the agent, the Chat mode and the conversation, and is raised once, by the agent only; a chat goes onto the requester's own request as an internal note and never onto someone else's. Removing the representative check, the team check, the waiting condition on Accept or the message cursor each fails a test.
  - **Browser test:** with nobody online the requester is told to raise a request; the technician goes online; the requester starts a chat and waits; the technician accepts it from the queue; a message goes each way; the technician raises a request from the chat (via Chat, with the conversation) and the requester's chat shows its number; the technician ends the chat and the requester's side closes, still readable, with a link to the request.

## Phase 346 — The portal as an installable app

The reference offers requesters iOS and Android apps and Teams and Slack bots; our portal could not even be installed. This phase makes the desk installable from the browser on phones, tablets and computers, with no app store and no setup. No migration.

- **The app:** a web app manifest names it after the portal's title (Portal settings), or the instance's name when there is none, with a short name of at most 12 characters for the home screen. It opens at the desk's address, which takes requesters to the portal and technicians to the console, in its own window, in the accent colour (Appearance). iPhones and iPads get the same name and icon.
- **Icons:** 180, 192 and 512 pixel PNGs drawn from the instance's logo on white when it is a PNG or JPEG, else its first letter on the accent colour; a maskable 512 pixel icon keeps the mark inside the middle of the square for launchers that crop it.
- **Offline page:** a service worker answers a page load that fails for lack of a connection with a plain "You are offline" page with Try again. It stores nothing: pages hold people's requests, so every page still comes from the server, and nothing but page loads passes through it.
- **Install the app** (account menu, portal and console; /portal/install): an Install button when the browser offers one (Chrome and Edge), else the steps for the device: Safari's Add to Home Screen on iPhone and iPad, the browser menu on Android, the address bar or menu on a computer. Once installed, the page says so.
- **Public:** the manifest, the icons and the service worker load without signing in (browsers fetch them without the session cookie). They show only the desk's name and logo, as the sign-in page does. The content security policy allows workers and manifests from the desk itself.
- **Install needs HTTPS** (browsers refuse to install a site over plain http, localhost apart).
- **Fixed alongside:** on a phone, the portal scrolled sideways whenever a requester had approvals waiting: the hidden screen-reader count on the Approvals tab escaped the scrolling tab row. Each tab now holds it.
- **Not built:** native iOS and Android apps in the app stores; Teams and Slack bots (each needs an app registration in the organisation's Microsoft 365 or Slack); push notifications; pages kept for reading offline.
- **Tests:**
  - **Integration tests:** the app is named after the portal title, else the instance, and shortened at a word; only 180, 192 and 512 pixel icons are served (100, 0192 and others get a 404); the offline page and /sw.js escape the name; the worker is valid script that handles only page loads and uses no cache; the manifest opens at / standalone with its three icons and follows a cleared title; icons are PNGs, the logo changes the icon and a WebP logo falls back to the letter; the manifest, icons and worker pass the sign-in check while /portal/install and look-alike paths do not; the policy allows worker and manifest sources from the desk. Escaping, the size list, the public worker path, the logo types and the worker source in the policy each fail a test when removed.
  - **Browser tests:** the manifest, an icon and the worker load signed out; on the portal the worker controls the page; with the connection off a reload shows the offline page and Try again, back online, brings the portal back; the account menu opens Install the app with the desktop steps; an iPhone gets the Safari steps, and the portal home, requests, catalog and install pages fit a 375 pixel screen without scrolling sideways.

## Phase 347 — Live chat follow-ups: privacy, files and canned replies

Phase 345's live chat left three gaps: anonymizing a requester (Privacy settings) did not touch their chats, nobody could send a screenshot or a log in a chat, and representatives typed every greeting by hand. Migration `20261225090000_phase347_chat_files` (a chat message's files; a third kind of reply template).

- **Privacy:** anonymizing a person deletes the chats they asked for, with every message and file in them; the files leave storage once the change is saved. Chats they answered as a representative stay, under their new name. Where a chat was copied onto a request (the description of a request raised from a chat, or the internal note that added a chat to a request), the lines the person wrote ("[time] Name: …") show the new name, in a formatted description's text too; only that chat text is changed. The anonymize panel on the person's page says their chats will be deleted. The PII log says how many chats were deleted and how many chat copies were changed. Running it again changes nothing.
- **Files in a chat:** the requester and the representative in the chat attach files to a message (Attach), or send files alone, while the chat is open: at most 10 files, 10 MB each and 25 MB in all a message, and the types blocked everywhere else (programs, scripts, web pages, disk images) are refused. Each file shows in the chat with its size and downloads through the usual download route, but only for the people who may read the chat: its requester, and the chat representatives who may see it (any, or those of the team it was routed to). A file in a chat belongs to no request or other record, so no record's permission reaches it.
- **Files onto the request:** raising a request from the chat gives the request a copy of every file, and adding the chat to a request puts copies on the internal note. The copies count as added by the representative, who put the chat on the request; the transcript says who sent each file ("[Files: …]" after their message). The chat keeps its own files.
- **Canned replies:** reply templates (Setup › Reply and resolution templates) gain a third use, Live chat, with the placeholders {{requester.name}}, {{chat.topic}} and {{me.name}}, and the same groups as the other templates. The representative writing in a chat picks one from Canned reply under the messages: it is filled in and put in the message box to be edited, and nothing is sent until Send. Requesters and representatives only reading a chat get none.
- **Not built:** pasting or dragging an image straight into the chat (Attach only); canned replies for requesters; deleting one message or file.
- **Tests:**
  - **Integration tests:** a message carries files or is files alone, its update lists them with sizes and the transcript names them; an empty message, a blocked type, another requester, a representative not in the chat and any file once the chat ended are refused with no file kept; a chat file has no record owner, alone or beside a request or project; raising a request copies the files onto it and the copy is readable while the chat keeps its own; adding the chat to a request puts copies on the internal note; a representative gets the active Live chat templates open to them, filled in, and no reply templates, while one outside the team gets only the open template; anonymizing a requester deletes their chat, messages, file rows and stored files, keeps the request's copy, shows the new name in the description and logs one deletion, and a second run logs nothing more; anonymizing a representative keeps the chat they answered and puts the new name in the chat note, the requester's lines unchanged. Deleting the chats, the new name in copies, the write check, the template scope, the record-owner rule, the copies on the request and the blocked types each fail a test when removed.
  - **Browser tests:** a representative picks the canned reply, which fills the message box with the requester's and their own name and sends nothing until Send; the requester has no canned replies; the requester attaches a file and sends it alone; both the requester and the representative download it, while another requester and a technician who is not a representative get a 404 (fails when the chat check is removed from the download route); the request raised from the chat names the file and holds its own copy; once the chat ends the requester can attach nothing.

## Phase 348 — Approve and Reject buttons in problem, change and release approval emails

Phase 343 put Approve and Reject buttons in request approval emails; the emails asking for a problem, change or release approval still carried only a link to the record. No migration and no new setting: these emails have fixed wording, not templates.

- **Which emails:** "Approval needed" when a problem's approval level, or a change's or release's stage level, is sent to its approvers (and to the people standing in for them); "Approval needed" to the person an approval was delegated to (Phase 262); and "Approval back with you" when a change or release manager takes a delegation back (Phase 263). Each now shows Approve and Reject buttons (in the plain-text mail, the two links), then links to the record and to all the reader's approvals. Mails that only report something (approved, rejected, delegated away from the approver) have no buttons.
- **What a button does:** as for requests, it opens My approvals with that record's approval at the top of the page, highlighted, and the decision chosen. The approver signs in if needed and presses Submit decision. Opening the link records nothing.
- **One address per kind:** the links read `/approvals?problem=N`, `?change=N` or `?release=N` (with `&decision=approve` or `reject`), beside Phase 343's `?request=N`. Each module numbers its own records, so a problem and a request with the same number are never confused: an address names exactly one kind, and two kinds at once focus nothing.
- **No authority in the link:** the page looks only among the signed-in person's own pending approvals (their own, those they cover, those delegated to them). Anyone else sees only "Problem N has nothing waiting for your decision", never the record's title.
- **The bell:** the in-app notice made from an "Approval needed" email when a level is sent still opens the record, as before. The notices of the delegate's email and of "Approval back with you" now open the record too; they used to open My approvals, which the email's buttons now open instead.
- **Not built:** buttons for CAB votes and for change and release stage sign-offs (My approvals lists them as before, without an email focus); approving by replying to the email. A change level's button opened after the level was decided says the change has nothing waiting, even when its CAB vote is listed further down. (Phase 349 adds the CAB vote and sign-off buttons, and a change's button now finds its CAB vote.)
- **Tests:**
  - **Integration tests:** for a problem, a change and a release, the "Approval needed" email has both links and both buttons for that record, keeps the record and all-approvals links, its bell notice still opens the record, and sending it decides nothing; the delegate's email and the "Approval back with you" email carry the buttons, the "Approval delegated" notice does not; the buttons come from the kind and number only and the rest of the email is escaped; the address gives exactly one kind, a number and a known decision (none, two kinds or a bad number give nothing; Phase 343's request reading is unchanged); a problem address focuses problem 12 and never request 12, and the other way round. Removing the kind check, the "exactly one kind" check, the buttons, the record link coming first, or the buttons from any of the mails fails a test.
  - **Browser tests:** signed out, a problem's Reject link goes through sign-in to My approvals, where the problem's card comes straight after the notice, ahead of a release approval also waiting on the technician, with Reject chosen; it stays pending until Submit decision, then is rejected. Someone who is not the approver opens the link and sees "Problem N has nothing waiting for your decision" and nothing of the problem. Without the reordering, or without the problem focus, the first test fails.

## Phase 349 — Decision buttons for CAB votes and stage sign-offs

Phases 343 and 348 put Approve and Reject buttons in the emails that ask for a request, problem, change or release approval. A CAB member voting on a change, or someone who signs off a change's or release's stage, still got only a link to the record or to My approvals. No migration, no new setting, and no new email: the buttons go into mails these people already get.

- **Which emails:** a change's or release's status mail (the roles a status emails, set per status; "Waiting for CAB" tells the CAB, the owner and the manager by default), and the mail telling someone they were given a role on a change or release. Their wording stays the admin's (Admin > Notification templates), and a template that is switched off still sends nothing.
- **Who gets buttons:** only the readers with a decision waiting on that record when the mail goes out, as their My approvals lists it:
  - A vote in the change's current CAB round, not cast yet, gets **Approve** and **Reject**. This covers their own vote and one they decide for an away voter they cover. The away voter then gets none, since their page does not list it either.
  - The sign-off of the record's current stage gets one **Sign off** button, when a role they hold may give it and nobody has yet. A sign-off has nothing to choose.
  - The owner, the manager and anyone else reading the same news get the mail as before, without buttons, in a mail of their own.
  - Nothing waits on a record in the trash or closed.
- **Links and the bell:**
  - Approve and Reject open `/approvals?change=N&decision=approve` or `reject`. Sign off opens `/approvals?change=N` or `?release=N`.
  - The buttons come after the mail's own link, so the bell notice opens what it did before: the record for technicians, My approvals for a CAB member who is not one.
  - A mail that had no link (a release mail to someone who is not a technician) now links to My approvals on that record, and its bell notice opens that.
- **My approvals:**
  - The same addresses also pick out the change's CAB vote and the change's or release's stage sign-off. They match the kind as well as the number: `?change=12` never picks release 12's sign-off.
  - Sections holding a picked card come first, so that card sits right under the notice even when other approvals wait on the person.
  - A CAB vote's card starts with the email's decision.
  - For a sign-off, the notice names its own button: "Check it below and press Sign off stage". Nothing is recorded until the person presses it.
  - Phase 348's open point is closed: a change level's button opened after the level was decided now finds the change's CAB vote when one waits on the person.
- **Not built:**
  - A mail of its own telling sign-off approvers that a stage waits on them. They hear of it only through the status mails their role is on, as before; an approver whose role no status emails gets no mail. (Built in Phase 350.)
  - Buttons in mails that only report something, such as an approval action on a change or an edit after CAB.
  - Approving by replying to the email.
- **Tests:**
  - **Integration tests:**
    - A change entering CAB evaluation: a technician voter's status mail has the change's link, then Approve and Reject for that change. A voter who is not a technician gets My approvals, then the buttons.
    - Delegation: the person covering an away voter gets the buttons and the away voter does not. The owner's mail has none, and the bell notices open what they did before. Sending decides nothing.
    - A voter who has voted gets no buttons in a later role mail. A rejected round, sent back and voted on again, brings them back.
    - With the template switched off, no mail is sent.
    - Sign-offs: a technician given a change's approver role gets one Sign off and no Reject, and none once they have signed off.
    - A requester holding a release role that signs off Submission gets Sign off in the role mail and in the status mail, with My approvals on that release as the mail's link and the bell's. None comes once they have signed off, and none on a cancelled release.
    - The focus: a sign-off is matched by kind as well as number, a CAB vote by its change's number, and sections holding a focused card come first.
    - Removing any of the following fails a test: the vote buttons; matching votes as the page does (delegation); the "not yet signed off" check; the "closed records wait on nobody" check; the link coming before the buttons; My approvals as the link of a mail without one; the "ask" on the change status mail, the change role mail or the release role mail; the release status mail's split; the sign-off kind match; or putting focused sections first.
  - **Browser tests:**
    - A CAB vote's Reject link opens My approvals with the vote straight after the notice, ahead of another change's approval waiting on the technician, with Reject chosen. The vote stays pending until Submit decision, then is rejected.
    - A release's Sign off link opens its Development sign-off straight after the notice, ahead of a CAB vote, and the notice names Sign off stage. The release is signed off only when the button on the page is pressed.
    - Removing any of the following fails a test: focused sections first, the CAB vote focus, the email's decision on the vote's card, the sign-off focus, or the notice's wording.

## Phase 350 — Stage sign-off needed

Phase 349 put a Sign off button in the change and release mails that already reach a stage's approvers. An approver whose role no status emails still heard nothing. By default that is a change's approver when the change is raised (Submission's status mails only the manager) and its owner when it reaches Implementation (that status mails the implementer). No migration and no new setting.

- **The new rule:** "Stage sign-off needed", one for changes and one for releases (Admin > Notification templates). It is on by default, its wording is the admin's, and it can be switched off like any other. The mail names the stage ({{change.stage}} / {{release.stage}}), carries the move's comment when there is one, and has the Sign off button.
- **When:** the record enters a stage that needs a sign-off nobody has given. That happens when it is created, moved on to the next stage, or sent back (going back clears the sign-offs it passes, so they are asked again). A status change within a stage, a CAB decision and a cancellation send none, and neither does a record in the trash or closed.
- **Who:**
  - The people holding a role that may sign off the stage, as the stage's sign-off and My approvals list them. The CAB role keeps its votes.
  - Never the person who moved it, and nobody inactive.
  - Sign-offs are not delegated, so nobody covering an away approver gets it.
- **One Sign off per move:** someone another mail of the same move already gave Sign off is left out. That other mail is the status mail their role is on, or, for a new release, the mail saying they were given a role. A mail that was switched off gave nobody anything, so they get this one instead.
- **Links:**
  - Technicians get the record's link, then Sign off. Others, who cannot open the record, get My approvals on it as the link.
  - The bell opens the same.
  - Sign off opens `/approvals?change=N` or `?release=N`, as in Phase 349. Nothing is signed off until the person presses Sign off stage there.
- **Not built:**
  - Asking again when a role is given mid-stage while its own mail (the role mail) is switched off.
  - Asking again when Setup's role grid changes, so that a stage a record already sits in needs a sign-off.
  - Reminders while a sign-off stays waiting.
- **Tests:**
  - **Integration tests:**
    - A change raised with an approver: the approver gets the mail with the change's link and Sign off, and the bell opens the change. The manager gets only the status mail, without a button. The mover gets nothing, and nothing is signed off.
    - Nobody is asked when the mover is the approver, or when nobody holds an approving role.
    - The owner who also implements is asked by the status mail alone. Another implementer leaves the owner this mail. With the status mail switched off, the owner gets this one.
    - Sent back to Submission, the approver is asked again, with the comment.
    - With this rule switched off, nothing is sent.
    - Releases:
      - A technician given Planning's role while the release sits in Submission is asked when it moves on.
      - A requester given a Submission role on creation is asked by the role mail alone. When the release is later sent back, they get this mail, with My approvals as the link and the bell's.
      - With the role mail switched off, they get this mail on creation.
    - Removing any of the following fails a test:
      - the ask on a change's creation, move on or send-back;
      - the same three on releases;
      - counting the status mail's Sign off, and only a mail that was sent;
      - counting the release role mail's Sign off;
      - leaving the mover out;
      - no record link for those who cannot open it;
      - the Sign off button;
      - the stage's name in the mail.
  - **Browser tests:**
    - An admin sends a change back to Submission from its page. Its approver's bell shows "Sign-off needed: Submission stage of …" and opens the change. The mail's Sign off address opens My approvals with that sign-off right under the notice, and the stage is signed off only when Sign off stage is pressed.
    - Setup lists the rule for changes and releases, with the stage placeholder.
    - Removing any of the following fails a test: the ask when a change is sent back, the technician's link to the change, or the stage placeholder in Setup.

## Phase 351 — Follow an announcement from the portal's lists

From a comparison of the two self-service portals on 2026-12-09. In the reference, each announcement in the home page's widget and in the announcements list has its own Follow button. Ours had the button only on the announcement's own page (Phase 43), so following one meant opening it first. No migration and no new setting.

- **Home page:** each row of the Announcements widget has Follow, or Following once followed.
- **Announcements list** (`/portal/announcements`): a Follow column with the same button on every row.
- **The button:**
  - It is the announcement page's button, so the three places always agree.
  - Follow takes one press. Following asks before it stops, with the same warning as on the announcement's page.
  - Its accessible name carries the announcement's title ("Follow Lift maintenance"), since a list has many of them.
- **Whose:** each person sees their own state only. An announcement the person cannot read is not listed, and cannot be followed from a forged request.
- **Tests:**
  - **Integration tests:**
    - The portal's list gives each reader their own following state, on the full list and on the home widget's short one.
    - Following twice keeps one follow.
    - A private announcement cannot be followed by a requester, and nothing is stored for it.
  - **Browser tests:**
    - A requester follows an announcement from the home widget. The list and the announcement's page then show Following. Unfollowing from the list asks first, and the home widget goes back to Follow.
    - Removing the home widget's button or the list's button fails the test.

## Phase 352 — My pending surveys on the portal

From a comparison of the two self-service portals on 2026-12-09. The reference's portal home has a "My pending surveys" widget: the satisfaction surveys sent to the signed-in requester that they have not answered yet, each opening its survey. Ours offered a survey only through the link in its email (`/survey/<token>`), and the portal showed nothing of it. The reference's widget is known from its published help only, not seen live, so this is the plain reading of it. No migration and no new setting.

- **Home page:** a My pending surveys widget lists the signed-in person's own surveys that can still be answered, newest first (the 20 newest). Each row shows the request's subject, its reference and when the survey was sent, with a Take survey button. With none it reads "No surveys are waiting for you."
- **Which surveys:** those of requests the person is the requester of, not answered yet and not past their last day (Portal settings › Satisfaction survey, Link valid for). These are the rules the emailed link's page applies. A survey of a request in the trash is left out, as the portal leaves that request out everywhere.
- **Opening one** (`/portal/surveys/<id>`): only a hash of the emailed link's token is kept, so the row cannot lead to that link. The token scheme is unchanged. The row opens the survey signed in, on a portal page with the emailed page's form, texts, languages and messages. An answered survey and an expired one show the emailed page's message for each.
- **Saving:** the emailed link and the portal page share one saving, so they check the same things: every rating and yes/no question answered, and a survey answered once only. On the portal page the thanks stay on screen, and Home drops the row at once, also when the person returns with the browser's Back button.
- **Whose:** a requester sees and answers only their own surveys. The page and the saving each look the survey up by its id together with the signed-in person, so somebody else's survey id gives a 404 and a forged save stores nothing, exactly as for an id that does not exist.
- **Among the home's widgets (Phase 344):** it is a fifth widget in the same list. On the standard home it is on and comes last, as Popular solutions was added in Phase 339; with five widgets the standard home lays them out three to a row. Portal home pages give it a position like the others. A page saved before this phase lists its own widgets, so it shows the new one only once an admin gives it a position; a new page starts with all five.
- **Follows the survey's switch:** the widget shows only while the satisfaction survey is switched on (Portal settings), as Popular solutions follows the knowledge base. The survey is off until an admin switches it on, so a desk that sends no surveys keeps its four-widget home. (Phase 353 adds a sixth widget after this one, which gives that home five.)
- **Assumptions:**
  - "Sent to the requester" means the request's requester: the survey email goes to that person alone. Someone who only raised the request for another person does not get the survey.
  - The widget's title is not a link: there is no page listing surveys.
  - Switching the survey off hides the widget. A survey already sent can still be answered by its emailed link or its portal address, because the emailed page never checked the switch and this phase keeps the two alike.
  - A technician who opens the portal sees their own surveys there, for requests they are the requester of.
- **Not built:** a page listing every survey, answered ones included; a count of waiting surveys on the portal's tabs; a link to the survey from the request's own page.
- **Tests:**
  - **Integration tests:**
    - The list holds the person's own open surveys, newest first, and leaves out an expired one, an answered one, one of a request in the trash and another requester's.
    - A survey is found for its own requester only. Somebody else's id reads exactly like an id that does not exist, and a save with it stores nothing. An expired survey of the person's own is refused with the expired message.
    - The person's own answers are saved once: unanswered questions are asked for, a second save gets the already-answered message, and the survey leaves the list.
    - A survey answered through its emailed link leaves the list as well.
    - The widget is last on the standard home, a page may list it or leave it out, and it never shows while the survey is switched off.
    - Removing the owner check, the unanswered condition, the last-day condition or the trash condition each fails a test.
  - **Browser test:**
    - A requester sees their own waiting survey on Home with its reference, subject and sent date, and nothing of a colleague's survey. The colleague's survey address gives a 404.
    - They open the survey from the row, answer it and see the thanks. The browser's Back button shows Home without the row, and the survey's address then gives the already-answered message with nothing to send.
    - Setup offers the widget to portal home pages, in the fifth position on a new page. With the survey switched off, Home has no such widget.
    - Removing the survey-switch check or the refresh of Home after saving each fails the test. So does showing the already-answered message in place of the form once the answers are saved.

## Phase 353 — My consumables on the portal home

From a comparison of the two self-service portals on 2026-12-09. The reference's portal home can show a widget with the consumables issued to the signed-in requester. Ours listed them only on the Assets tab, in its "Consumables given to me" view (Phase 341); the home page showed nothing of them. The reference's widget is known from its published help only, not seen live, so this is the plain reading of it. No migration and no new setting.

- **Home page:** a Consumables given to me widget lists the consumables issued to the signed-in person, newest first (the 20 newest). Each row shows the item's name, the amount it gives now with its unit, the day it was given, and a link to the request it was given for when that request is the person's own. With none it reads "No consumables were given to you.", the Assets tab's own words.
- **The same list as the Assets tab:** the widget and the tab's view are read by one function, so they always agree. An issue changed later counts at its new amount, an issue taken back to nothing is left out, and issues to a department are not listed.
- **View all:** the widget's title opens the Assets tab's Consumables given to me view, as the other widgets' titles open their pages. When the person has more than 20, a last row "View all N" opens it too.
- **Whose:** a requester sees only their own consumables. The widget reads for the signed-in person and takes nothing from the address, so there is no request to forge.
- **Among the home's widgets (Phase 344):** it is a sixth widget in the same list. On the standard home it is on and comes last, after My pending surveys, as each widget added later does. Portal home pages give it a position like the others. A page saved before this phase lists its own widgets, so it shows the new one only once an admin gives it a position; a new page starts with all six.
- **Follows the Assets tab:** the widget shows only while the portal's Assets tab is on (Portal settings), as My assets does. The tab's consumables view has no condition of its own (everyone who has the tab has the view), so the widget has none either. The hint on a portal home page's form says so.
- **The standard home changes:** a desk that has the Assets tab now has one more widget on the standard home, also for people who were given nothing. With the survey off that makes five widgets, laid out three to a row where four stood in one row on wide screens.
- **Assumptions:**
  - The reference's widget is taken to list what its Assets tab lists as consumables. Which columns it shows is not known; ours shows the name, quantity, date and request of the Assets tab's view.
  - The widget carries the Assets tab's name for the same list, "Consumables given to me", not "My consumables", so the title and the page it opens read alike.
  - It shows when the person has no consumables too, with its empty text, as My assets and My pending surveys do.
  - A technician who opens the portal sees the consumables issued to them.
- **Not built:** hiding the widget for someone with no consumables; one row per item with the amounts added up (each issue is its own row, as on the Assets tab); asking for more or handing an item back from the widget; a department's consumables for its head.
- **Tests:**
  - **Integration tests:**
    - The list holds the person's own issues, newest first, at the amount each gives now, with the request only when it is their own. An issue taken back whole, another person's, a department's and stock received are left out.
    - The widget's list equals the Assets tab's view. Cut to the newest, it still says how many there are.
    - Each person gets their own only, and someone with none gets an empty list.
    - The widget carries the Assets tab's name, is last on the standard home, may be listed or left out by a page, and never shows while the Assets tab is hidden.
    - Removing the cut to the newest or moving the widget up the standard home each fails a test.
  - **Browser test:**
    - A requester sees their toner at its changed amount with its unit and day, and their keyboard with the link to their own request. Nothing of a colleague's cable is on the page.
    - The title opens the Assets tab's view, which lists the same two rows. The colleague's home has the cable and neither of the requester's items.
    - Setup offers the widget to portal home pages, in the sixth position on a new page. With the Assets tab hidden, Home has no such widget; switched back on, it returns.
    - Removing the Assets-tab check fails the test.

## Phase 354 — Frequently used templates on the portal home

From a comparison of the two self-service portals on 2026-12-09. The reference's portal home can show a widget with the request templates (service requests and incidents) the signed-in requester uses most, so a frequent request is one click away. Ours reached templates only through the Catalog tab (`/portal/catalog`, then the template's form at `/portal/new/<id>`); the home page had no shortcut to the ones a person raises often. The reference's widget is known from its published help only, not seen live, so this is the plain reading of it. No migration and no new setting.

- **Home page:** a Frequently used templates widget lists up to five request templates, most used first. Each row has the template's name, its kind as an icon (incident or service request), how often the person used it and the day they last did ("Used 3 times · Last on 9 Dec 2026"). The name opens that template's request form, at the address the Catalog's own row has. The title opens the Catalog, as the other widgets' titles open their pages.
- **Most used:** the requests the signed-in person is the requester of, outside the trash, are counted per template. The most used comes first; a tie is broken by the most recent use, then by name. Requests raised without a template count for nothing.
- **Only what the Catalog offers now:** the widget ranks the list the Catalog itself is built from (one function reads both), so it never shows a template the Catalog would hide: one that is switched off, kept from requesters, meant for another user group, site or department, or the default template while Portal settings hide it. A template switched back on returns with its old count. Incident and service templates are both listed, as the Catalog lists both.
- **One query:** the counts and last days come from one grouped query over the person's own requests, one row per template they ever used, however many templates the desk has.
- **Whose:** each person sees their own counts only. The widget reads for the signed-in person and takes nothing from the address, so there is no request to forge; the form a row opens checks the template again, as it does from the Catalog.
- **Among the home's widgets (Phase 344):** it is a seventh widget in the same list. On the standard home it is on and comes last, after Consumables given to me, as each widget added later does, so the others keep their places. Portal home pages give it a position like the others, so a desk that wants the shortcut at the top puts it first on a page. A page saved before this phase lists its own widgets, so it shows the new one only once an admin gives it a position; a new page starts with all seven.
- **Follows the Catalog tab:** the widget shows only while the portal's Catalog tab is on (Portal settings), as the Service request shortcut card does. The hint on a portal home page's form says so.
- **The standard home changes:** a desk with the Catalog tab now has one more widget on the standard home. With the satisfaction survey off (as it is until an admin switches it on) that makes six, two full rows of three on wide screens. With the survey on it makes seven, the last one alone on a third row.
- **Assumptions:**
  - "Uses" are the requests the person is the requester of. A request a technician or a colleague raised for them counts for them; one they raised for somebody else counts for that person.
  - Someone with no history sees the widget with its empty text, "The templates you use most will be listed here.", and the title still opens the Catalog. It does not fall back to the templates most used across the desk: the neighbouring personal widgets (My assets, My pending surveys, Consumables given to me) show their empty text, a desk-wide list under the same title would mean something else, and counting every request of the desk on each home page load would need an index the Request table does not have. The same text shows when every template the person used has since been hidden.
  - Requests of any age and any status count, archived ones included; only the trash is left out, as the portal leaves it out everywhere.
  - Seven widgets on the standard home (with the survey on) is accepted rather than leaving the new one off: a widget that only shows on pages an admin builds would not close the gap for a desk that uses the standard home. A desk that finds seven too many lays out a portal home page.
  - The widget is called "Frequently used templates": the request form already calls them templates ("Select template"). What the reference calls its widget, how many rows it shows and what each row says are not known.
  - A technician who opens the portal sees the templates of the requests raised for them.
- **Not built:** a fallback to the desk's most used templates; a choice of how many rows; counting only recent requests (the last 90 days, say); the template's cost or category on the row; pinning a template by hand; hiding the widget for someone with no history; moving the widget up the standard home.
- **Tests:**
  - **Integration tests:**
    - The list holds the person's most used templates of both kinds, most used first, a tie broken by the most recent use, with each count and last day. It is cut to five.
    - Requests in the trash and requests without a template are not counted.
    - A template that is switched off, kept from requesters or meant for another user group is never listed, however often the person used it; one offered to their department is. Every listed template is in the Catalog's list for that person. Switched off, a template leaves the list; switched on, it returns with its count.
    - A request raised for somebody else counts for that person. Someone who raised nothing gets an empty list.
    - The ranking alone: uses, then the most recent use, then the name; a use of a template that is not offered is dropped.
    - The widget is last on the standard home, may be listed or left out by a page, never shows while the Catalog tab is hidden, and makes six on a standard home without the survey.
    - Removing the trash condition, counting for the person who raised the request, removing the most-recent tie-break or removing the cut to five each fails a test.
  - **Browser tests:**
    - A requester of the run's own sees their two templates on Home, the one used last first, each with its count and kind. A switched-off template they used more and a template only a colleague used are not on the page.
    - The title opens the Catalog, whose row for the template has the widget row's address. From Home, the row opens the template's form; one more request sent from it puts that template first with its new count.
    - Setup offers the widget to portal home pages, in the seventh position on a new page. With the Catalog tab hidden, Home has no such widget; switched back on, it returns.
    - Someone who has raised nothing sees the widget's empty text.
    - Removing the Catalog-tab check fails the test.

## Phase 355 — Print a solution in the portal

From a comparison of the two self-service portals on 2026-12-09. In the reference, a requester reading a solution in the portal can open a print preview of it and print it. Ours had a printable solution page for technicians only (`/print/solutions/<number>`, which sends everyone else back to the portal), and the portal's solution page had no Print button. The reference's print preview is known from its published help only, not seen live, so this is the plain reading of it. No migration and no new setting.

- **Print button:** the portal's solution page (`/portal/solutions/<number>`) has Print next to Raise a request. It opens the printable copy in a new tab, as the console's Print does.
- **The printable copy** (`/print/portal/solutions/<number>`): laid out for paper like the other print pages, with no portal top bar or tabs around it. It shows the reference, the title, the topic, when the article was last updated, the article's text with its formatting, the names of its files under Attachments, and when it was printed. Its own Print button opens the browser's print dialog and is left off the paper.
- **Only what the requester is shown:** every item on the copy is on the portal's solution page. The status, visibility, author, approver, created, review and expiry dates, keywords and internal comments of the technicians' print page are not on it. The page is given only the items it prints, so it has nothing else to show.
- **Who may open it:** exactly the people the portal's solution page opens for. Both pages read the article through one function (`loadPortalSolution`), which gives the article only when the knowledge base is shown to requesters and the article is published, public, not expired, not in the trash and, when it is meant for user groups, the person is in one of them. Anything else answers 404, also for an address typed by hand: a draft, an internal article, another group's article, a number that does not exist and an address that is not a number all read alike.
- **A new address, not a branch of the old one:** the copy lives under `/print/`, with the other print pages, because every page under `/portal/` is wrapped in the portal's top bar and tabs. It is its own address, apart from the technicians' `/print/solutions/<number>`, so each address has one access rule: the console's (permission and technician groups) on the old one, the portal's on the new one. A technician reading an article in the portal gets the portal's copy by the portal's rule, as they get the portal's page.
- **Not a reading:** opening the copy does not add to the article's views. The reader was counted when they opened the article's page.
- **The technicians' print page** is unchanged, and still sends a requester back to the portal.
- **Assumptions:**
  - The reference's print preview is taken to show the article as the requester reads it. Which items it prints is not known; ours prints the reference, title, topic, last update, text and file names.
  - Files are listed by name only: paper cannot follow a link, and the files stay one click away on the article's page.
  - The views count, the helpful votes and the comments of the article's page are left off the copy: they are about the page's readers, not part of the article.
  - The copy carries no "printed by" name, unlike the technicians' request print: an article is the same for every reader.
- **Not built:** printing a request as a requester (not confirmed in the reference; `/print/requests/<number>` stays with technicians); comments on the copy; a choice of what to print; a download as a PDF file other than through the browser's own "Save as PDF"; printing from the solutions list or from search results; sending a requester who opens the technicians' print address on to the portal's copy.
- **Tests:**
  - **Integration tests:**
    - The copy holds the article's reference, title, topic path, last update, text, formatting and file names, and no other item. The internal comment, keywords, review remark, author and status are not in it.
    - It is the article the portal's page reads, with the same reference, topic and files. An article under no topic has none on the copy.
    - Reading the copy does not add to the views.
    - The page and the copy open for the same people: every requester for a published public article; nobody for a draft, an internal, an expired or a trashed one; members only for an article meant for a user group.
    - A technician gets the portal's rule there: not their own draft, and not another group's article.
    - An address that is not an article's gives nothing: text, zero, a negative or fractional number, one too long for the database, a number past the last article. The reference itself (`SOL-12`) is taken, as the portal's page takes it.
    - With the knowledge base hidden from requesters both give nothing, and both return when it is shown again.
    - Removing the readable-in-the-portal check from the shared function fails two tests.
  - **Browser test:**
    - A requester opens an article, presses Print and gets the copy in a new tab with the reference, topic, formatted text and both file names. The copy has no portal bar, no tabs, no links, no vote and no comment box, and none of the internal comment, keyword, author or the technicians' labels.
    - The copy's Print button asks the browser to print and is hidden in print layout, where the title still shows. Opening the copy twice leaves the views as they were.
    - A draft, an internal article and another group's article each answer 404 on the portal's page and on the copy's address. So do a text address and an over-long number. The technicians' print address sends the requester to the portal.
    - A technician still gets the technicians' print page with Status and Author, gets the portal's copy without them, and gets 404 for the draft's copy.
    - With the knowledge base hidden from requesters the page and the copy both answer 404; shown again, the copy returns.
    - Removing the Print button from the portal's solution page fails the test.

## Phase 356 — Request list controls in the portal

From a comparison of the two self-service portals on 2026-12-09 (gap 6). In the reference, a requester's request list sorts by a click on a column's head, lets the person pick its columns, and has the rows per page and display density of its other lists. Ours had fixed columns (ID, Subject, Technician, Status and Created, with Requester in the views that hold other people's requests), in the order of the last activity, 20 rows a page. The reference's controls are known from its published help only, not seen live, so this is the plain reading of them. No migration and no new setting: the person's choices go where the console's lists keep theirs.

- **Sort by a column's head** on `/portal/requests`: every head that can order the rows is a link. A click sorts by that column, a second click turns it over, and the head that sorts the rows carries an arrow and `aria-sort` (new on the shared `Table`; the console's lists had none). The first click is A to Z for text and newest first for ID and the dates that have happened (Created, Last updated, Responded on, Resolved on, Completed on); the due dates start with the soonest. Without a sort the list is as before, by the last activity, newest first; when the Last updated column shows, its head says so.
- **The sorts** (`PORTAL_SORTS`, `src/lib/portal-request-list.ts`) are a fixed list, one per column, reusing the console's ways of ordering (Phases 208 and 213):
  - **In the database:** ID, Subject, Created, Last updated, Request type and the properties' dates. Empty dates come last either way; ties go by request number, newest first.
  - **Worked out per request** (`requestSortIds`, among the view's newest 5,000): Requester, Technician, Template, Group, Site, Category, Sub category, Item, Level, Mode, SLA, Department, Created by and Editor by name; Priority, Impact and Urgency in their Setup order.
  - **Status** goes by the status as the requester reads it ("Waiting" for every status that stops the clock, "Resolved: please confirm"), not by its console name.
  - Approval status and Attachments have no sort.
- **Sorting never widens what a person sees.** The page works out which requests the person may see in the view they are on (their own, the department's, the team's, shared, a custom view, a search) exactly as before, and the sort only orders those rows: the count, the ids of a worked-out sort and the page's rows are all read through that same condition. A sort is taken only when its column is offered to this person, so the order of the rows cannot tell what a column the requester's request page hides would hold. Any other value in the address is no sort.
- **Column chooser** (the console's `ListColumnsMenu`, on the toolbar): the person ticks the columns and puts them in order, by dragging or with the arrow keys, as on the console's lists. ID and Subject are always shown.
  - **Offered:** only what a requester is shown of a request. The list's own columns (Requester, Technician, Status, Created; and Request type, Last updated and Template, which requesters already see and filter by in Phase 340's views), then each built-in property the admin put on the requester's request page (Phase 103's layout): Approval status and Attachments on the standard layout; Priority, Group, Site, Category, Sub category, Item, Impact, Urgency, Level, Mode, SLA, Due by, Response due by, Responded on, Resolved on, Completed on, Created by, Department and Editor only where the layout has them. A property taken off that page leaves everyone's list, and a column sent by a hand-made form that is not offered is not saved.
  - **Cells** read as the request's page reads them: the status in the portal's words; Approval status only on the person's own requests and only where requesters see approvals; Attachments counts the request's own files, not those of its messages.
  - **Until a person chooses,** the list is as it was: Requester only in the views that hold other people's requests. Once they save a choice, their columns show in every view. Reset goes back.
- **Rows per page** (Table settings, the console's `TableSettings`): 10, 20, 25, 50, 75 or 100. These are the console's choices with the list's own 20 added, which stays the default.
- **Display density** (Table settings): Compact or Comfort, as on the console's lists (Phase 214).
- **Where the choices are kept,** as on the console: the sort and rows per page in the address (`sort`, `dir`, `size`), carried by paging, search, the view menu, custom views (opening, Apply, Save, Edit) and the summary filter's clear link; the columns and the density per person, in the same `User.listColumns` and `User.listDensity` values as the console's lists, under a key of its own (`portalRequests`). The density is saved by the console's action; the columns by an action of the portal's (`src/app/portal/requests/list-actions.ts`), because what is offered depends on the requester layout. Both write only the signed-in person's own choice. The list has no refresh frequency.
- **On a phone** the two icons sit at the right end of the toolbar and their panels open inside the screen (the chooser's panel can now open from its right edge); the table scrolls sideways as before.
- **Shared code changed, additively:** `Table` takes the heads' `aria-sort`; `SortHead` moved from the console's request table to `src/components/screens.tsx` for both lists; `TableSettings` takes the rows-per-page choices and a density key without a refresh frequency; `ListColumnsMenu` takes a save action and the panel's side; `pageSizeOf` takes the choices; the density lists are the refresh lists plus this one.
- **Assumptions:**
  - The reference's portal list is taken to have the same four controls as its technicians' lists; which columns it offers requesters is not known. Ours offers what the requester's request page shows, so the list and the page agree.
  - Request type, Last updated and Template are offered whatever the layout, because Phase 340's views already let every requester filter by them.
  - A first click sorts the way a reader most often wants (A to Z, newest first, soonest due first); the reference's first direction is not known.
  - A person's chosen columns apply to every view of the list, as a console list's do, rather than per view.
  - 25 and 75 rows are offered because the console's lists offer them; 20 is kept so the list opens as it did.
  - A sort worked out per request orders the view's newest 5,000 requests, as on the console (Phase 208). A requester's list is far below that.
- **Not built:** additional fields as columns (the console's Phase 216); the technician's presence or VIP marks; column widths; a sort on Approval status or Attachments; a sort on more than one column; a per-view set of columns; an admin's default columns for all requesters; a refresh frequency; search inside one column; the same controls on the portal's Approvals, Assets, Announcements and Solutions lists.
- **Tests:**
  - **Integration tests** (`src/lib/phase356.int.test.ts`):
    - The columns offered are the list's own, then the properties of the requester layout, under the page's labels; not Group, Site or SLA when the layout leaves them out, and never an additional field or the request ID.
    - A person's columns are kept in their order under the list's own key; another person keeps the standard set; a forged column is not saved.
    - When the layout drops a property, it leaves the person's list and its sort is refused; a property still on the layout sorts. Reset gives the standard set.
    - Approval status and Attachments get no sort.
    - A sort from the address is one of the list's or nothing: field names, text and repeated values give the list's own order.
    - A head's second click turns the sort over; with no sort the Last updated head reads newest first.
    - The sort and rows per page sent back by the view builder's form are checked again; rows per page takes only the list's six choices, and the console's lists keep theirs.
    - Without a sort the rows are by the last activity. Subject, ID, Technician (unassigned last either way) and Status in the portal's words order both ways.
    - For the person's own view, the department's view and a custom view, every sort in both directions returns exactly the requests of that view: never another department's, never more than the list's own order gives.
    - Pages of 2 hold each row once, in order, for a database sort and for worked-out sorts.
    - A row is read with only what its shown columns need.
    - The density is the person's own under the list's key; the console's request list and other people keep theirs; the list has no refresh frequency.
    - Removing the check that a sort's column is offered to the person fails two tests.
  - **Browser test** (`e2e/phase356.spec.ts`):
    - A requester's list opens as before, with no head marked. A click on Subject sorts A to Z with `aria-sort="ascending"`; a second click turns it over. Technician puts the one assigned request first. The search stays on.
    - Table settings offer 10, 20, 25, 50, 75 and 100 with 20 chosen and no refresh frequency. With 10 rows the list shows "1 - 10 of 12"; the next page, a new search and another view keep the sort and the rows per page.
    - A sort that is not one of the list's, with 5,000 rows per page, gives the list's own order with no head marked.
    - The chooser says ID and Subject are always shown and has no tick for Subject. Technician off and Last updated on changes the heads; the Last updated head then reads descending, and a click turns it. The arrow key moves Last updated before Created. The choice is there on a fresh visit to another view.
    - Compact rows stay after a reload.
    - On a 390-pixel screen both panels open inside the screen and a head still sorts.
    - Reset gives the standard heads again.
    - Removing `aria-sort` from the table's heads fails the test.

## Phase 357 — Which requests a requester may view, set per requester

From a comparison of the two self-service portals on 2026-12-09 (gap 7). In the reference, each requester has a setting for the requests they may view in the portal: besides their own, their department's requests, all requests of their site, or their own department's requests across all sites (seen live in its requester settings). Ours had one desk-wide switch (Setup > Portal settings, "Requesters can read requests raised in their department"), the team view of Phase 339 and requests shared with a person; nothing could be set for one requester. One migration (`20261226090000_phase357_request_view_scope`): a nullable column `User.requestViewScope`, empty for everyone, so nothing changes until an admin sets it. No new setting.

- **The per-person setting** (`User.requestViewScope`, text, checked in code like the neighbouring per-person columns; `src/lib/portal-view-scope.ts`):
  - **Not set** (null): the portal setting decides, as before.
  - **`own`:** their own requests only, also when the desk-wide switch is on.
  - **`department_site`:** requests of their department at their site.
  - **`department`:** requests of their department at all sites (what the desk-wide switch gives everyone).
  - **`site`:** all requests of their site.
- **Where it is set:** the requester's page in Setup (Requesters, also opened from the console's Requesters tab), under Reports to: "Requests they may view in the portal", with "Follow the portal setting" as the empty choice and a hint. It is saved and audited with the form's other fields (the `User` audit entry's changes hold `requestViewScope`). A value that is not one of the four is refused. The technician form does not have it, and nothing is stored for a technician (`viewScopeToStore`).
- **One place decides** (`widerRequests`, pure, in `src/lib/portal-view-scope.ts`): the scope in force for a person and the requests it adds to their own, as a query condition. Its two readers are in `src/lib/portal.ts`:
  - `portalVisibleWhere` (everything a requester may read): the request list's custom views (Phase 340), the portal's search, the request's page and attachment downloads go through it and follow the scope without knowing about it.
  - `colleagueRequests` (was `departmentOnlyWhere`): the request list's view of the colleagues' requests, without the person's own, with the scope that names it.
  - The request page reads the same function once more, only to word its note.
  - The home page's summary and widgets count the person's own requests (`ownTabWhere`) and never held colleagues' requests; they are unchanged.
- **What a wider scope gives** is what the department switch has always given, through the same path: reading only. Replying, closing, cancelling and editing stay with the person the request is for and whoever raised it (`portalRequestWhere`, unchanged); internal notes and their files stay hidden; approvals show only where they did. The person's own requests stay fully theirs in every scope.
- **Wording follows the scope:**
  - The list's view is "My department's requests", "My department's requests at my site" or "My site's requests", with a matching empty text. Its key in the address is `tab=department` for the two department scopes and `tab=site` for the site scope; the key of a scope the person does not have opens their own open requests.
  - The request page's note ends "it was raised in your department", "in your department at your site" or "at your site".
  - Setup > Portal settings says, under the desk-wide switch, that a requester's own choice, when set, takes its place.
- **Decisions:**
  - **The request's department and site** are the request's own Department and Site fields (`Request.departmentId`, the field the desk-wide switch has always compared, and `Request.siteId`), each compared with the person's own Department and Site. Both are filled from the requester when a request is raised and can be changed by a technician.
  - **"At all sites"** means whatever the request's site is. A department of the same name at another site is another department here and is not matched by name.
  - **No department or no site:** a scope that needs one the person lacks adds nothing, so they see their own only (`department_site` needs both). Requests without a department or site are never matched by "none".
  - **A technician using the portal** follows the portal setting. The form saves no scope for a technician (it is cleared when a requester is made a technician there), and the rule ignores a stored value on a technician's row, since an import can change a person's type without the form.
  - **The trash:** a request in the trash is in no scope, as before.
  - **A stored value that is not one of the four** (written by hand) reads as their own only, never as "not set", which could be wider; the form then shows "Their own requests only".
  - **The other ways to read a request** (shared, editor, approver, direct reports' requests) are separate and unchanged: `own` narrows only the department switch.
- **Assumptions:** the reference's choices were seen on its requester form; how it treats a requester without a department or site, and whether its technicians have the setting, was not seen. Its "department" choice is read as the department at the requester's site, since its departments belong to a site.
- **Not built:** the setting in the user import (it needs a column, its values checked and the technician rule; not a one-line addition) and in bulk (users have no bulk edit); a column or filter for it on the Requesters lists; a default for new requesters other than the portal setting; the setting on the person's own My account page (it is the admin's to set); matching same-named departments across sites; a site or department view of assets by this setting (Phase 342's views go by department head and direct reports).
- **Tests:**
  - **Integration tests** (`src/lib/phase357.int.test.ts`):
    - Pure: the person's own setting wins over the switch either way; not set follows the switch; a value that is not one of the four gives the narrowest scope; a technician follows the switch whatever their row holds; the form stores a requester's choice and nothing for a technician; each scope's condition; a scope that needs a department or site the person lacks adds nothing; the site scope's view and note carry no department wording.
    - Against the database, with requests in the person's department and site, their department at another site, another department at their site, neither, and one in the trash: not set follows the switch (off: own only; on: the department at any site); `own` with the switch on gives their own only and no colleague view; `department_site`, `department` and `site` each give exactly their requests with the switch off, and the switch being on widens nobody who has a setting.
    - Nothing in the trash in any scope. A person with no department and no site reads only their own in every scope; a person with a department but no site gets nothing from `department_site` or `site` and still their department from `department`.
    - A technician with a stored `site` follows the switch.
    - A custom view stays inside the scope; the rule behind reply, close, cancel and edit stays the person's own; the colleague view never lists their own; one person's setting changes nothing for another.
    - Removing the requester check from the scope in force fails two tests; reading a value that is not one of the four as not set fails two; dropping the site from `department_site` fails four; leaving the scope out of what a requester may read (`portalVisibleWhere`) fails seven; storing a technician's choice fails one.
  - **Browser test** (`e2e/phase357.spec.ts`): Setup > Portal settings carries the sentence, and a new technician's form has no such field. The requester's form offers "Follow the portal setting" and the four choices. With "All requests of their site" (stored and audited as `site`), the requester's view menu has "My site's requests" and no department view; the view lists a neighbour's request at the site with who raised it and not the department's request at no site; `tab=department` gives their own open requests. The neighbour's request opens with "it was raised at your site", no message box, no actions and no internal note; its edit page and the department's request answer 404; search finds the one and not the other. With "Their department's requests at all sites" the view is "My department's requests" and holds the other request. With "Their own requests only" both views and both requests are gone (404). "Follow the portal setting" stores it as not set. Naming the site's view after the department fails the test.

## Phase 358 — A Dashboard tab in the portal

From a comparison of the two self-service portals on 2026-12-09 (gap 8). The reference has a "Dashboard" tab beside Home, Requests and Solutions in its requester navigation; it was seen live in its navigation settings, but what the tab shows was not. Ours had no such tab: the home page's My summary counts a requester's requests, and nothing draws them. This phase adds the tab at `/portal/dashboard`, with content of our own design. No migration. One new value in an existing setting: `dashboard` in `portal.navTabs`.

- **The page** (`src/app/portal/dashboard/page.tsx`, "My dashboard") shows the signed-in person's own figures, read-only. Its numbers come from `loadPortalDashboard` (`src/lib/portal-dashboard.ts`).
- **Whose requests:** the requests the person is the requester of, outside the trash (`dashboardRequestWhere`). Left out: requests they raised for someone else (those count for their requester), their colleagues' and their team's (the wider views of Phases 339 and 357), and requests shared with them. Someone who can see any of those elsewhere reads one line under the heading: "Only the requests raised for you are counted here. The others you can see are under Requests." Everyone else reads "Your own requests at a glance."
- **Tiles,** each a link:
  - **My open requests:** not completed yet.
  - **Waiting on me:** the status requesters read as "Resolved: please confirm", where the desk delivered a fix and waits for the requester's word.
  - **Overdue:** open and past the "Due by" date. Shown only when the requester's request page (Phase 103's layout) has the Due by property.
  - **Closed in the last 30 days:** completed or cancelled in that time, not counting the ones still to confirm. The date is the day the request was closed or cancelled, else the day it was resolved.
  - **Approvals waiting on me:** the count of My approvals (`pendingApprovalCount`), linking to `/approvals`. Shown as the tab row shows Approvals: with the Approvals tab on, or whenever something waits on the person.
- **A tile's number is its list's total.** The first four tiles open `/portal/requests` with a filter of their own (`filter=mine`, `waiting`, `overdue`, `closed30`; `DASHBOARD_FILTERS`). The list narrows its "My open requests" or "My closed requests" view by the very condition the tile counted (`dashboardFilterWhere`), shows the filter as a chip with a clear link, and carries it through paging, search and sorting like a summary filter. The list's own views are wider (raised by or for the person), so without the filter a request raised for a colleague would be listed but not counted. `filter=overdue` is ignored when requesters are not shown a due date.
- **Charts,** each with its numbers as text:
  - **My requests by status:** one bar split by status (the console's `SplitBar`), with a legend naming each status, its count and its share. Statuses read as the portal words them: every status that stops the clock is one "Waiting" part, and Resolved is "Resolved: please confirm". Open statuses come first. A part takes its status's colour, the same as the badge on the list.
  - **Raised per month:** the last six months, this one last, as columns (`ColumnChart`) and as a table of month and count. Months are cut in the reader's time zone.
  - **My requests by category:** the five categories the person raises most as bars (`BarChart`) and as a table, the rest as "Other", and requests without a category as "No category" last. Shown only when the requester's request page has the Category property.
  - **Average time to resolve:** one figure in words ("2 days 8 hours"), from raised to resolved, across the person's requests closed in the last 90 days (cancelled ones and those still to confirm left out). Shown only when there is such a request.
- **Nothing a requester is not shown elsewhere:** no technician names, no SLA name, no response times and none of the SLA's own state. Overdue compares the due date the request's page shows with the clock; the time to resolve is plain elapsed time, with no working hours and no time on hold taken off.
- **Queries:** one grouped count by status (the open and waiting tiles are sums of it), one count each for overdue and closed in 30 days, one grouped count by month, one by category with the names of those categories, one average, and the approvals count. No request rows are read for the figures.
- **Someone with no requests** sees "You have not raised any requests yet." with a Raise a request link (when the Catalog tab is on) in place of the tiles and charts; the approvals tile still shows where it applies.
- **The tab** is the key `dashboard` in `portal.navTabs`, placed right after Home (`src/components/portal-shell.tsx`), ticked in Setup > Self-service portal with the other tabs.
  - **Off until an administrator ticks it,** on new and existing desks alike. `navTabs` is a stored list: a list saved before this phase has no `dashboard` key and reads as off, and the default list applies only to a desk that never saved its portal settings. Adding the key to the default would have turned the tab on for those desks only. Left out of the default, it behaves the same everywhere, and a page whose content the reference never showed us does not appear unasked.
  - **With the tab off the address still answers,** as the other tabs' addresses do: only the tab row hides a switched-off module.
- **On a phone** the tiles go two to a row and the cards one after the other; the two wide drawings are left out and their tables carry the numbers, and the status bar and its legend stay.
- **Assumptions:**
  - The tab exists in the reference; its content is ours. Nothing here is modelled on what the reference's Dashboard shows.
  - "My requests" is the requester's own (see above), narrower than the list's "My open requests", which also holds what the person raised for others. The tiles' own list filters make up the difference.
  - "Waiting on me" is the status that asks the requester to confirm. No field records that an On Hold request waits for the requester rather than a supplier, so those are not claimed; "Awaiting update" on the home summary is the opposite (the requester wrote and the desk has not answered).
  - A paused request past its due date counts as overdue: the page shows the requester that date and nothing about the clock being stopped.
  - The category chart needs the Category property on the requester layout, which the standard layout does not have, so a desk sees it only after adding it there. The time to resolve and "closed in 30 days" are not tied to the Resolved on and Completed on properties: the request's History tab already tells every requester when the status changed.
  - Counts are of the request's current category and status; months are by the day it was raised.
  - The month and category bars are one colour, and every bar is labelled.
- **Not built:** a date range or any other control on the page; the dashboard as widgets of the home page; figures for the person's team, department or site; approvals by kind; requests waiting on an approver's question; trends of the time to resolve; a per-person switch for the tab; an export or a print view; the tiles' filters as cells of the home summary.
- **Tests:**
  - **Integration tests** (`src/lib/phase358.int.test.ts`, 17):
    - The counts are of the requests the person is the requester of, outside the trash; one raised for someone else counts for its requester.
    - Each tile's number equals the count of its list, built as the list page builds it; the list's own open view is wider by the request raised for a colleague.
    - Someone with no requests gets zeros, no parts and no average.
    - A filter in an address is taken only when it is one of the four.
    - Overdue and the categories are left out when the requester layout lacks the property, and the layout is read for both.
    - Statuses are worded as the portal does, paused ones as one Waiting part, open ones first, each with a colour, adding up to the total.
    - Six months are counted in the reader's zone: a request raised late on the last day of a month in UTC belongs to the next month in India.
    - The top five categories, Other and No category add up to the total.
    - The average takes the requests closed in 90 days, without the cancelled one and the one to confirm.
    - The line about other requests shows for someone who raised for a colleague, was shared a request or has a wider view, and not otherwise.
    - `dashboard` is accepted in `portal.navTabs`, is not among the defaults, and an older stored list leaves it off.
    - Tried: removing the trash check, counting what the person raised for others, dropping either layout check, counting cancelled requests in the average, and cutting months in UTC each fail a test.
  - **Browser test** (`e2e/phase358.spec.ts`, 2):
    - With the tab off there is no Dashboard tab and the address answers. Ticked, the tab is second, after Home.
    - A requester with two open requests (one late), one to confirm, one closed and one raised for a colleague reads 2, 1 and 1 on the tiles, the line about other requests, the status parts with their shares, six months with this month's four, and "1 hour" as the time to resolve; no Overdue tile and no category chart while the layout has neither property, and the list ignores `filter=overdue` typed into the address.
    - With Due by and Category on the layout, Overdue reads 1 and the category table lists the two categories.
    - Each tile opens the list with its filter's chip and exactly the requests it counted; cleared, the list shows the colleague's request again.
    - On a 390-pixel screen nothing is wider than the screen, the tables show and the wide drawings do not.
    - An admin finds Dashboard ticked in Setup, unticks it and saves: the tab is gone and the address still answers.
    - Someone who has raised nothing sees the empty text and no charts.
    - Tried: ignoring the tiles' filters on the list, and showing the tab whatever the setting, each fail the test.

## Phase 359 — Accessibility options in My account

From a comparison of the two self-service portals on 2026-12-09 (first half of gap 9; the profile picture is the other half). The reference's Personalize panel gives each person accessibility controls: a reading mask, a stronger focus ring, underlined links, increased contrast, reduced motion, and how long pop-up messages stay. They are known from its published help only; none was seen live. Ours had theme, accent, text size, time zone and date format in My account (Phases 16, 19 and later) and no accessibility options. This phase adds an "Accessibility" group there with all six. One additive migration (`20261227090000_phase359_accessibility`): a nullable JSON column `User.accessibility`. No new setting.

- **Where:** My account (`/account`, shared by requesters and technicians), a group "Accessibility" after Appearance: five checkboxes, each with a line of plain words under it, and for technicians a "Message duration" select. Its own button, "Save accessibility options".
- **Whose:** each person's own. The server action `saveAccessibility` (`src/app/account/actions.ts`) writes the signed-in person's row and reads no id from the form. The options apply on every page that person opens, portal and console, on any device they sign in on.
- **Not tied to the appearance switch.** Theme, accent and text size can be fixed for everyone by the organisation (Phase 16); these options are needs, not looks, so the group shows and saves whatever that switch says.
- **Stored** in `User.accessibility` as one JSON object holding only what is switched on, for example `{ "underlineLinks": true, "messages": "long" }`; with everything off the column is null again. Null is what everyone has until they choose, so nobody's screen changed with this phase. The value is read through a zod shape (`parseAccessibility`, `src/lib/accessibility.ts`): a key that is missing or holds the wrong kind of value reads as off, unknown keys are dropped, and anything that is not an object reads as all off. Saving locks the person's row, as the other per-person settings do (`src/lib/accessibility-store.ts`).
- **Applied** as the theme and the accent are: the root layout (`src/app/layout.tsx`) reads the person's value and puts one attribute on `<html>` per option switched on (`data-links="underline"`, `data-focus="strong"`, `data-contrast="more"`, `data-motion="reduce"`, `data-messages="long"` or `"stay"`), and `src/app/globals.css` does the rest. The page arrives drawn that way: no flash, and no script for the four CSS options. No component was restyled; the rules sit outside Tailwind's layers, so they win over the components' utility classes. An option that is off adds no attribute.
- **Underline links:** every link that reads as text is underlined at all times, not only under the pointer. Left as they are: the links of a navigation bar, a tab row or a menu, and links drawn as a button, a tile or a card (a background, a border or a shadow of their own, or a link laid out as a row): their shape already says what they are.
- **Stronger focus ring:** whatever the keyboard reaches gets a 3px outline in the title colour with a band of the surface colour around it, so one of the two shows on any background, the dark menu included. It replaces the 2px accent ring and a control's own ring or shadow while it has focus. The text editor draws it just inside its frame.
- **More contrast,** in both themes, by changing the colour values the whole app is drawn from, in the light theme, the dark theme, and "Follow my device" on a device set to dark:
  - **Light:** body text about 19:1 on a card and 17:1 on the page behind; hints, labels and record numbers about 11:1 (9.7:1 on the page); the faintest grey text (placeholders) 5.8:1 or better; lines and card borders 3.2:1 or better against the surface they are on; the borders of fields, selects and outlined buttons 5.4:1 or better; every accent step one shade darker, so white on a primary button is 5.3:1 or better with any accent; the red, amber, green and sky text and button colours one step darker.
  - **Dark:** body text about 16:1 on a card; hints and labels 10:1 or better; the faintest grey text 5.9:1 or better; lines 3.4:1 or better; field borders 5:1 or better; primary buttons darker behind their white label, links and status words brighter.
  - WCAG AA asks 4.5:1 for text and 3:1 for the boundary of a control. The values were computed from the colours, and the browser test measures body text, a hint, a field border and a primary button on the My account page in all three states.
- **Reduce motion:** transitions take no time and an animation jumps to its end and plays once; smooth scrolling is off. A device set to reduce motion gets the same whether or not the option is ticked, signed in or not. Before this phase the device's setting was not looked at.
- **Message duration** (technicians): "Standard (about 6 seconds)", "Longer (about 20 seconds)" or "Until I close them".
  - The app has two messages that close by themselves, both in the console: the notice above the Activities board after a card is moved (or when a move or a column change fails), and the message on a business view's map (its errors already stayed). Both ask one helper (`messageTimeoutMs`, `src/components/message-stay.tsx`, over `messageStayMs` in `src/lib/message-stay.ts`).
  - With "Until I close them" each shows a "Close message" button beside it, and nothing closes it otherwise except the next message.
  - No requester page has such a message, so requesters are not shown the select; a value posted without it is not taken, and someone who was a technician keeps what they chose.
  - Every other message (the green and red lines of a saved form) already stays until the next action, and is not affected.
- **Reading mask** (`src/components/reading-mask.tsx`, mounted by the root layout only for a person who ticked it): a band across the whole window, 6rem tall (it grows with the text size), follows the pointer; everything above and below is dimmed.
  - **It takes no clicks and no typing:** the band is drawn over the page with pointer events off and never holds focus, so links, buttons, fields, scrolling and text selection work as without it.
  - **The keyboard moves it too:** when focus lands on something by the keyboard (or in a field), the band centres on it.
  - **Above dialogs:** the band is a popover, drawn in the browser's top layer; when a dialog opens over the page the band is put on top again, so the dialog is masked like the rest.
  - **Nothing is drawn** until the pointer first moves or the keyboard first focuses something: where the person is reading is not known before that.
  - **Escape hides it** for this browser tab (kept in the tab's session storage, so the next pages stay unmasked), and a "Show reading mask" button appears at the bottom of the page to bring it back. An Escape the page itself uses does not hide it: with a dialog, a drop-down menu or a list of suggestions showing, or when a control marks the key as used, that closes first and the mask stays. Unticking the option in My account removes the mask and the button.
  - Not printed.
- **Assumptions:**
  - The reference's six controls are known by name and one line of help each. This is the plain reading of each; nothing here is modelled on how the reference draws or words them.
  - "Links in text" is decided by how a link is drawn, in one CSS rule, not link by link. A sortable column heading is a link in text and is underlined.
  - "Longer" is 20 seconds whatever the message. A message whose own time is longer than that keeps it.
  - The message duration is offered to technicians only because only console pages have such messages today. A self-closing message added to the portal later should use the same helper, and the select should then be shown to everyone.
  - Escape hides the mask for the tab and not for good: the setting is the lasting switch. A new tab or a new sign-in shows the mask again.
  - The band's height, its dimming (55% black) and its accent-coloured edges are fixed.
  - On a touch screen the band goes where the finger touches; it does not follow a scroll.
  - In a browser without popovers the band is a fixed box above the page; a modal dialog there is drawn over it.
  - The sign-in page and the other signed-out pages carry no options (nobody is signed in), except the device's reduce-motion setting.
  - More contrast changes the shared colour values. Colours a person or an administrator picked (row colours, status and priority colours, category icons, the portal's hero), charts and pictures are left as chosen. The faintest dividers inside a card are decoration and stay faint; every control keeps a border of 3:1 or better.
- **Not built:**
  - Following the device's own "more contrast" or forced-colours setting; the option is a switch in My account only.
  - Organisation-wide defaults for these options, or an administrator setting them for someone else.
  - A switch for the options outside My account (in the header or the account menu).
  - A choice of the mask's height, colour or dimming; a reading ruler (a line without dimming).
  - A duration for the tick the Copy buttons show for a second and a half: it is an icon change, not a message.
  - The profile picture, the other half of the gap (next phase).
- **Tests:**
  - **Integration tests** (`src/lib/phase359.int.test.ts`, 12):
    - Null, a string, a number, an array and other non-objects read as all off; known keys are kept, a wrong value reads as off, unknown keys are dropped.
    - Only what is switched on is stored, and nothing when everything is off.
    - One attribute per option that is on; none for one that is off.
    - A message gets its own time, 20 seconds for "long" (never less than its own time), and no end for "stay".
    - A ticked box reads as on, a box not posted as off; the message duration is taken only where it is offered and only when it is on the list.
    - The action writes the signed-in person's row; another person's id in the form changes nothing, and the two other people stay null.
    - Everything off puts the column back to null.
    - A technician sets the message duration; a requester's posted duration is not taken; a former technician keeps theirs.
    - A broken stored value reads as all off (or as its valid keys), and the next save replaces it.
    - Tried: taking the duration from any form, dropping the per-key fallback of the shape, storing every key, letting "long" shorten a longer message, accepting a duration that is not on the list, and saving to an id posted in the form each fail a test.
  - **Browser test** (`e2e/phase359.spec.ts`, 4):
    - A requester with nothing ticked has no accessibility attribute on the page, is not shown Message duration, and a field border measures under 3:1. With four options ticked the page carries the four attributes at once.
    - More contrast: body text 7:1 or better, a hint 4.5:1 or better, a field border 3:1 or better and a primary button's label 4.5:1 or better, measured in light, in dark and in "Follow my device" on a dark device.
    - Underline links: a request's title in the portal list is underlined; the Home tab and the Raise a request button are not.
    - Stronger focus ring: the first thing Tab reaches has a 3px solid outline and the surrounding band.
    - Reduce motion: a home tile's slide takes no time; with the attribute taken off it takes time again, and no time once the device asks for less motion.
    - Reading mask: it appears with the first pointer move, centred on the pointer, and follows it; it spans the window, takes no pointer events, and a field under it can be typed in; Tab centres it on the focused element; a tab under it is clicked and opens; with the account menu open Escape closes the menu and the mask stays; the next Escape hides it, on the next page too, and "Show reading mask" brings it back; unticked, it is gone.
    - In the console, as a technician: the header's New menu takes Escape and the mask stays; with the Row colours dialog open the mask is still on, a field in the dialog can be filled, and Escape closes the dialog and then the menu while the mask stays.
    - Message duration on the Activities board: with "Until I close them" the notice is still there 8 seconds after a card moved, with a Close message button that clears it; with "Longer" it is there after 9 seconds and gone by itself later; with "Standard" it is gone within 9 seconds and there is no button.
    - The two fixture people are put back to everything off when the file ends.
    - Tried: removing the dark block of More contrast, or its "Follow my device" copy (body text then measures 1:1), not following the device's reduce-motion setting, underlining the links drawn as buttons, letting the mask take pointer events, hiding the mask on any Escape, looking only at drop-down menus before hiding it (the header menu and the dialog are missed), not moving the band with keyboard focus, and the board ignoring the chosen duration each fail a test.

## Phase 360 — A profile picture

From a comparison of the two self-service portals on 2026-12-09 (second half of gap 9; the accessibility options were the first, Phase 359). The reference lets each person upload a profile picture, shown in place of their initials, and lets them pick a navigation layout for the portal. Both are known from its published help only; neither was seen live. Ours showed initials everywhere. This phase adds the picture: a person uploads, replaces and removes their own in My account, it shows in the header of the portal and the console and beside their comments, and an administrator can take one away. One additive migration (`20261228090000_phase360_profile_picture`): three nullable columns on `User`. No new setting. One new route, `GET /avatars/[id]`. The navigation layout choice was left out (see "Not built").

- **Where:** My account (`/account`, shared by requesters and technicians), a group "Profile picture" under the name and e-mail: the current picture or the initials in a round frame, a file field with "Upload picture" (or "Replace picture"), and "Remove picture" once there is one. Removing asks first.
- **Whose:** each person's own. The server actions `saveMyPicture` and `removeMyPicture` (`src/app/account/actions.ts`) write the signed-in person's row and read no id from the form. Not tied to the appearance switch (Phase 16) or to "requesters may edit their details": a picture is neither a look the organisation fixes nor a directory detail.
- **What is taken:** PNG, JPEG and WebP, 2 MB at most. Nothing else: not GIF, not SVG, not any other file.
- **How the type is checked** (`sniffAvatar`, `src/lib/avatar.ts`): from the file's own first bytes, never from its name or from the type the browser states. A PNG starts with the eight bytes of the PNG signature; a JPEG with `FF D8 FF`; a WebP with `RIFF`, four bytes of length, then `WEBP` and a `VP8 `, `VP8L` or `VP8X` chunk. A file that starts any other way is refused with "Use a PNG, JPEG or WebP picture. Other kinds of file, GIF and SVG included, are not taken." A PNG named `.gif` is a PNG; an SVG named `.png` is refused. The checked type is the one stored and the only one ever served. The size is checked from the bytes too; the store (`setAvatar`, `src/lib/avatar-store.ts`) repeats both checks whoever calls it.
- **Stored:**
  - **The file** goes through the storage layer into a folder of its own, `avatars/`, under a name the server makes (32 random hex characters, no extension): `saveBufferIn("avatars", …)` in `src/lib/storage.ts`. The uploaded name is not kept anywhere.
  - **On `User`:** `avatarKey` (where the file is), `avatarType` (the checked type: `image/png`, `image/jpeg` or `image/webp`) and `avatarVersion` (16 random hex characters, new with every upload, carried in the picture's address). All null: no picture, which is what everyone has until they upload one.
  - **Replacing** writes the new file, points the row at it under a lock on the person's row (as the other per-person settings do), then deletes the old file. If the row cannot be written, the new file is deleted again. **Removing** nulls the three columns and deletes the file.
  - Only a key of the form `avatars/<32 hex>` is ever read or deleted as a picture, whatever a row holds: a row pointing at another stored file (an attachment's) serves nothing, and removing that "picture" leaves the file alone.
- **Served** by `GET /avatars/<person's id>?v=<token>` (`src/app/avatars/[id]/route.ts`):
  - **Signed-in people only.** Any signed-in person may see anyone's picture, since it shows beside the person's name. Without the sign-in cookie the proxy sends the request to the sign-in page, as for every page; with a cookie that is not a session the route answers 401.
  - **404** for an unknown person, a person without a picture, a stored type that is not one of the three, or a missing file.
  - **Headers:** `Content-Type` is the stored type; `X-Content-Type-Options: nosniff`; `Content-Disposition: inline` with the fixed name `profile-picture.png`, `.jpg` or `.webp`; `Content-Security-Policy: default-src 'none'; sandbox`, so a picture opened by itself loads nothing and runs nothing. The refusals (401, 404) carry the same policy.
  - The proxy (`src/proxy.ts`) puts the pages' policy on every response, which would replace the route's stricter one; for addresses under `/avatars/` it now leaves the policy to the route.
  - **Caching:** private, never shared. With the current token in the address the browser may keep its copy for a day (`private, max-age=86400, immutable`), because a new picture gets a new address; any other address (no token, an old one) is `private, no-cache` and gives the current picture. Refusals are `no-store`.
- **Shown** by one shared component, `Avatar` (`src/components/avatar.tsx`): a round frame of the caller's size holding the picture, or the initials when there is none. The picture fills the frame and is cropped to it (`object-fit: cover`), never stretched. It is decoration beside a name that is written out, so it is hidden from screen readers. It replaces the two copies of the initials code and is used:
  - in the header's account menu, on the button and inside the open menu, in the portal and in the console (the signed-in person's own picture; the token travels with the session's user, so the header needs no further read);
  - beside each comment and reply of the shared comment thread: announcements (portal and console), solutions, projects and their milestones, and tasks;
  - in My account, and on the person's page in Setup.
  - Display code reads only the person's id and token; the storage key never leaves the server.
- **An administrator** with Setup rights over users sees the picture at the top of the person's page (Setup > Users & permissions, technicians and requesters alike) with "Remove profile picture" (`removeUserPicture`, `src/app/(console)/admin/users/actions.ts`). It deletes the file, and the person's initials show again; they can upload another. Only the person sets a picture; only the person and such an administrator remove one.
- **Audit log:** setting and removing are recorded on the person (`profilePicture: "set"` or `"removed"`) with who did it, the person or the administrator. The file's name is not recorded.
- **People who leave:**
  - **Deactivated:** the picture stays, as their name, their comments and their other files do; it still shows beside what they wrote.
  - **Anonymized** (Phase 252, the only way a person is removed here): the three columns are cleared with their other details and the file is deleted, so the old address answers 404. An anonymized person cannot be given a picture.
- **Assumptions:**
  - The reference's picture is known by one line of help. This is the plain reading: one picture per person, uploaded by the person, shown where their initials were.
  - No image library is installed, so the picture is served exactly as uploaded: not resized, not cropped on the server, not re-encoded. The 2 MB limit is the guard on what every viewer downloads, and the fixed round frame does the cropping. A camera's details inside the file (place, device) are served with it. An animated WebP or PNG is taken and plays.
  - 2 MB is fixed. A file above the framework's limit for a posted form (26 MB) is refused by the framework before the action runs, without the plain message.
  - Everyone signed in may see every picture, requesters included: the same people already see each other's names beside comments.
  - A browser that already holds a picture can still open it by its old address for up to a day after it is removed or replaced. Pages carry the new address, or the initials, at once, and nobody else is given the old picture.
  - Initials are the first letters of the first two words of the name, as before.
- **Not built:**
  - **The navigation layout choice.** The console already gives each technician three layouts (sidebar, icons only, top bar; Phase 96). The portal has one: a top bar with one row of tabs under it, which the choice of which tabs show, the Dashboard tab (Phase 358) and the installable app (Phase 346) are built on. A second portal layout is a second shell to draw and test at every width, with a default of its own beside the console's: not small, and not safe to add beside a picture upload.
  - The picture in other places that name a person: a request's conversation and notes, the requester's details on a request, technician and requester lists and pickers, approvals, chat, the technician availability list, notifications and e-mails. They keep what they showed.
  - Cropping or zooming before upload; resizing, re-encoding or stripping a camera's details on the server (each needs an image library).
  - An organisation switch to turn pictures off; an administrator uploading for someone else; a picture taken from the directory at sign-in with Microsoft.
  - Telling an animated picture from a still one.
- **Tests:**
  - **Integration tests** (`src/lib/phase360.int.test.ts`, 24):
    - A PNG, a JPEG and the three kinds of WebP are known from their first bytes; a GIF, an SVG, a web page, a BMP, another RIFF file, a cut-off header and an empty file are not. The refusals are in plain words; a file of exactly 2 MB is taken, one byte more is not.
    - The address carries the id and the token, and there is none without a picture; initials come from the first two words; the signed-in user carries the token.
    - An upload is stored under `avatars/` with a 32-hex name and the type read from the bytes, whatever the file was called; nobody else's row changes.
    - A PNG named `.gif` and stated as a GIF is stored as a PNG; a JPEG stated as a PNG as a JPEG.
    - An SVG, a GIF and a web page stated as PNGs are refused, the picture there was stays, and no file is left behind.
    - Over 2 MB and a form without a file are refused, by the action and by the store.
    - Replacing gives a new file and a new token and deletes the old file; removing deletes the file, and removing nothing is no error.
    - An id posted with the form changes nobody else's picture.
    - The audit log holds "set" then "removed" for the person.
    - Serving: 401 signed out; another signed-in person gets the bytes with the stored type, `nosniff`, the fixed inline name, the strict policy and the day's private caching; no token or an old token is `no-cache` and gives the current picture; unknown person, no picture and a removed picture are 404.
    - Without the cookie the proxy redirects to sign-in; with it the proxy adds no page policy under `/avatars/`, and still adds it to `/account`, `/avatars` and `/avatarsx/1`.
    - A row changed by hand serves nothing: another type, an attachment's key (a real PNG), a path out of the folder, a missing file; removing the picture then leaves the attachment's file on disk.
    - An administrator removes a picture, file included, and the audit log names them; someone without the right is refused and the picture stays.
    - A deactivated person's picture is still served. An anonymized person's columns are cleared, the file is gone, the address is 404, and a new upload for them is refused with no file left behind.
    - Tried: taking any file as a PNG, not checking the size, serving without the sign-in check, keeping the old file on replace, keeping the file on remove, keeping the new file when the row write fails, reading any key, deleting any key, serving any stored type, saving to an id posted in the form, removing without the Setup right, keeping the file or the columns of an anonymized person, letting an anonymized person upload, the pages' policy on pictures, and caching every address each fail a test.
  - **Browser test** (`e2e/phase360.spec.ts`, 2):
    - A requester starts with initials in the header. An SVG named `.png` is refused with the plain message. A red PNG, wider than tall, is saved: the header shows it at once, drawn red, in a round frame as wide as tall with the picture cropped to fill it; its address holds no part of the file's name.
    - The address answers with `image/png`, `nosniff`, the fixed name, the strict policy and private caching. It shows on the portal home and twice in the open account menu.
    - A browser without the cookie is sent to sign-in; one with a made-up cookie gets 401.
    - A blue PNG replaces it: a new address, the header is blue, and the old address is no longer cacheable. Removed: initials again, the address is 404, and so is a made-up person's.
    - The requester comments on an announcement; the picture shows beside the comment in the portal, and an administrator sees the same picture beside it in the console while their own header still shows initials.
    - The administrator uploads their own: the console's header shows it.
    - On the requester's page in Setup the administrator sees the picture and removes it; the administrator's own stays. The requester then has initials in the header and beside the comment, the old address is 404, and the Setup page is not theirs to open.
    - The two fixture people are left without a picture when the file ends.
    - Tried: initials in the portal header, in the console header, or beside comments when there is a picture; stretching the picture instead of cropping it; not refreshing the header after a save; serving without the sign-in check; and the proxy putting the pages' policy on the picture each fail a test.

## Phase 361 — Help on request forms: text blocks and a help card

From a comparison of the two self-service portals on 2026-12-09 (first half of gap 10; the catalog layouts are the second half, Phase 362). On the reference a request template's form can carry text blocks placed among its fields (a heading or a note the requester reads while filling in the form, not a field that stores a value) and a help card for the template: a titled block of guidance shown with the form in the portal, which the requester can collapse and open again. Both are known from its published help only; neither was seen live. Ours showed only the template's description. This phase adds both: an administrator places text blocks in a template's form layout and in its requester view, and writes a help card on the template; the portal's form for the template shows the card above the form, open, with its title as the button that collapses it. One additive migration (`20261229090000_phase361_template_help`): two nullable columns on `RequestTemplate`. No new setting. No new route.

- **Text blocks**
  - **What one is:** an optional heading (one line, 120 characters at most) and an optional text (2000 characters at most, line breaks kept); at least one of the two. It is no field: it has no value, no "hide" or "required" setting, no default, and nothing is stored for it on a request.
  - **Where an administrator sets them:** the template's page (Setup > Templates > Request templates), in both designers: "Form layout" (the technicians' form) and "Requester view" (the portal's form). Each designer's table lists its blocks as rows among the fields' rows ("Text block 1", "Text block 2", numbered as they come on the form), each with its heading, its text and a "Remove" tick box, and the same section, column and order controls and drag handle as a field.
  - **Add:** each designer ends with two rows "New text block 1" and "New text block 2", set to "Not on the form". Typing words into one and choosing its section adds the block on Save; the page then offers two fresh rows. A new row left empty is nothing. A layout holds at most 10 blocks; a full one offers no new rows.
  - **Edit and move:** change the words in the row; change its section, column or order, or drag the row, as for a field. A block with the same order number as a field comes after the field.
  - **Remove:** tick "Remove", or clear both the heading and the text. "Back to the standard form" and "Back to the usual portal form" put the layout back as a whole, so they take its blocks with it.
  - **Refused, with the message beside the row, nothing saved and nothing typed lost:** a heading over 120 characters, a text over 2000, a new block with words but no section ("Choose a section for this text block, or clear its text."), and an eleventh block. Nothing is cut short. The limits are checked by the save action; the fields' `maxlength` is only a convenience.
  - **The two layouts are separate.** A block in the technicians' form is not in the requester view, and the other way round, as their fields already are.
  - **Stored** inside the layout JSON the template already has (`formLayout`, `requesterLayout`): the block is an item of a section's column like a field, written `text.<id>` (the id is up to 12 lower-case letters and digits; the page gives `t1`, `t2`, …), and the layout gains a `texts` map from id to `{ heading, body }`. A layout without blocks is stored exactly as before, with no `texts`. A template whose designer is arranged as the standard form but holds a block is stored as a layout of its own, since the standard form has none.
  - **Read safely** (`parseFormLayout`, `parseRequesterLayout` in `src/lib/requests/form-layout.ts`): a block is kept only when a section places it and `texts` has words for it; each once; 10 at most. A key with no words, words no section places, a block that is not two strings, an over-long one, a heading of several lines and an id of another shape are all dropped, and the fields around them are untouched. The parsers already dropped any item they did not know, so code that reads a layout by field name (`requesterShown`, `requesterEditable`, the additional-field helpers, the Phase 287 carry-over) never sees a block: the two lists of a view's fields leave blocks out.
  - **Shown** by the one component that draws every request form (`RequestFields`, `src/app/(console)/requests/request-fields.tsx`), at the block's place among the fields, as a bordered note: the heading as a heading, the text under it. So a requester view's blocks show on the portal's new-request form and on the portal's edit form, and a form layout's blocks on the technicians' new-request and edit forms.
  - **Not shown** on a request's own page, in the portal or in the console: those pages do not use the form layouts.
  - **Validation is as before.** A block posts nothing, and anything posted under a block's name is read by nobody. Required fields are checked from the list of the view's fields, which has no blocks. Form rules act on fields; a block has no wrapper for a rule to show, hide or make mandatory, and no rule can name one.
- **The help card**
  - **What it is:** a title (one line, 120 characters at most) and a text (4000 at most, line breaks kept). Both or neither: a title without a text, or a text without a title, is refused with the message beside the empty one.
  - **Where an administrator sets it:** a group "Help card" on the template's page, between the two designers: "Help card title" and "Help card text". Clearing both removes the card.
  - **Stored** in two nullable columns of `RequestTemplate`, `helpTitle` and `helpBody` (`src/lib/requests/template-help.ts`). Not in the layout JSON: that column is null for every template on the standard form, and "Back to the usual portal form" clears it as a whole, which would take the card with it. The template's other JSON columns are keyed by field. A save from a page that posts neither field leaves the stored card alone.
  - **Shown** on the portal's new-request form for the template (`/portal/new/<template>`), above the form and under the page's heading (`TemplateHelpCard`, `src/components/template-help-card.tsx`): the title on a button, the text under it. Open when the page loads.
  - **Collapse and open:** the title is a real button with `aria-expanded` and `aria-controls`; a click, Enter or Space closes the text and opens it again. Collapsed, only the title's row shows. It is reached with Tab like any button and shows the usual focus ring.
  - **Not remembered:** every visit to the form starts with the card open. Nothing is kept on the device or on the server.
  - **Not shown** to technicians, on the portal's edit form, on a request's page, in the catalog's list of templates, or in e-mail.
- **Plain text only.** Headings, titles and texts are drawn as text: React escapes them, and nothing in them is read as HTML, as formatting or as a link. `<b>` typed into a text shows as `<b>`. Line breaks show because the text is drawn with `white-space: pre-line`; runs of spaces collapse. Text is stored with its line breaks as single line feeds and without space at either end; a line break typed into a heading or a title becomes a space.
- **Who may save:** the same people as before. Blocks and card are read inside `saveTemplate` (`src/app/(console)/admin/templates/actions.ts`), after its existing check that the person may manage request templates (`admin.templates`); there is no second way to write either.
- **Audit log:** the template's entry gains the card's title and text when the page posted them. The layouts are not in the entry, as before.
- **Copying a template:** there is no copy, duplicate, export or import of request templates in this application; templates are made on the template page or by the seed. So nothing had to be taught to carry blocks or card. The seed's templates have neither.
- **Assumptions:**
  - The reference's two features are known from its published help. This is the plain reading of both: text among the fields that stores nothing, and one card of guidance per template that the requester can fold away.
  - The help says the card is shown "beside or above" the form. Ours is above: the portal's form is one column as wide as the page, and above is where it is read before the first field at every width.
  - Blocks are added through rows the page already offers, two at a time, and not by a button that adds a row at once: the designers are plain form fields sent with Save, and stay usable without scripts.
  - The limits (10 blocks to a layout; 120, 2000 and 4000 characters) are ours. A note longer than 2000 characters belongs in the card or in a solution.
  - The technicians' form gets blocks too, since the same component draws both forms. The card is for requesters only, as on the reference.
  - A block shows whatever form rules do to the fields around it.
  - A block sits in one column of its section, as a field does. In a section whose other column is empty it takes the full width.
- **Not built:**
  - Remembering that a requester collapsed the card.
  - Formatting in a block or the card: bold, lists, links, pictures. They are plain text.
  - Form rules that show or hide a text block.
  - The card on the technicians' forms, on the portal's edit form, or beside the form in a second column.
  - Text blocks on other forms: problems, changes, releases and tasks.
  - Adding more than two blocks in one save, and a block that spans both columns of a two-column section.
  - Copying or exporting templates (there is none; see above).
  - The catalog's layouts (panel, card, list): Phase 362.
- **Tests:**
  - **Integration tests** (`src/lib/phase361.int.test.ts`, 17):
    - A stored layout keeps its blocks where they were placed, with their words trimmed and their line breaks kept, in both layouts; a block no section places is dropped; every field is still on the technicians' form once.
    - Blocks are no fields: the lists of a view's shown and editable fields, the additional-field helpers and the reader of a posted portal form never name one.
    - A layout without blocks parses exactly as before, with no `texts`; a key with no words and words with no key come to nothing.
    - Over-long and malformed blocks are dropped (a heading or a text one character too long, empty, a number, an object, a list, a string, null, a heading of two lines, ids of another shape) while a block at exactly the limits stays and the fields keep their order.
    - Odd column contents (objects, numbers, null, lists) and odd `texts` values crash neither parser.
    - At most 10 blocks to a layout; the ids offered for new rows are the first free ones, and none once the layout is full.
    - The Phase 287 carry-over of an unlisted additional field keeps the layout's blocks.
    - What the page posts is read with its words; removed and empty blocks are left out; a heading typed over two lines becomes one.
    - Too long, no section (empty, 0, 7, a word, 1.5) and an eleventh block are errors against their own field; exactly at the limits is not; a line break counts once however the browser sent it.
    - A posted block takes its place among the fields, and makes the standard form a layout of its own; without the block the same page stores no layout.
    - The help card is both parts or none, each within its limit, and a page that posts neither field changes nothing.
    - `saveTemplate` stores the blocks in the two layouts and the card in its columns.
    - It refuses a text that is too long, a block with no section and half a card, naming the field, and the stored template is unchanged (its time of last change included).
    - A technician without the template right, a requester and nobody signed in are refused (through the real session and permission check), for an existing template and a new one; nothing changes and nothing is created.
    - A block is edited and moved to another section and column, a second is added before the fields, both are removed (tick box, cleared words), "Back to the usual portal form" drops the blocks even when one is too long to save, the card stays through saves that do not post it, and posting both fields empty removes it.
    - A requester raises a request in the portal from the template: a mandatory description is still asked for, a blank subject is still refused, the request is created, and what was posted under the block's name is stored nowhere.
    - A technician raises one from the template's form: the mandatory description is still asked for, the request is created with no additional values, and the template's form rules load without naming a block.
    - Tried: listing blocks among a view's fields, taking stored blocks of any length, no limit of ten when reading, keeping words no section places, saving a text or a heading that is too long, dropping a new block with no section without a word, an eleventh block, ignoring the "Remove" tick box, saving without the template right, not storing the card, not passing the blocks to the requester view or to the form layout, reading the blocks of a layout being put back, saving despite the errors, half a card, a card of any length, and clearing the card when the page does not post it each fail a test.
  - **Browser test** (`e2e/phase361.spec.ts`, 1; the template is named per run):
    - An administrator fills a new block in the requester view (a heading, two lines of text holding `<b>`), one in the form layout, and the help card. A second new block with words but no section is refused with its message and nothing typed is lost; cleared, the template saves.
    - Reopened, the blocks are rows of their designers with their words, and the card's fields hold what was typed.
    - A requester opens the portal's form: the card is above the form, open, its text on two lines; the block is in the form after the subject and before the description, its heading a heading, its `<b>` shown as typed and not drawn; the technicians' block is not there; the browser reports no duplicate keys and no redrawn page.
    - The card collapses on a click (the title stays, the text is hidden, `aria-expanded` is false), opens with Enter, collapses with Space, opens with a click.
    - The requester fills in the subject and the description and submits: the request's page opens with the subject, and shows neither block nor card.
    - The administrator's new-request form for the template shows the technicians' block and no card; so does the edit form of the request raised; the request's page in the console shows no block.
    - The block's heading is changed and it is moved below the description; the portal's form follows.
    - The block is removed and the card cleared; the portal's form shows neither.
    - Tried: drawing a block's text as HTML, dropping a block's line breaks, leaving blocks out of the form, the card closed when the page loads, dropping the card's line breaks, no `aria-expanded` on the card's button, keeping the card's text on screen when collapsed, the same key for the card and the form, and no card on the portal's form each fail a test.
  - **Older tests run with this phase:** unit tests of the layouts, the carry-over and the form rules (4 files, 26); integration tests of the requester view, the portal's forms and the template carry-over, with the two phases before this (9 files, 67); browser tests of the template designers, form rules, the portal's forms and the request forms (23 files, 137).

## Phase 362 — The service catalog as panels, cards or a list

From a comparison of the two self-service portals on 2026-12-09 (second half of gap 10; the form's text blocks and help card are Phase 361). On the reference the requester can look at the catalog of request templates in three layouts and switch between them on the catalog page: a panel view (each category a panel holding its templates), a card view (one card per template) and a list view (compact rows). This is known from its published help only; it was not seen live. Ours had one layout, the rows. This phase adds a view control to the portal's catalog (`/portal/catalog`) with Panel, Card and List, each person's own choice, kept across visits and devices. No migration and no new setting: the choice is kept in a column the user record already has.

- **The view control** (`CatalogViewSwitch`, `src/app/portal/catalog/view-switch.tsx`): three joined buttons in the catalog's toolbar, drawn like the request list's layout toggle, in a group named "Layout". Each is a real button named Panel, Card or List; the current one carries `aria-pressed="true"`. Tab reaches each and Enter or Space picks it. A click saves the layout and the page comes back in it, in the category and search the person was on.
- **The three layouts** draw one set of templates:
  - **List** is the catalog as it was before this phase: one row per template with its name as the link to its form, its category (when all services or a search is shown), its cost where costs show, and two lines of its description.
  - **Card:** a grid of cards (one column on a phone, two, then three on a wide screen). A card has the template's kind icon, its name, its category (as in List), three lines of its description and its cost where costs show. The name is the card's one link, and the link covers the whole card.
  - **Panel:** each group of the tree is a panel with its name as a heading, its icon and its count of services, the category's description when all services are shown, and its templates as links with two lines of description and the cost where costs show. The groups and their order are the tree's: "Report a problem" (incident templates without a category), the service categories in their Setup order and then by name, "Other requests". Two panels to a row on a wide screen. Inside a category of the tree, the panels are that one panel.
- **The default is List,** so nobody's catalog changes until they choose.
- **One set of templates for every layout.** The page loads what it loaded before (`visibleTemplates` for the signed-in person's portal profile, `src/lib/portal.ts`), narrows it to the category and search in the address (`catalogMatches`), and each layout only draws that set; the panels are the same templates grouped (`catalogGroups`). No layout has a query of its own, so a template or a category the person may not use is in none of them, a search finds it in none, and a category outside the person's tree still shows all services. The tree, the search box and the count are as before. Grouping, matching and the labels moved from the page into `src/lib/portal-catalog-view.ts` so the page and the tests share them.
- **Costs** show in a layout only when the portal's "show costs" setting is on and the template has a cost, worded the same in all three.
- **Where the choice is kept:** in `User.listDensity`, the JSON value that holds a person's display density per list, under a key of its own, `portalCatalog` (for example `{ "requests": "compact", "portalCatalog": "card" }`). The default is stored as nothing. Saving a list's density keeps the catalog's layout (`withDensity`, `src/lib/list-density.ts`), and saving the layout keeps the densities (`withCatalogView`); the save reads and writes under the user row's lock (`saveCatalogView`, `src/lib/portal-catalog-view-store.ts`), so two saves at the same moment both stay.
- **The save** (`saveCatalogViewAction`, `src/app/portal/catalog/actions.ts`) needs someone signed in and writes only that person's own choice: the form names no person, and a person named in a forged form is ignored. Only one of the three layouts is accepted; an unknown value, no value, two values or a file is refused with "Choose Panel, Card or List." and nothing is written. A stored value that is not one of the three reads as the default.
- **Assumptions:**
  - The reference's three views are known from its published help. This is the plain reading: the same catalog drawn three ways, switched on the page, the choice the requester's own.
  - The help does not say which view a new requester gets. Ours is List, the layout the catalog had, so the phase changes nothing for anyone who does not touch the control.
  - A card shows the template's kind icon. Templates have no picture of their own in this application, so there is none to show.
  - The choice follows the person, not the device: it is on their user record, as their lists' columns and densities are.
- **Not built:**
  - An organisation-wide default layout, or a layout per requester group.
  - A `?view=` address parameter for one visit.
  - A picture per template or per category.
  - The three layouts on the portal home's "Frequently used templates" widget or in the template picker of the new-request form.
- **Tests:**
  - **Integration tests** (`src/lib/phase362.int.test.ts`, 15):
    - The layouts are Panel, Card and List, and List is the default; a stored value reads as the default unless one of the three is there.
    - The layout is stored beside the densities, which stay as they were; the default is stored as nothing; a list's density saved over the same value keeps the layout.
    - A person's layout is the list until they choose; it is saved for them and leaves another person's alone; anything but the three is refused and nothing is written; the layout and the densities do not disturb each other.
    - The view control's save writes the signed-in person's own choice whatever else the form names; it refuses an unknown layout, none, two at once and a file, and saves nothing; it needs someone signed in.
    - What the layouts draw is the templates the person may use, the same set for all three; a template hidden from the person is in none; the groups are the tree's (incidents, the categories in their Setup order, the rest); the category and the search narrow every layout the same way.
  - **Browser test** (`e2e/phase362.spec.ts`, 1; the categories and templates are named per run):
    - A requester opens the catalog in List with List pressed and finds the run's template with its category, description and link to its form; a template only another department may use, and its category, are nowhere on the page.
    - With the portal's costs off and then on, the template's cost is absent and then present in each of the three layouts.
    - Card: one card for the template with one link; a click anywhere on the card opens its form. Panel: the category is a panel named by a heading with its description, holding the template's link; inside the category the panels are that one panel.
    - The search stays in the address when the layout changes and narrows every layout; a search for the hidden template finds nothing in any layout, and its category's own address shows all services without it.
    - By keyboard: a focused button is picked with Enter, the next with Space.
    - The last layout is there after a reload and in a second browser signed in as the same requester at phone width, where the control and the cards stay inside the screen; another person's catalog is still List.
  - **Older tests run with this phase:** the Phase 356 integration test with this one (2 files, 27); browser tests of the portal, the frequently used templates and the portal's request list with this one (4 files, 17).

## Phase 363 — Asset self-audit in the portal

From a comparison of the two self-service portals on 2026-12-09 (gap 11). On the reference a technician who runs an asset audit can leave part of it to the people who hold the assets: a requester sees, among the assets assigned to them, the ones being audited, and marks each Audited (they have it) or Missing. This is known from its published help only; it was not seen live. Ours had the physical audit of Phase 15, which only technicians could answer: by scanning a tag or marking an item by hand. This phase adds a switch per audit, "Ask the people who hold these assets to confirm them", and the two answers on the portal's Assets tab (`/portal/assets`, the "My assets" view). Migration `20261230090000_phase363_audit_holder_answers` is additive: `AssetAudit.askHolders` (boolean, off for every existing audit), `AssetAuditItem.holderId` and `holderAnsweredAt`, and an index on `AssetAuditItem.assetId`. No new setting and no new route.

- **The switch** is per audit and off unless ticked, so an audit is the technicians' own as before. It is a checkbox on the "Start an audit" form (`/assets/audits`) and, with a Save button, on an open audit's page (`/assets/audits/[id]`). Turning it on or off needs what running an audit needs (edit access to assets) and an open audit (`setAskHolders`, `src/lib/assets/audits.ts`). Off, the portal stops asking at once and takes no more answers; the answers already given stay on their items. The list of audits shows "Holders are asked" under an open audit that asks.
- **What the requester sees** (`myAuditQuestions`, `src/lib/portal-assets.ts`): while an open audit with the switch on holds an item for an asset assigned to the signed-in person, that asset's row on "My assets" gets an "Audit" column with "Being audited:" and the audit's name, and two buttons, "Audited" and "Missing", with an optional note. The column is there only while some audit asks the person something. Above the list a short notice says how many of their assets wait for an answer ("2 assets are waiting for your answer in an asset audit."), counted once per asset however many audits ask.
- **Answering:** "Audited" records the item as found, by the holder, at that moment; "Missing" records it as missing. The note (up to 300 characters) is kept with the answer. Afterwards the row shows "Audited" or "Missing", "(your answer, date)" and their note, and the same two buttons under "Change to:", for as long as the audit is open and no technician has recorded the item.
- **The buttons** are real submit buttons in a form per item, reached with Tab and pressed with Enter or Space. Every row has the same two words, so each button's accessible name carries the asset: "Mark Laptop (TAG-1) as Audited", "Report Laptop (TAG-1) as Missing". The note field is labelled "Note for Laptop (optional)".
- **The checks are on the server** (`answerAsHolder`, called by `answerAudit` in `src/app/portal/assets/actions.ts`); the item named in the form is only a claim:
  - Someone must be signed in; nobody signed in is sent to sign in.
  - The item must belong to an audit that is open and has the switch on.
  - The item's asset must be assigned to the signed-in person at that moment, by the rule the "My assets" view lists by. Both use one function (`myAssetsWhere`), so there is no second rule: an asset reassigned or handed in after the audit started is no longer its former holder's to answer, and a deleted asset is nobody's.
  - The answer must be one of the two values the form posts; anything else, none, two at once or a file is refused with "Choose Audited or Missing.".
  - A note over 300 characters is refused beside the field, not cut.
  - The item must be waiting or hold a holder's answer; one a technician has recorded is settled.
  - Every reason an item is not the person's to answer gives the same refusal, "This asset is not waiting for your answer.", so the answer tells a stranger nothing about audits or other people's assets.
  - The write repeats the same conditions, so a technician's mark or a closing audit that lands between the check and the write wins.
- **Only the holder answers.** A department head or a manager who sees other people's assets in the portal (the department and team views of Phase 342) is asked nothing about them and is refused if they post an answer for one. Those views show no audit column.
- **What the requester does not see:** the questions carry the audit's name and the person's own item, nothing else. There is no list of audits, no other item and no other person's asset in the portal, and the audit's console page is not theirs to open. When an asset moves to a new holder during the audit, the new holder is asked afresh: they do not see the former holder's answer or note, and their answer replaces it.
- **The technician's mark wins.** A technician can still record any item as before, and doing so takes the holder's answer, and the holder's note, off the item:
  - Scanning the tag of an asset its holder reported missing, or confirmed, records it as found by the technician. (Scanning an asset a technician already found still answers "was already found".)
  - "Missing" on an item the holder confirmed, or "Confirm missing" on one the holder reported, records it as missing with nobody as its finder.
  - The holder's row then shows the result only, "Audited (recorded by the IT team)" or "Missing (recorded by the IT team)", with no buttons and no note field.
  - "Undo" puts the item back to not checked, and the holder is asked again.
- **What the technician sees** on the audit's page:
  - A card "Answers from the people who hold the assets" with the switch and a line of counts (`holderCounts`): how many items stand as reported missing by their holder, how many as confirmed by their holder, and, while the audit asks, how many held assets nobody has checked yet. The first two are links to the Missing and Found lists narrowed to holders' answers (`?show=MISSING&by=holder`, `?show=FOUND&by=holder`), so what holders reported missing is one click away.
  - On each item whose status is a holder's answer: "Marked Missing by the holder: name · date and time" (or "Marked Audited"), and their note as "Holder's note:".
  - A holder's answers count in the audit's Found, Missing and Progress figures like any other mark.
- **Closing** is as before: whatever nobody checked, holder or technician, is recorded as missing, and the answers given stay. A closed audit leaves the requester's Assets tab.
- **Asset history:** a holder's answer writes the same "Physical audit" entry (`asset.audited`) a technician's mark writes, with the requester as the one who did it and wording that says so: `Confirmed by the holder in audit "name"` or `Reported missing by the holder in audit "name"`, with the note under it. Each change of answer writes its own entry.
- **Telling the holders:** when an audit starts asking, each person who holds an asset the audit has not checked yet gets one in-app notice, "Asset audit: please confirm the assets you hold", naming the audit and linking to `/portal/assets`. One per person however many of the audit's assets they hold, and only the first time the audit starts asking: turning the switch off and on again tells nobody twice, also after they deleted the notice (the audit's log keeps that it asked, `audit.holders_asked`). People who are inactive or on "do not disturb" get none, as with every notice; they are still asked on the Assets tab. No e-mail.
- **Portal home:** the "My assets" widget gets one line while something waits, "1 asset is waiting for your answer in an asset audit.", linking to the Assets tab. Nothing else on the home page changes.
- **Why two columns on the item:** an item already has who found it and when, but a holder's "Missing" has nobody as its finder, so a yes/no flag alone could not say who reported it or when. `holderId` and `holderAnsweredAt` are set together by a holder's answer and cleared together by a technician's mark; empty means a technician's mark or no answer. The index on `assetId` is for the Assets tab, which looks a person's audit items up by their assets on every visit.
- **Assumptions** (the reference's behaviour is read from its published help):
  - The words are the help's: "Audited" and "Missing". The console keeps its own "Found" for the same status.
  - The help reads as a choice made for an audit, not for the whole organisation, so the switch is per audit and off by default.
  - Only the person an asset is assigned to answers for it. The help speaks of users auditing the assets assigned to them, and says nothing of a head or a manager answering for others.
  - The help does not say what happens when a technician and a holder both record the same item. Ours: the technician's mark wins and the holder can no longer change it, because the technician is the one who answers for the audit.
  - A holder may change their answer while the audit is open (an asset found again the next day), and each change is in the asset's history.
  - The note is optional for both answers.
- **Not built:**
  - E-mail to the holders, a reminder for those who have not answered, and a notice to someone who receives an asset after the audit started asking (they are asked on the Assets tab all the same).
  - A head or a manager answering for their people, and audit status in the department and team views.
  - A page of audits, past answers or closed audits for the requester.
  - A default for the switch in Setup.
  - Anything that follows from a holder's "Missing" by itself: no request is raised and the asset's state does not change, as with a technician's "Missing".
  - A notice to the holder when a technician replaces their answer.
- **Tests:**
  - **Integration tests** (`src/lib/phase363.int.test.ts`, 17):
    - The words are Audited and Missing; a question waits, is answered or is recorded, and an earlier holder's answer leaves the new holder waiting; each waiting asset is counted once.
    - With the switch off nothing is offered, nobody is told and the answer is refused; an audit switched off again stops asking and keeps the answers given; only someone who may run audits turns the switch, and only while the audit is open.
    - With the switch on the holder is asked about their own assets only, confirms one (found by them, at that moment, note kept, history entry by them), reports one missing, and changes the answer back and forth with a history entry each time.
    - An answer that is not one of the two, none, two at once or a file is refused; a note one character over the limit or a file as a note is refused; a note exactly at the limit is kept whole.
    - Another requester, the head of the holder's department and the holder's manager (who both see the asset in the portal) are refused and asked nothing; nobody signed in is sent to sign in; an asset nobody holds and an item that does not exist give the same refusal.
    - After the asset moves to someone else the former holder is refused and no longer asked; the new holder is asked without the former holder's answer or note, and their answer replaces it; a handed-in or deleted asset is nobody's.
    - A closed audit refuses every answer and asks nothing.
    - A technician's scan replaces a holder's "Missing" and a holder's "Audited" (not "already found"), a technician's "Missing" replaces a holder's "Audited" and leaves nobody as finder; the holder then sees the result and is refused; "Undo" asks the holder again.
    - The counts of the audit and of the holders' answers are right at each step; closing turns what nobody checked into missing and keeps the answers; an audit nobody answered closes as before.
    - Each holder gets one notice when an audit starts with the switch on, also when they hold two of its assets; off and on again tells nobody twice, also after the notice was deleted; turned on later, it tells only people with something left to answer who are active and not on do-not-disturb.
    - Removing the "assigned to the signed-in person" condition from the answer fails 2 of them, the "open and asking" condition 3, the "not recorded by a technician" condition 1; so do removing the note limit (1), the once-per-audit check of the notices (1), the clearing of the holder's answer by a technician's "Missing" or "Undo" (2), the replacing of a holder's "Audited" by a scan (1), the "open and asking" condition from what the Assets tab asks (3), and the hiding of a former holder's note (1).
  - **Browser test** (`e2e/phase363.spec.ts`, 1; the site, assets and audit are named per run):
    - An administrator starts an audit of the run's site with the switch ticked (it is unticked at first); the audit's page shows the switch on and two held assets not answered yet.
    - The requester has the notice in their notifications and the line on the home page's "My assets" widget, which leads to the Assets tab; there the notice says 1 asset waits, and their laptop's row names the audit and has the two buttons named with the asset.
    - "Audited" is pressed from the keyboard (focus, Enter): the row shows their answer and the notice is gone. They fill in a note and press "Missing": the row shows Missing and the note.
    - The administrator follows "1 reported missing by their holder" to the narrowed list and sees who answered, when, and the note; scanning the tag records the asset as found, and the item is no longer a holder's answer and has no note.
    - The requester's row then reads "Audited (recorded by the IT team)" with no buttons, no note field and no note; the audit's console page is not theirs to open.
    - The other requester's dock, in the same audit, is on none of the requester's pages at any step.
    - After the audit is closed the requester's Assets tab has the laptop and no audit column.
  - **Older tests run with this phase:** the integration tests of Phases 15, 74, 341, 342, 352 and 353 with this one (7 files, 50). Browser tests of the audits, the assets and the portal with this one (8 files, 22): 18 passed in the first run; three of `e2e/assets.spec.ts` were slow on a first load there and passed in a second run; one of `e2e/phase37.spec.ts` (the Solutions tab in the portal's module row) fails in this database, where that tab is switched off in the stored settings, which this phase does not touch.

## Phase 364 — Raising changes in the portal

From a comparison of the two self-service portals on 2026-12-09 (gap 12, first half). On the reference a requester who holds a change role can raise a change from the self-service portal and follow the changes they raised. This is known from its published help only; it was not seen live. Ours let a requester meet changes only as an approver (My approvals, `/approvals`): raising and reading changes was the console's alone. This phase gives a requester the right through a role, a short form in the portal, a list of the changes they raised and a read-only page for each. No migration: the schema is unchanged. What is new is a system role, "Change requester", a value `changes` in the existing setting `portal.navTabs` (no new setting), and three routes: `/portal/changes`, `/portal/changes/new` and `/portal/changes/[number]`. Projects in the portal are the second half of the gap (Phase 365) and are not part of this phase.

- **Who may raise a change:** a person whose roles grant the permission `changes.create` (`mayRaiseChanges`, `src/lib/portal-changes.ts`). A technician who visits the portal follows the same rule.
- **How a requester gets the right:** a box on their own form in Setup > Users, "May raise changes in the portal", with the other boxes at the foot of the form.
  - Before this phase an administrator could give a requester no role at all: every save of a requester's form put their roles back to "Requester" alone, and the roles list on the form is the technicians'.
  - Ticked, the save gives the person the system role "Change requester" beside "Requester" (a `UserRole` row, as every role is held); unticked, it takes the role away. A requester never holds any other role: role ids a requester's form carries are not read.
  - The role grants one permission, `changes.create` (scope: own), and nothing else. It is defined with the other system roles (`SYSTEM_ROLES`, `src/lib/permissions.ts`), so the seed creates it on a new desk. A desk that was already running gets it the first time an administrator ticks the box (`changeRequesterRoleId`): production runs migrations and not the seed, and this way no migration has to carry rows.
  - Setup > Roles lists it as a system role, which cannot be changed or deleted. It is not offered among a technician's roles.
  - A requester made a technician gets the roles picked on the technician's form; a technician changed to a requester is left with "Requester" alone, so the box is ticked again if they should raise changes. The user import leaves an existing requester's roles as they are.
- **The console stays closed to them.** Three things keep it so:
  - The console's layout sends everyone who is not a technician to the portal, whatever their roles grant (unchanged, `src/app/(console)/layout.tsx`). That covers every console page: the change list, the calendar, a change's page and its edit page, the new-change form.
  - The console's server actions check permissions and not the kind of user. Until now no requester held a change permission, so that was enough. With `changes.create` in a requester's hands, the console's own create action (`saveChange`) would have taken the full form from them, with an owner, a template, a workflow and roles. It now refuses anyone who is not a technician, and the new-change page (`/changes/new`) checks the same for itself.
  - Everything else in the console asks for `view`, `edit`, `delete`, `assign`, `close` or `approve` on the change, none of which the role grants: the list, the calendar and the change's page read nothing for them, and editing, copying, moving, cancelling and deleting refuse as before. No other module reads `changes.create`, and the role grants nothing in any other module.
  - Unchanged: a requester named in a change role or sitting on a CAB still signs off and votes from My approvals, as before this phase.
- **The form** (`/portal/changes/new`, "Raise a change"): Title, Description, Change type (the active types), Reason for change (the active reasons), Planned start and Planned end. Only the title is required, as on the console's form. The two dates are the change's scheduled start and end, read in the person's own time zone.
  - The action (`raisePortalChange`, `src/app/portal/changes/actions.ts`) reads these six fields and nothing else that is posted, and creates the change through the same function the console uses (`createChange`), so the number, the history entry, the notifications and the rules are those of any change.
  - The person is recorded as the change's requester, in the field the console uses (`requesterId`), and as the one who created it.
  - Everything else is what a technician's new change of that type starts with: the type's default workflow (the general one without a type), its first stage and that stage's default status. No owner, group, template, priority, risk, approver, CAB or role is set.
  - The checks are the console's (a title, at most 250 characters; the end after the start; whatever else `createChange` refuses comes back with its message), plus two of the portal's own: a type or a reason that is not among the choices offered is refused, and so is a date that cannot be read. Each error shows beside its field and what was typed stays.
  - Without the right the page sends the person to "You don't have access to this page", also by its address, and the action answers "You cannot raise changes.".
- **The list** (`/portal/changes`, "My changes"): the changes the signed-in person is the requester of, newest first, 25 to a page: reference, title (the link to its page), type, status, stage and the day it was raised. Someone who may raise changes has a "Raise a change" button there.
- **The page** (`/portal/changes/[number]`): the reference, title, status, stage and the day it was raised, then the description, the change type, the reason, and the planned start and end. It is to read: there is nothing to press or fill in. None of the desk's own work shows: no notes, work log, tasks, roles, CAB votes, linked records, attachments or history.
- **Read on the server by "requested by me"** (`myChangesWhere`): the list and the page both ask for changes whose requester is the signed-in person and that are not in the trash. Another person's change, opened by a guessed address, is "not found", exactly as a number that does not exist.
- **Reading follows authorship, raising follows the right.** Someone whose right was taken away still has the changes they raised in their list and can open each; the button is gone and the form refuses them. A change a technician logged in the console with the person as its requester is in the person's list too, since it is the same field.
- **The tab:** "Changes" is a new value of `portal.navTabs`, a box in Setup > Portal settings under "Portal navigation", as Dashboard was in Phase 358. It is not among the defaults, and a stored list from before has no such key, so the tab is off on every desk until an administrator ticks it. Ticked, it shows only to people who may raise changes or are the requester of at least one change (`showsChangesTab`); to everyone else the tab row is as before. It sits after Catalog. As with the other tabs, the box hides only the tab: the list answers by its address (it is the person's own), and the form still needs the right.
- **Assumptions** (the reference's behaviour is read from its published help; it was not seen live):
  - "A change role" is read as our permission `changes.create`, held through a role. The help does not say which of its roles is meant.
  - The fields of the form are our reading of what a requester can say about a change: what, why and when. The help does not list them.
  - The change type is optional, as on the console's form, and every active type is offered, the emergency ones too: the type picks the workflow exactly as it does for a technician, and nobody in the portal can pick a workflow.
  - Reading follows authorship and not the right, so losing the right hides nothing a person raised.
  - Form rules and additional fields set up for changes are not applied to the portal's form: they speak of fields the short form does not have. A mandatory additional field is therefore not asked for in the portal.
  - Mail about a change to its requester is what it was: a requester's copy carries no link, because the console's page is not theirs to open.
- **Not built:**
  - Editing, cancelling or commenting on a change from the portal, and attaching files to one.
  - The change's notes, tasks, approvals, linked records and history on the portal's page.
  - Search, filters and sorting on the list; changes in the portal's search; a widget on the portal's home page.
  - Giving the right to many requesters at once: a column in the user import, a rule by department or site, or the directory sync. It is ticked per person.
  - A link to the portal's page in the mail a requester gets about their change.
  - Change templates, form rules and additional fields on the portal's form.
  - Projects in the portal (Phase 365).
- **Tests:**
  - **Integration tests** (`src/lib/phase364.int.test.ts`, 14; the actions and pages run with a real session):
    - The role is defined as granting `changes.create` and nothing else, and the Requester role grants nothing on changes.
    - A requester without the right is refused by the action and by the form's page, creates nothing and has no tab.
    - An administrator's save of the requester's form with the box ticked gives them "Change requester" beside "Requester"; the role is a system role with the one permission, and a second save leaves one role, held once.
    - Their permissions are the Requester's plus `changes.create`: for every module and action in the catalogue, nothing else appears.
    - Role ids posted with a requester's form give them no role.
    - With the right the change is created with them as requester and creator, with the type, reason and dates from the form, and with the workflow, stage and status a technician's new change of that type gets; an owner, another requester, a priority, a workflow and a template posted with the form are not read; the history holds one "created" entry by them.
    - Errors come back per field and nothing is created: an empty title, a type that does not exist, a reason that is switched off, two unreadable dates, the end before the start, a title that is too long. A title alone is enough.
    - Each person lists and opens only their own changes; another requester and one with neither right nor change get nothing, and the page answers "not found" for someone else's number and for a number that is not one.
    - A change a technician logged in the person's name is in their list and gives them the tab; in the trash it leaves both.
    - A signed-out caller is sent to sign in by the action and both pages.
    - A requester who holds the right: the console's layout sends them to the portal; nothing is readable for them under any change permission; the new-change page refuses; the console's create, edit, copy, advance, cancel and delete actions refuse, and nothing changes. A technician passes the same layout and creates through the same action.
    - After the box is unticked the person raises nothing more, still lists and opens what they raised, and keeps the tab while it is ticked in Setup.
    - The tab's value is accepted by the setting and is not among its defaults.
    - Removing the technician-only check from the console's create action fails 2 of them, and from its new-change page 1. Removing the right from the portal's raise fails 3, from its form's page 2. Removing "requested by me" from what the list and page read fails 3, the trash condition 1. Ignoring the box when the requester's form is saved fails 8. Removing the check of the reason against the choices fails 1. Showing the tab without its key fails 2, without the right or a change 3. A second permission on the role fails 1.
  - **Browser test** (`e2e/phase364.spec.ts`, 1; two requesters and the change are named per run):
    - Before anything is ticked the requester has no Changes tab and the form's address says they have no access.
    - An administrator ticks "Changes" in Setup > Portal settings: still no tab. They tick "May raise changes in the portal" on the requester's form: the box stays ticked when the form is opened again, and a new technician's form offers neither the box nor the role.
    - The requester has the tab, an empty list and the button. The form has none of the console's fields; sent empty it asks for a title, and with the end before the start it says so and keeps what was typed.
    - Raised, the change opens on its own page with its reference, title, description, type, reason and stage, with no button and no field, and none of the desk's sections; it is in the list with its reference, type and stage, and the link opens the page again.
    - The change's console page, the change list, the new-change form and the change's edit page all send the requester to the portal.
    - A technician opens the change in the console and sees it was requested by the requester.
    - Another requester has no tab, gets "not found" (404) for the change's portal address, and has an empty list without the button.
    - The administrator unticks the box: the requester still has the tab, the change in their list and its page, no button, and no access to the form. On a phone the page is no wider than the screen.
    - The run's task (`p364` in `e2e/db-tasks.ts`) keeps the portal's tabs aside and puts them back, and removes the run's changes.
  - **Older tests run with this phase:** the integration tests of the change service and of Phases 8, 139, 274, 282, 301, 334, 349, 350, 357, 358 and 363 with this one (13 files, 140), and the unit tests of the permission catalogue (1 file, 4). Browser tests of the changes, the portal, Setup, the Requesters tab and Phases 37, 301, 339, 357, 358 and 363 with this one (11 files, 56): all passed in one run.

## Phase 365 — Projects in the portal for their members

From a comparison of the two self-service portals on 2026-12-09 (gap 12, second half; Phase 364 was the first). On the reference a requester who holds a role in a project can view that project from the self-service portal. This is known from its published help only; it was not seen live. Ours showed projects in the console alone: a requester added to a project as a member had nowhere to see it. This phase gives a requester who is an active member of a project a list of their projects in the portal and a read-only page for each, showing as much as their project role lets them view. No migration: the schema is unchanged. What is new is a value `projects` in the existing setting `portal.navTabs` (no new setting) and two routes: `/portal/projects` and `/portal/projects/[number]`.

- **Who sees a project:** a person of user type Requester who is an active member of it, while it is not in the trash (`myProjectsWhere`, `src/lib/portal-projects.ts`). A member on the bench (the Members tab's user status "Inactive", Phase 185) sees nothing of that project, and neither does someone taken off it.
  - It is membership only. The project manager is always an active member (Phase 185), so a manager who is a requester sees the project through that. The person who created a project sees it in the portal only while they are an active member of it; the console's rule that a creator has access without being a member is not carried over.
- **How much they see** is the console's own rule, asked as "a member who may change nothing". The rule of `projectAccess` was lifted out of its database reads into a pure function, `accessFrom` (`src/lib/projects/service.ts`); the console calls it through `projectAccess` exactly as before, and the portal calls it with the person's membership and no right to edit or delete (`MEMBER_VIEW_ONLY`). There is no second rule.
  - The project itself: always.
  - Its milestones: only when the person's project role has View on milestones. Its tasks: only when it has View on tasks. A role with neither still shows the project.
  - A role whose visibility is "Milestones they own" shows only the milestones the person owns, the tasks in those and the person's own tasks; "Tasks they own" shows only the person's own tasks. These are the console's `seesMilestone` and `seesTask`, unchanged.
  - A manager or creator who is an active member sees everything, unnarrowed, as in the console.
  - With the built-in roles as they are installed: Project manager, Team member and Stakeholder show the project, its milestones and its tasks; Team leader shows the milestones the person owns with their tasks, and the person's own tasks; Project admin shows everything. What a role shows follows its boxes in Setup > Project management > Project roles, so an administrator who changes them changes the portal's view with them.
  - A role for "all projects" (Project admin) counts in the portal as the role of that one membership: it opens no project the person is not a member of.
  - Nothing can be changed from the portal whatever the role grants: Add, Edit, Delete and Full control are not read there.
- **How a requester becomes a member:** as anyone does, and nothing had to change. The person picker of a project's Members tab searches every active user, requesters included, and the action behind it (`setMember`) asks only for an active person and an active role. The members of a project template are picked the same way and are added when a project is made from the template. The project import adds only the manager, who must be a technician. Stakeholder is the natural role for a requester, and any role can be given.
  - A technician changed to a requester is put on the bench of the projects they are a member of (as before this phase), so the manager makes them active again if they should follow the project in the portal.
- **The console stays closed to them, and no action had to be closed.** Membership and a project role were never enough there:
  - The console's layout sends everyone who is not a technician to the portal (unchanged, `src/app/(console)/layout.tsx`). That covers `/projects`, a project's page and every tab and page under it.
  - Every console action on a project, its milestones, tasks, members, comments, notes, time and files starts from `projectAccess` (or `projectWhereFor`), which answers "nothing" for a person without the module permission `projects.view`. A requester holds only the Requester role (and "Change requester", Phase 364), neither of which grants anything on projects, so a project role alone opens nothing: not even the built-in Project admin role. The task pages refuse non-technicians besides.
- **The list** (`/portal/projects`, "My projects"): the person's projects, newest first, 25 to a page: reference, project code, title (the link to its page), status, project manager, planned start, planned end and progress. Progress is the figure of the console's list: the manager's own percentage when they set one, else the tasks' progress.
- **The page** (`/portal/projects/[number]`): the reference, title, status, project manager and the person's own project role; the description; code, status, manager, progress, planned start and end; then Milestones (title, status, planned start and end) and Tasks (title, status, owner's name, the milestone it belongs to, planned start and end). The person's own tasks carry a "Your task" mark. A section the role does not show says so in one line instead. A task names its milestone only when that milestone is among the ones the person sees.
  - It is to read: there is nothing to press or fill in.
  - Never shown, and not read for the page: comments and notes, costs and budget, hours and time sheets, attachments, the members (only the manager and the owners of the tasks shown are named), linked requests, changes and releases, history, the Gantt chart, the board and the resource views. The loader hands the page the fields listed above and nothing else: no cost, no hours, no ids of people.
  - Milestones in the trash, and the tasks that went with them, are not shown.
- **Read on the server by membership.** The list and the page both ask for projects that are not in the trash and that the signed-in requester is an active member of. A project the person is not an active member of, opened by a guessed address, is "not found" (404), exactly as a number that does not exist.
- **The tab:** "Projects" is a new value of `portal.navTabs`, a box in Setup > Portal settings under "Portal navigation", as Changes was in Phase 364. It is not among the defaults, and a stored list from before has no such key, so the tab is off on every desk until an administrator ticks it. Ticked, it shows only to requesters who are an active member of at least one project that is not in the trash (`showsProjectsTab`); to everyone else the tab row is as before. It sits after Changes. As with the other tabs, the box hides only the tab: the list answers by its address, since it holds only the person's own projects.
- **Technicians:** the portal's view is for requesters. A technician has no Projects tab in the portal, and both addresses send them to the console's project list, where their own permissions decide.
- **Assumptions** (the reference's behaviour is read from its published help; it was not seen live):
  - "Holding a role in a project" is read as active membership with a project role.
  - What each role shows follows that role's own View boxes as they are set in Setup. The help does not say what a requester sees of a project.
  - The portal reads the role's View boxes for milestones and tasks. The console's own project page narrows by the role's visibility but shows milestones and tasks to every member it lets in; that is left as it is.
  - The task owner's name is shown, as the task list of any project shows it; no other member is listed.
  - The project's progress is shown to every member, also to one whose role does not show tasks: it is one figure about the project.
- **Not built:**
  - Changing anything from the portal: a task's status or progress, comments, files.
  - Raising or proposing a project from the portal.
  - Notifications written for requester members. The mails every member already gets (added to a project, its status changed) still carry the console's link, which sends a requester to the portal's home page.
  - Technicians using the portal's view of projects.
  - Search, filters and sorting on the list; projects in the portal's search; a widget on the portal's home page.
  - A page per milestone or task, the Gantt chart, the board, and the description of a milestone or a task.
  - Adding requesters as members in bulk, or through the project import.
- **Tests:**
  - **Integration tests** (`src/lib/phase365.int.test.ts`, 19; the pages and actions run with a real session):
    - The tab's value is accepted by the setting and is not among its defaults.
    - An administrator adds a requester to a project through the Members tab's own action, with the Stakeholder role; the person stays a requester and can own a task.
    - A requester with no membership has no tab and an empty list. The page answers the same "not found" for a project that is not theirs, a number that does not exist, and a number that is not one; a member of one project gets it for another.
    - An active member with the Stakeholder role has the tab once its key is ticked (and not without the key), their project in the list with its reference, code, status, manager, dates and progress, and on the page the project, its two milestones and its three tasks with owner, milestone and status; their own task is marked. A milestone and a task in the trash are not there.
    - What the loaders return holds exactly the fields listed above. The project's estimated cost and hours, its comment, the id of the project, the names of the members who own none of the tasks shown and the id of every person are not in it.
    - Progress is the manager's figure when set, else the tasks' progress weighted by estimate; a role without tasks reads the same figure.
    - A role without View on tasks gets no tasks; without View on milestones no milestones, and its tasks then name no milestone; with neither, the project alone.
    - A role that sees its own tasks gets only the person's own task. A role that sees its own milestones gets that milestone, its task, and the person's own task in another milestone without that milestone's name.
    - The rule itself: a member who may change nothing gets View and nothing else, with the role's narrowing; no membership gives nothing; a manager gets everything unnarrowed; without the module's view permission the rule gives nothing.
    - A requester holding the "all projects" Project admin role on one project sees that one in full and is refused the other.
    - A requester member, with the Stakeholder role and with the Project admin role: the console's layout sends them to the portal; nothing is readable for them under view, edit or delete; they hold no permission on projects; and fourteen calls of the console's actions refuse (save and create a project, close, delete, add and remove a member, the members' bulk action, add a milestone, the milestones' bulk action, add and edit a task, delete a task, the tasks' bulk close and delete), after which the project, its members, milestones and tasks are as they were. The manager passes the same layout and adds a milestone through the same action.
    - A member on the bench has no tab, an empty list and "not found", and all of it back when active again; taken off the project, the same as never a member.
    - A technician member has no tab and an empty list, and both addresses send them to the console.
    - A signed-out caller is sent to sign in by both pages.
    - A project in the trash leaves the tab, the list and the page of every member; a member of another project keeps the tab and that project.
    - Removing the bench condition from what the list and page read fails 1 of them, the trash condition 1, and membership itself 12. Showing tasks without the role's View box fails 1, and milestones 1. Removing the narrowing to the person's own tasks fails 2, to their own milestones 1; naming a milestone the person does not see fails 2. Showing the tab without its key fails 1, without a membership 4. Serving technicians fails 1. Reading tasks in the trash fails 5, milestones in the trash 4. Removing the console layout's check fails 1; letting a project role stand in for the module permission in `projectAccess` fails 3.
  - **Browser test** (`e2e/phase365.spec.ts`, 1; two requesters and the project are named per run):
    - Before anything the requester has no Projects tab and the project's portal address is "not found" (404).
    - An administrator ticks "Projects" in Setup > Portal settings: still no tab and still 404. They then pick the requester in the project's Members tab, by name, with the Stakeholder role: the member's row shows the role and "Active".
    - The requester has the tab and the project in "My projects" with its reference, code, status, manager and progress; the link opens the page.
    - The page shows the reference, title, description, manager, the person's role, the milestone and both tasks; their own task carries "Your task", its owner, its milestone and its status, and the manager's task does not carry the mark. There is no button, field or tick box, and no comment, cost, or section for members, comments, notes, attachments, history or time. On a phone the page is no wider than the screen.
    - The project's console page, its Members tab, the project list and the new-project form all send the requester to the portal.
    - Another requester has no tab, gets 404 for the project's portal address, and has an empty list.
    - Once the run's task puts the member on the bench, the tab is gone, the page is 404 and the list is empty.
    - The run's task (`p365` in `e2e/db-tasks.ts`) makes the two requesters and a project with a milestone, two tasks, a comment and an estimated cost, keeps the portal's tabs aside and puts them back, and removes the run's project.
  - **Older tests run with this phase:** every integration test that reads the project service, project members or the portal's tabs, with this one (59 files, 383), and the unit tests of the permission catalogue and of the project, member, milestone and task lists (6 files, 39). Browser tests of the projects, project statuses and roles, the Members tab (Phases 38, 146, 185, 186 and 323), the portal and Phases 37, 339, 358 and 364 with this one (12 files, 42): all passed in one run.

## Phase 366 — Backups on a schedule set in Setup

Asked for on 2026-12-11: an administrator should set when the backups run, how long they are kept and where they go, in the tool and not in a hard-coded cron line on the server. Until now `scripts/backup.sh` ran only when the server's owner ran it or put it in cron. The live server had no backup timer: its backups came from manual runs only.

- **Setup > Backups** (`/admin/backups`, Data group, permission `admin.data` manage):
  - **Schedule:** "Back up on a schedule" (off by default); "Every day" or "On these days" with the weekdays; "At", a time in the desk's zone (`appTimeZone()`, named on the page); "Keep backups for (days)", 1 to 3650 (default 14); "Folder on the server", empty for the installation's own `backups` folder.
  - **Back up now:** asks for one backup at once, into the folder and for the days saved.
  - **The server's backup timer:** when it last checked in, and a warning when it never has or has stopped. The next scheduled backup, or that scheduled backups are off.
  - **Backups asked for:** the 20 newest, with when, by whom (or "Schedule"), the folder, the status (Waiting for the server, Running, Done, Failed, Not picked up), when it finished, and the backup's name or the reason it failed.
- **The app plans, the server makes.** The web and worker containers cannot reach the database dump or the attachments archive on the host, and should not, so the app never makes a backup itself.
  - The worker's new job `backups.queue` runs every five minutes. When a scheduled time has passed, it queues a backup for it, once (`BackupJob.slotAt` is unique; a second worker's attempt is ignored). Only the newest passed time counts: a timer that was down for days makes one backup, not one per missed day.
  - A schedule switched on or changed counts from that moment (`since` in the setting): a time already passed today waits for its next turn. Changing only the days kept or the folder keeps the schedule's start.
  - The same job closes what the timer left: a backup still waiting after a day becomes "Not picked up" (the timer is not installed or not running), and one still running after 12 hours becomes "Failed".
  - "Back up now" is refused while a backup waits or runs, so two never pile up.
  - The server's backup timer is `scripts/backup.sh --queue`, from the host's cron every five minutes (docs/DEPLOYMENT.md, section 5). Each run checks in (the setting `backupTimer`), takes the oldest waiting backup (`FOR UPDATE SKIP LOCKED`), makes it with the folder and days kept that were saved when it was asked for, and marks it Done with the backup's name, or Failed with the last lines of the error. The values it writes go through psql variables, never into the SQL text.
  - `scripts/backup.sh` without `--queue` behaves as before, for servers that keep their own cron line.
- **Folders:**
  - The server's owner lists the folders that may hold backups in `BACKUP_FOLDERS` in `.env.deploy`, separated by ":". An administrator may choose any folder inside one of them; without the setting, only the installation's own `backups` folder.
  - A folder must be a full path of letters, digits, dots, dashes, underscores and "/", with no "." or ".." parts, at most 200 characters. Temporary and system folders (`/tmp`, `/var/tmp`, `/dev`, `/proc`, `/sys`, `/run`, `/etc`, `/boot`, `/bin`, `/sbin`, `/usr`, `/lib`) are refused whatever `BACKUP_FOLDERS` says.
  - The timer checks the folder again where it is used: the same rules, inside `BACKUP_FOLDERS` as the host's `.env.deploy` has it, and, once created, its real path (links resolved) still inside that folder. A folder that fails is not written to, and the backup is marked Failed with the reason.
  - Backups are written with `umask 077`: readable by the server account only.
- **Keeping:** after each backup, files older than the days kept are deleted from that folder, but only the script's own files (`db-*.dump`, `storage-*.tar.gz`) and never the two newest of each kind. Before this phase every old backup could be deleted when backups stopped for longer than the days kept.
- **Each backup records its folder** (`BackupRun.folder`, the full path with links resolved; empty for backups from before). `scripts/restore-drill.sh` and `scripts/backup-offsite.sh`, run without `BACKUP_DIR`, use the folder of the newest backup, so a drill after a change of folder proves the newest backup and not an old one left in `./backups`. A database without the column (a backup taken just before the upgrade) is recorded without it. After the folder is changed, the backups left in the old one are not deleted any more: the server's owner removes them.- **System status** follows the schedule. With backups on a schedule, the newest backup may be as old as the longest stretch between two scheduled times plus a day (2 days for every day, 8 for once a week), instead of 2 days. In production a schedule whose timer has never checked in, or last did more than 15 minutes ago, is a problem, announced like the others.
- **Recorded:** saving the settings writes an audit entry (`Setting.backups`, without the internal `since`); "Back up now" writes `backup.requested` on the backup asked for.
- **Not built** (planned next, in this order): the fixed retention periods (trash, notifications, system log) as settings; incremental and off-site copies made by the app (the Azure upload script remains); a load test with ten years of data; deleting old requests or mail, if ever.
  - Restoring from Setup. Restores stay a command on the server (`scripts/restore.sh`), as they replace the live data.
  - Choosing a folder by browsing the server's disk.
  - Notifying anyone of a failed backup other than through System status.
  - Running the off-site copy as part of the schedule: it stays its own cron line at a fixed time, which does not move when an administrator changes the schedule (docs/SERVER-SETUP-AZURE.md, step 8). Scheduled jobs list the new job as "Scheduled backups queued for the server".
- **Tests:**
  - **Unit tests** (`src/lib/backups/schedule.test.ts`, 15; `src/lib/monitoring/checks.test.ts`, 1 more):
    - The latest scheduled time: today's once passed, yesterday's before, the exact minute counted; the chosen weekdays; a single weekday a week back; nothing while off, without a day or with an unreadable time; nothing before the schedule was saved.
    - The desk's zone across a clock change (London, back in October), and a day when the clock skips the chosen time (still that day).
    - The next scheduled time; the longest gap between times (1 every day, 7 once a week, 4 for Monday and Friday, 3 for Monday, Wednesday and Friday).
    - The allowed folders read from `BACKUP_FOLDERS`, unusable entries left out; the installation's own folder always allowed; a folder inside an allowed one allowed and normalised; a neighbour with the same prefix, a folder outside, "..", a relative path, spaces, shell characters, temporary and system folders refused, and every folder when none is allowed.
    - System status: the schedule's gap plus a day; in production a timer that never checked in, or last did an hour ago, is a problem; outside production the timer is not asked for.
  - **Integration tests** (`src/lib/phase366.int.test.ts`, 9):
    - A folder outside the allowed ones, a system folder, a week without a day, an unreadable time and a count of 0 are refused and nothing is saved; with no allowed folder only the installation's own is accepted.
    - Saving stores the days sorted and once, the folder normalised and the start of the schedule, and writes the audit entry; changing only the days kept keeps the start, a new time moves it; daily keeps the chosen days.
    - "Back up now" queues one backup with the saved folder and days kept and an audit entry, is refused while it waits and while it runs, and is accepted again once it is done.
    - The worker's turn queues the scheduled time once (again and once done: still one), nothing while off or before the first time after saving, closes a backup waiting more than a day and one running more than 12 hours, and leaves a newer one waiting.
    - The timer's check-in is read and called late after 15 minutes; in production a schedule without a check-in, or with one an hour old, makes the Backups check a problem, and a fresh check-in clears it.
    - Removing the folder check fails 2 of them; letting "Back up now" through while one waits 1; counting times before the schedule was saved 1 (and 1 unit test); not closing backups left waiting 1; not asking for the timer in production 1 (and 1 unit test).
  - **Browser test** (`e2e/phase366.spec.ts`, 1): on Setup > Backups, the timer has never checked in and backups are off; a folder the server does not allow and a week without a day are refused; every day six hours from now, kept 30 days, is saved and shown again after a reload with its next time; "Back up now" waits for the server and a second is refused; once the run's task plays the timer, the page shows its check-in and the backup Done with its name; the next one Failed with its reason; switched off again, no next time. The run's task (`p366` in `e2e/db-tasks.ts`) keeps the settings aside and puts them back, and removes the backups the run asked for. Setup > Backups was added to the list of admin pages that must open (`e2e/requests.spec.ts`).
  - **Older tests run with this phase:** the System status tests (`src/lib/phase166.int.test.ts`, `e2e/phase166.spec.ts`), every admin page of `e2e/requests.spec.ts` (93 with Phase 366's), all unit tests (172 files, 1038) and the full integration suite (341 files, 1698).
  - **Scripts:** `bash -n` on `backup.sh`, `restore-drill.sh` and `backup-offsite.sh`. The timer (`backup.sh --queue`) was run against the development database through a stand-in for `docker compose`: with nothing waiting it only checks in; a backup asked for into an allowed folder was made, marked Done with its name and recorded with its folder; a folder outside `BACKUP_FOLDERS` and `/etc/...` were marked Failed with the reason and nothing was written. On the live server it is tried when the cron line is installed.

## Phase 372 — Fixes found while writing the user guides

Asked for on 2026-12-11, after the admin guide, operations guide and user SOPs (docs/guides) were written against the desk: "Yes, fix them", for the problems the writers met.

- **Requests no one has routed yet reach the desk.** A portal request with no template, category or rule group had no group and no technician, so a technician whose role sees requests "in their group" (the Technician role's default) never saw it; only administrators did. The GROUP scope of `requestWhereFor` (src/lib/requests/scope.ts) now also covers requests with no group and no technician (`UNROUTED`), for every action but delete. Asked of the user, who chose this over a "group for new requests" setting. Requests in another group, or given to a technician without a group, stay out of reach.
- **Approvers are found by name.** A request's Approvals tab offered every active person in three long multi-selects, cut at the first 500 names. Each stage now has a searchable people picker (`MultiUserPicker`, src/components/multi-user-picker.tsx): type two letters, pick from the matches (`/api/users/search`), remove with ×; each person chosen posts the same field (`stage1`..`stage3`) as before.
- **Setup search finds pages by their initials and word starts.** "sla" found Survey trans·la·tions and not Service level agreements. A page now matches when every word typed starts a word of its name ("serv lev") or the search starts its initials ("sla", "cmdb"); only when nothing matches that way do matches inside a word count (`searchSetup`, admin/nav.ts).
- **The Setup gear shows.** Its white base background beat the tint meant for Setup, so the icon was white on white; the button's colours are now set once for each state.
- **Inline fields show their whole value.** The request's Properties panel sized its inline selects before the desk's font loaded, so "Service Desk" read "Service Desl". An invisible copy of the options, laid out in the real font, now sets each one's width.
- **Names agree.** The Setup tree's "Notification templates" is "Notification rules", as on the page and everywhere else. The resolution's status hint no longer says Closed cannot be reopened: which completed statuses a requester's reply reopens is set in Request settings.
- **Docs.** docs/DEPLOYMENT.md and docs/SERVER-SETUP-AZURE.md agree on the off-site copy's cron line (an hour after the scheduled backups), give the backup age rule with a schedule, and name Setup > Helpdesk > Request settings and My account.
- **Tests:** scope.test.ts (unrouted requests in the GROUP scope, never for delete), nav-search.test.ts (initials, word starts, the inside-a-word fallback); phase99.int.test.ts reports on its own group only; e2e phase60 and phase261 pick approvers with the new picker (`pickPerson` in e2e/helpers.ts).
## Go-live (built; see docs/DEPLOYMENT.md)
- Packaging: one Docker image (web, worker, migrations, non-root) and a production compose
  stack with PostgreSQL (no published port), a migrate step the app waits for, volumes for
  the database and attachments, health checks, and Caddy for automatic TLS. Tried end to
  end on a local stack, including a form submitted through the proxy.
- Configuration: the web server and worker check their settings at start (database, app
  URL, time zones, proxy count, mail) and refuse to start on errors. One time zone setting
  (`APP_TIME_ZONE`, else `TZ`) replaces the scattered defaults. The unused `SESSION_SECRET`
  was removed from the examples.
- Security: same-site-only sign-in redirects (the old prefix check let `/\host` through);
  per-address throttling of failed sign-ins and reset emails, using the client address the
  trusted proxy saw; nonce-based Content Security Policy on every page, HSTS over https;
  a sweep of every server action and route handler for authentication and record scope
  (all authenticate except sign-in, sign-out, password reset, survey and health, which are
  public by design); `npm audit` of production dependencies (no findings, 2026-10-18).
- Operations: backup and restore scripts (database dump plus attachments, verified,
  retention; restore into a fresh database then swap, keeping the previous one; tried on
  the local stack, including a table created after the backup), `npm run mail:check`.
- Not done: off-site copy of backups (site-specific), monitoring beyond the health endpoint,
  a smaller image (the image carries full runtime dependencies so one image fits all three
  roles).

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
