# Side by side: ManageEngine ServiceDesk Plus Cloud vs. this application (2026-10-18)

Updated 2026-10-19 after Phase 33: the rows marked "Phase 33" below moved from ❌ to ✅ or 🟡
(request views and layouts, quick actions, announcement from a request, release and contract
associations, portal navigation and footer, downtime types, manufacturers and software
categories, additional fields on tasks and licences, notification rules for projects,
solutions, CMDB and tasks); the scoreboard counts them. The 🔧 rows (record fields migrated in
Phase 31) were built in Phase 32 and now count as ✅. docs/audit/20-deep-review.md has the
deeper second reading of 2026-10-19.

Every module, screen, action and Setup option seen in the reference (audits 00–18, the admin
search index read on 2026-10-18, and the forms opened with write access) against what this
application has (its routes, Setup navigation and docs/SPEC.md). Left column: the reference.
Middle: ours. Right: status.

- ✅ matched — the function and its options exist here
- 🟡 partial — exists with fewer options (the note says which)
- 🔧 in progress — reviewed and scheduled (Phase 31 unless noted)
- ❌ missing — not built yet, nothing stops us
- ⛔ left out — needs a decision (scripting, AI, discovery, third-party services, ESM)

## Scoreboard
Rows of the tables below, recounted 2026-10-25 after Phase 102 (a row marked "🟡 / ⛔" counts
in both). Earlier versions counted the reviewed items behind the rows, so their totals were
higher.

| Area | ✅ | 🟡 | 🔧 | ❌ | ⛔ |
| --- | --- | --- | --- | --- | --- |
| Home and header | 15 | 0 | 0 | 1 | 2 |
| Requests | 47 | 1 | 0 | 0 | 4 |
| Self-service portal | 11 | 0 | 0 | 0 | 2 |
| Problems, changes, releases | 17 | 0 | 0 | 0 | 1 |
| Projects, maintenance, purchases, contracts | 23 | 0 | 0 | 0 | 0 |
| Solutions | 7 | 0 | 0 | 0 | 1 |
| Assets and CMDB | 11 | 1 | 0 | 0 | 4 |
| Reports | 6 | 0 | 0 | 0 | 2 |
| Setup (every node) | 72 | 4 | 0 | 0 | 17 |

---

## 1. Home and header
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Module rail: Home, Requests, Problems, Changes, Releases, Projects, Assets, CMDB, Solutions, Purchases, Contracts, Maintenance, Reports; "More"; per-person arrangement | Same modules (Operations groups purchases, contracts, projects, maintenance); arrangement per organisation and per person | ✅ |
| AI assistant (Ask Zia) | — | ⛔ |
| Home: My summary counters (requests overdue / due today / pending / awaiting update; problems; changes) | Dashboard counters (my open, overdue, due today, unassigned, on hold, approvals, awaiting update) | ✅ |
| Helpdesk dashboard filtered by site and group; customisable widget grid; add widgets | Dashboard with site/group filter; "Customise" (layout, widgets) | ✅ |
| Widgets: requests by technician, by mode, last week, SLA violations by technician, approaching SLA, violated, unassigned, by priority, received / completed last 20 days | Requests by technician, by mode, last week (this week, this month, last month), SLA violations by technician, approaching SLA (60/120/180 minutes), SLA violated, unassigned and open, by priority, received and completed in the last 20 days, in the reference's order (Phase 91); plus due soon, overdue, reminders, tasks, problems and changes, online technicians | ✅ |
| Scheduler (calendar) | /scheduler | ✅ |
| Technician availability chart | Tech Availability Chart: a month per technician with site, group and technician filters, weekends and holidays of each site, leave and non-leave bars, online state, open requests due per day; a day opens "Mark unavailability" and "View details" (Phase 79); the week view stays | ✅ |
| Activities: my pending, all mine, my group's pending, mine and group-unassigned; showing requests or tasks; created-time filter; list and board (group by status, priority, owner or module; sort; density) | Activities (Phase 151), with the requests and tasks of every module, each in its own scope; cards dragged or moved between columns through each record's own checks, a request's status dialog, each person's pinned, ordered and removed columns, and the list's column chooser (Phase 156) | ✅ tasks keep their own statuses (FCR and the Status Scheduler in the dialog came in Phase 157) |
| Reminders | /reminders | ✅ |
| Manage groups | Admin → Technician groups | ✅ |
| Global search | Header search, `/` shortcut, reference lookups (INC-42) | ✅ |
| "+ New" quick-create with shortcuts | Header "New" menu, `N` shortcut | ✅ |
| Recent items | Recent menu | ✅ |
| Notifications bell | Bell (console and portal) | ✅ |
| Account menu, theme (light/dark/system), colour theme, font, navigation style, organise tabs | Account menu; theme, accent, text size, navigation tabs | ✅ |
| Navigation style: top bar / sidebar / sidebar lite; charcoal / white | Sidebar, sidebar lite or top bar, on charcoal or white: the organisation's choice in Setup > Appearance, each technician's on My account (Phase 96) | ✅ |
| Live chat support widget, help panel, "what's new" | — | ❌ (vendor help) |
| ESM portal (several service desk instances), ESM directory | — | ⛔ |

## 2. Requests
### List
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Views: open, my open, unassigned, overdue, due today, on hold, pending approval, created today, awaiting update, following, shared with me, completed, all | Same views | ✅ |
| Views: approved by me, rejected by me | Yes (Phase 33) | ✅ |
| View: raised by my direct reportees | Yes (Phase 34) | ✅ |
| Views: from maintenance, updated by me, my pending requests or tasks | Yes (Phase 33) | ✅ |
| Type filter: incidents / service requests / both | Kind filter | ✅ |
| Trash and archive | Trash view; archived requests (archive after N days) | ✅ |
| Saved custom views ("New custom view") | Saved views with columns and filters | ✅ |
| Time-range filter (last 30 days …) | "Updated during" on the request list: today, yesterday, last 7 / 30 days, last month, this month, custom range (Phase 77); all time by default | ✅ |
| Advanced filter builder (AND/OR on any column) | Advanced filter on the request list: conditions on any request field and additional field, all or any (Phase 77), saved with "Save this view" | ✅ |
| Column chooser; search in columns | Column chooser; one search box; a search row under the column heads (ID, subject, requester, technician, group, status, priority, category, site), each "contains" (Phase 80) | ✅ |
| List / template / kanban views | List, Board (kanban), By template | ✅ |
| Split and card display modes | Card grid and split view with a preview pane (Phase 33) | ✅ |
| Pagination, page size, "show total count" | Pagination with 10, 25, 50, 75 or 100 rows and the total (Phase 77) | ✅ |
| Export | CSV export | ✅ |
| Toolbar: New, Edit, Pick up, Close, Merge, Link, Assign, Delete on selected | Bulk actions: set field, pick up, assign, change status, close, merge, link, trash | ✅ |
| Row quick actions (edit, reply, note, quick view) | Edit, reply, note and quick view on the row; reply and note open their composer (Phases 33, 78) | ✅ |
| Default columns: ID, subject, requester, technician, group, status, due by, created | Same | ✅ |

### Create and edit
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Template selector (incident templates, service catalog) | Template chips; catalog in the portal | ✅ |
| Request type, status, mode, level, impact, impact details, urgency, priority (matrix), requester with details card, site, group, technician (by group), category > sub category > item, subject, description, emails to notify, attachments, resolution | All present | ✅ |
| Assets (multi) on the form | Assets on the create and edit forms, and linked from the request page | ✅ |
| Rich-text description | Plain text | ⛔ (editor: separate decision) |
| Drag-and-drop attachments | "Drag and drop files here" box with the file picker inside, a list of chosen files that can take one out, on every attachment field (Phase 78) | ✅ |
| Template-driven layout: field order, mandatory, defaults, requester-visible | Template field config: hidden, required, defaults, portal visibility | ✅ |
| Form designer (drag fields into sections) | Field list with options; the template's Form layout places each field by section (up to six, titled), column and order number, for the technicians' new and edit forms (Phase 101); a Requester view picks the portal form's fields, places them the same way and can leave them read-only (Phase 102); it offers every field the reference's Requester View has, Status, Mode, Level, Group, Technician and the requester's own Assets included (Phase 113); each additional field can be placed on its own in both, the rest staying in the Additional fields block (Phase 114); Request for and the Editor field are placed like any other field, as the reference's Requester Details (Phase 116); a new additional field is made from the designer and listed to place (Phase 117); the request's date fields (Created, Due by, Response due, Responded, Completed) are placed on the technicians' form and set by hand on the edit form (Phase 120); the requester view offers them too, shown on the requester's own edit form (Phase 122) | 🟡 rows are dragged in a list (Phase 105), not on the reference's canvas; touch devices type order numbers; service questions move as a block |
| Additional (custom) fields on requests | Yes (text, number, date, select, user…) | ✅ |
| Form rules (show/hide/mandate/set on conditions) | Yes, browser and server | ✅ |

### Request page
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Header: ID, subject, type, priority, requester, created | Same | ✅ |
| Edit, Close, Cancel, Pick up, Assign, Print | Edit, status change (close/cancel), Pick up, Assign, Print | ✅ |
| Reply, Reply all, Forward | Reply (CC), Forward | ✅ |
| Add note (public/private), task, task from template, reminder, worklog, checklist | All | ✅ |
| Share, follow / followers, merge, duplicate, delete, convert incident ↔ service request | All; Create service request from an incident (Phase 129) | ✅ |
| Approve / submit for approval; multi-stage approvals, comments, delegation | Yes | ✅ |
| Notify: make announcement from request | More actions > Make announcement, prefilled (Phase 33) | ✅ |
| Notify: email technician | Yes | ✅ |
| Notify: SMS technician | — | ⛔ (SMS) |
| Custom menu items (admin-defined actions) | Yes (Phase 29) | ✅ |
| Conversations tab with type filter | Yes | ✅ |
| Details tab, "hide empty fields" | Details tab with a "Hide empty fields" switch, remembered between visits (Phase 78) | ✅ |
| Resolution with attachments, "add to knowledge base" | Resolution; create solution from resolution | ✅ |
| Approvals, Tasks (dependencies, progress, pick up, assign), History (old → new values) | Yes | ✅ |
| Worklogs / time spent, timer | Yes, with costs | ✅ |
| Checklists, time in status | Yes | ✅ |
| Side panel: status, life cycle, priority, technician, group and site, counters, due by with delay, timer | Properties panel, SLA panel, life-cycle transitions | ✅ (the panel's due by shows how long it is overdue) |
| Workflow (visual) on a request | Life cycles only | ⛔ (visual designer) |
| Associations: linked requests, problem, changes caused / initiating, project | Yes | ✅ |
| Associations: releases, invoked contracts | Associations card, by number, listed back on the release and contract (Phase 33) | ✅ |
| Requester panel: contact, assets owned, previous requests | Yes | ✅ |
| Remote connection | — | ⛔ |
| Survey after closure | Yes | ✅ |
| Email in (new requests, replies threaded), email commands, mail filter | Yes | ✅ |
| Request metrics (reopen, on-hold, reassign counts, FCR) | Yes | ✅ |
| Status change dialog: First Call Resolution box, "Schedule status change" to another status at a set time | The Status Scheduler on the request's status change and the board's dialog, made by the worker as the person who set it, shown and cancelled on the request; FCR asked when closing, ticked at first from reopenings and reassignments (Phase 157) | ✅ |

## 3. Self-service portal
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Home with welcome text, search, catalog tiles, announcements, my requests | Yes; since Phase 37 on the console's frame (module rail with the portal tabs, white top bar with search, bell and account menu), with the hero, three tiles and the My summary, Announcements and My assets widgets | ✅ |
| Service catalog by category; templates with questions (resources), approvals, cost | Yes | ✅ |
| Raise incident; raise on behalf (department / site / all) | Yes | ✅ |
| My requests (open, closed, department's), reply, attachments, close resolved, cancel directly or ask | Yes | ✅ |
| Edit own open requests (off / incidents / service / both); reminders; add people to keep informed | Yes; the edit is the template's requester view, with the request's dates shown (Phase 122), the service's answers and new files (Phase 126) | ✅ |
| Approvals for requesters; costs to approvers | Yes | ✅ |
| Knowledge base search and articles; announcements; my assets with acknowledgement; surveys | Yes | ✅ |
| Portal search scope (announcements, solutions, templates, requests) | Yes | ✅ |
| Edit own profile (phone, mobile, job title) | Yes | ✅ |
| Hide default template; show only own assets; auto-attach assets to email requests | Hide default template; own assets only; Report an issue from My assets links the asset (Phase 37); requests raised by email include the requester's assets when switched on (Phase 89) | ✅ |
| Requester portal customisation (page builder) | — | ⛔ |
| AI assistant as landing page | — | ⛔ |
| Requester navigation and footer settings | Tabs, extra links, footer text and links (Phase 33) | ✅ |

## 4. Problems, changes and releases
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Problems: list, views, bulk pick up / assign / delete, templates | Yes | ✅ |
| Problem fields: reported by, impact, urgency, priority, site, group, technician, status, category tree, due by, closed date, services affected, title, description, attachments, known error | Yes | ✅ |
| Problem: assets involved | Yes (Phase 32) | ✅ |
| Problem: CIs involved | Yes | ✅ |
| Problem tabs: analysis, solution, incidents, changes, tasks, worklogs, notes, history, reminders, approvals | Analysis, solution, tasks, time, notes, history, reminders, approvals; an Associations tab with incidents, changes, the releases the problem started and the one release that caused it, each attached, detached or started from the problem (Phase 139) | ✅ |
| Problem life cycle / workflow | Problem life cycles with transition buttons; no visual workflow (Phase 34) | ✅ |
| Changes: list, views, stages with statuses, status comments, stage tasks and approvals, CAB voting | Yes; approval levels on each stage but CAB evaluation and Close (Phase 137) | ✅ |
| Change fields: requester, type, retrospective, impact, urgency, priority, risk, site, group, owner, manager, stage, status, category tree, scheduled start/end, services affected, reason, title, description, attachments, plans, downtime, closure code | Yes | ✅ |
| Change: assets involved; change approver role | Yes (Phase 32) | ✅ |
| Change roles: implementer, reviewer, line manager, UAT owner | Yes | ✅ |
| Change workflows (which stages apply; standard changes skip CAB) | Yes | ✅ |
| Visual workflow designer | Stage checklists; a read-only workflow execution view of each change and release, with the executed path (Phase 143); no designer | ⛔ |
| Freeze and maintenance windows with conflict detection; change calendar | Yes; the calendar is a month or week grid of changes or windows, with the release schedule on request and an Approved changes panel (Phase 142) | ✅ |
| Change associations: requests, problems, releases, projects, CIs | Yes; linked changes are a parent and its children, one level, with comments (Phase 140); projects caused by the change counted apart from the one that initiated it | ✅ |
| Change templates with plans, tasks, workflow; pre-approved templates | Yes | ✅ |
| Releases: stages, statuses, roles (engineer, manager, reviewer, UAT owner, dev head, QA manager), plans, closure codes, templates, linked changes | Yes; projects and milestones that started the release are linked too (Phase 127); the Planning stage's Downtime list (Phase 132), with services affected and associated changes (Phase 136); approval levels on each stage before Closure (Phase 134); requests are attached from the release as ones that started it or that it caused (Phase 128); a request raises a new release it starts (Phase 130); a release calendar by month or week, bars in the release type's colour, filtered by site and services affected (Phase 141) | ✅ |
| Release fields: type, impact, urgency, category tree, reason for change, assets, CIs | Yes (Phase 32) | ✅ |
| Problem / change / release form rules | Yes, per module and template (Phase 34) | ✅ |

## 5. Projects, maintenance, purchases, contracts
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Projects: milestones, tasks, members and roles, Gantt, timesheets, templates, ID prefix, resources | Yes; time sheets export as PDF (Phase 125) | ✅ |
| Project list: Gantt view of every project, milestone and task (scheduled, actual or both; day, week or month; tasks filter; holidays and weekends left out) | Yes (Phase 145); no hours or years zoom, settings kept in the address | ✅ |
| Project list: select and delete, Import Project(s), Project Feeds panel | Yes (Phase 146); the import takes CSV, adding or updating | ✅ |
| Project Settings tab: strict schedule, auto-schedule, aggregate effort; restrict completed, auto-close, prevent closure with open items, actual time and cost from the children, clear actual end on reopen | Yes (Phase 147) | ✅ |
| Project task Kanban: views, group by priority, status or owner, sort, move cards | Tasks tab, Board (Phase 149); cards move with "Move to", not by dragging | ✅ |
| Project Resource Management: members' tasks on a timeline (hours, days, weeks, months), load against working hours, free / over flags, bar colour by priority, status or task type, member filter, unassigned and unscheduled tasks, legend | Resources tab (Phase 150), working time from the site's calendar; no drag-and-drop rescheduling | ✅ |
| Project Summary tab: tasks and milestones by due date and status, completed on time (charts) | Yes (Phase 148), as split bars with counted legends rather than pies | ✅ |
| Project side panel: due date and days ahead or late, milestone and task counts, my tasks, association counts | Yes (Phase 148) | ✅ |
| Project fields: code, priority, requester, department, site, estimated hours/cost, actual start/end | Yes | ✅ |
| Project fields: % completed, projected end, actual hours and cost | Yes (Phase 32) | ✅ |
| Project types; project statuses; project roles (admin lists) | All three editable; roles with the reference's access grid and visibility (Phase 38) | ✅ |
| Maintenance: scheduled requests and changes (daily / weekly / monthly / once), calendar, "generate now" | Yes | ✅ |
| Maintenance for tasks | Scheduled standalone tasks (built before Phase 34, found in the deep review) | ✅ |
| Maintenance list: Requests / Changes / Tasks, IDs (RQM-, CHM-, TKM-), states (active, suspended, completed, failed), site and request type filters, each module's columns, row Edit / Delete / Suspend and Generate Now, bulk delete | Yes (Phase 152); column chooser per module, kept per person (Phase 155), in the person's order (Phase 156); Template View and each person's row colours by the schedule's status, priority, category, level or change type (Phase 158) | ✅ |
| Maintenance record: Details, Generated Requests (changes, tasks) with a period filter, History, month calendar of generated and scheduled runs, schedule details, Generate Now / Suspend / Delete | Yes (Phase 152), every run logged; Yearly frequency, a Tasks tab for request maintenance (tasks added to each request raised, in order, also from task templates) and a custom period on the Generated tab (Phase 154) | ✅ |
| Purchase orders: vendors, lines, cost centres, GL codes, approval levels, receiving into assets, invoices, payments, totals with tax and shipping | Yes | ✅ |
| PO fields: owner, currency per order, cost centre and GL code per line | Yes (Phase 32) | ✅ |
| PO closure rules | Closed status with required fields (Phase 34) | ✅ |
| Contracts: types, vendor, owner, term (definite / indefinite), parent, sites, support details, assets, renewal with history, expiry reminders to users | Yes | ✅ |
| Contract: emails to notify, create request before expiry, auto-renewal, licences | Yes (Phase 32) | ✅ |
| Contract list: the reference's ten views (all, open, expired, including renewed, expired in 7 days, expiring in 7 or 30 days, yet to be active, draft, canceled), its columns, select and delete, Trashed Contracts with Restore and Delete (30 days); Save Draft and Mark as Active; column chooser | Yes (Phase 153), the chooser kept per person (Phase 155), columns in the person's order (Phase 156) | ✅ |
| Contract, purchase order, project templates | Yes | ✅ |
| Currency and exchange rates | Base currency plus listed currencies with exchange rates; purchase orders pick one, show the base total, and approval limits convert (Phase 82) | ✅ |

## 6. Solutions
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Topic tree, SOL-n, title, content, keywords, topic, review and expiry dates, trash | Yes | ✅ |
| Approval flow (unapproved → pending → approved / rejected); revisions of published articles | Yes | ✅ |
| Views: all, approved, pending, unapproved, due for review, expiring, rejected, expired, trashed | Yes | ✅ |
| Share with technician groups; publish to portal | Yes; the list shares, approves or rejects, moves and deletes the selected solutions, and shows who each is shared with (Phase 144) | ✅ |
| Restrict to requester user groups; internal comments | Yes (Phase 32) | ✅ |
| Helpful votes, view counts, create from a request's resolution, portal search, feedback | Yes | ✅ |
| Solution templates | Yes | ✅ |
| Rich-text content | Plain text | ⛔ (editor) |

## 7. Assets and CMDB
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Asset tree: IT, non-IT, components, consumables, software and licences | Product types (IT, non-IT, component), consumables, software, licences | ✅ |
| Asset list columns, states, tags, assignment to users / departments, loans, barcodes / QR labels | Yes | ✅ |
| Acknowledgements, audits, groups (static and dynamic), allocation view, replenishment, depreciation, expiry reminders | Yes | ✅ |
| CSV import | Yes | ✅ |
| Discovery, scanning, agents, SCCM | — | ⛔ |
| Asset "new" dialog by product type with type-specific fields | New asset asks for the product type first, offers its products and shows its own fields after those for every asset; fields belong to a product type, listed on its page (Phase 94) | ✅ (product types are not a tree, so no inherited parent fields) |
| Software: titles, installations, licences, allocations, compliance | Yes | ✅ |
| Licence keys (several per licence), licence types, software types and categories, manufacturers | The licence key plus a key per downgrade right; licence types, software types and categories, manufacturers (Phases 33, 83) | ✅ |
| Consumables: quantity, cost, vendor, site, movements, reorder level | Yes | ✅ |
| Consumables: batches, barcode, location | Yes (Phase 32) | ✅ |
| CMDB: CI types, relationship types, relationship map, impact analysis, CIs tied to assets, links from problems and changes | Yes; the Downtimes tab has the reference's period filter and Downtime Summary (Phase 123) | ✅ |
| CI states as a lookup; sync rules | CI states with Active / End of life (Phase 38); no sync | 🟡 / ⛔ sync rules |
| Asset auto-assign | — | ⛔ assigns users from the last login seen by consecutive discovery scans, which are left out |
| Services and service types (asset lookups) | Service types and services (Phase 35), with associated vendors' prices and service periods (Phase 92) | ✅ |
| Fine-grained access (asset, CMDB) | Roles and sites | ⛔ |

## 8. Reports
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Library by module (requests, problems, changes, releases, assets, contracts, purchases, projects, survey, solutions, archived) | About 110 reports in folders over the same datasets | ✅ |
| Custom reports: tabular, matrix, summary, charts | Tabular, matrix, summary, time series, charts | ✅ |
| Audit-history reports | History tab per record; Setup > Audit log filtered by operation, record or person, record type and time range (presets or custom), newest or oldest first, grouped by day, CSV export (Phase 86) | ✅ |
| Drill-down, scheduled emails, sharing, folders, CSV | Yes | ✅ |
| Query (SQL-like) reports | — | ⛔ |
| Dashboards from reports | Dashboard widgets | ✅ |
| Analytics Plus integration | — | ⛔ |
| Report settings (defaults) | Reports > Report settings: tabular column sizes, disable links, empty value text, matrix cell size, date and group date formats (Phase 93); font size, title on every page and one group per page for the Print preview, with lists grouped by a field (Phase 99) | ✅ |

## 9. Setup, node by node
### Instance configurations
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Instance settings (name, logo, time zone, date format, language) | Setup > Instance settings: name (top bar, sign-in, titles, mail footers), description, logo, start day of the week, time zone and currency shown (Phase 85); date and time format for the whole desk (Phase 98), and each person's own on My account (Phase 104), which the mails sent to that person alone follow too (Phase 118); each person's own time zone on My account, for what they see and the date-and-time fields they fill in (Phase 119); a mail to several people goes out once per format and zone among them, so everyone reads dates their own way (Phase 121) | 🟡 no language choice |
| Regions | Lookups → Regions | ✅ |
| Sites (with operational hours, holidays, time zone) | Sites | ✅ |
| Operational hours; special operational hours | Operational hours with special hours | ✅ |
| Holiday groups | Holiday groups | ✅ |
| Unavailability types | Unavailability types | ✅ |
| Departments (with head) | Departments | ✅ |
| Currency, exchange rates | Setup > Currencies: name, symbol, code, exchange rate, base currency starred (Phase 82) | ✅ |
| Organization roles (user-level, with scope) | Organization roles | ✅ |

### Users and permissions
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Roles (permission matrix, scopes) | Roles | ✅ |
| Users: all / requesters / technicians; import; additional fields | Technicians, Requesters, import, user fields | ✅ |
| Requester / technician fields: first and last name, description, VIP, reportee visibility, SMS address | Yes (Phase 32) | ✅ |
| User groups (static and criteria-based) | User groups | ✅ |
| Technician groups: active / inactive, members, email, auto-assign | Technician groups | ✅ |
| Fine-grained access (asset, CMDB) | — | ⛔ |
| Privacy settings (PII masking) | — | ⛔ |

### Mail settings
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Mail server settings (IMAP/POP, SMTP, OAuth) in the UI | Setup > Mail server settings: the servers shown from the server configuration (credentials stay there), test connection, reply back name, Reply-To address, accept unknown senders, disable request creation by email (Phase 90); the outgoing and incoming servers set and tested here, passwords sealed, the server configuration as the fallback (Phase 159); Microsoft 365 through Microsoft Graph, signed in as an Entra app with a sealed client secret (Phase 160) | ✅ no POP or Exchange Web Services; no delegated OAuth or Gmail |
| Mail addresses (support address per group) | Setup > Mail addresses: support address, added addresses (never turned into requests), group addresses (Phase 90); requests keep the email's To and Cc, and business rules route by them (Phase 95) | ✅ |
| Mail box: inbox, sent, trash, filtered, spam | Mailbox (received, sent, filtered) | ✅ |
| Mail filter (spam rules) | Mail filter | ✅ |
| Email command | Email commands | ✅ |

### Customisation
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Helpdesk: category tree, status, level, mode, impact, urgency, priority, priority matrix, request type, task type, worklog type, closure code | All | ✅ |
| Helpdesk: downtime type | Downtime types lookup, picked on changes (Phase 33) | ✅ |
| Problem management: closure codes, configurations | Yes | ✅ |
| Change management: change type, CAB, risk, reason, closure code, stages and statuses | Yes | ✅ |
| Change roles (editable list) | Built-in and custom roles with a View / Edit / Approve grid per stage, stage sign-offs (Phase 39) | ✅ |
| Project management: types, statuses, roles | Types, statuses and roles (Phase 38) | ✅ |
| Release management: closure codes, stages and statuses, roles | Closure codes, stages and statuses, roles with the stage grid (Phase 39); roles filter who may play them by department, site, organization role and VIP (Phase 133); release roles allow adding and deleting approvals (Phase 135) | ✅ |
| Solution management: configuration | Portal and survey settings | ✅ |
| Asset management: product type, product, vendor, asset state, acknowledgement, configurations | Yes | ✅ |
| Asset management: service type, service, software type, software category, licence types, manufacturers | Software type and category, manufacturers (Phase 33); licence types and services (Phase 35); vendors' prices on products and services (Phase 92) | ✅ |
| CMDB: CI types, relationship types, configurations | Yes | ✅ |
| CMDB: CI states, sync rules | CI states (Phase 38); no sync rules | 🟡 / ⛔ sync rules |
| Purchase: default values, cost center, GL code | Settings, cost centres, GL codes | ✅ |
| Contract: configuration, contract type | Yes | ✅ |
| Additional fields: request, user, technician, problem, change, project, solution, purchase, contract, agreement | Yes | ✅ |
| Additional fields: task, release, licence, vendor | Task, release and licence (Phase 33); vendor (Phase 84) | ✅ |
| Checklists and checklist items | Checklists built from a shared item library (text, numeric or radio input), items by reference, Import from CSV (Phase 81) | ✅ |
| Announcement types | Yes | ✅ |
| Maintenance configuration (ID prefixes) | Prefixes in settings | ✅ |
| Subform types | — | ⛔ |

### Templates and forms
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Service category; incident, problem, change, project, release, solution, contract, purchase order templates | All | ✅ |
| Task templates; task layout | Task templates; Setup > Task layouts: sections and field order (order numbers), a default layout, a layout per template, used by request, problem, change and release task forms (Phase 100) and standalone activities (Phase 108) and project tasks, whose own date, progress and estimate fields stand in (Phase 112); a layout can be copied, the standard arrangement too (Phase 112); each additional field of tasks can be placed on its own, the rest staying in the block (Phase 115); a new task field is made from the layout page (Phase 117); project tasks take the task module's additional fields too (Phase 124) | 🟡 rows are dragged in a list (Phase 105), not on the reference's canvas; touch devices type order numbers |
| Reply, resolution, announcement templates | Yes | ✅ |
| Form rules: incident, service request | Yes | ✅ |
| Form rules: problem, change, release | Yes (Phase 34) | ✅ |
| Custom scripts | — | ⛔ |
| Details page layouts (technician / requester) | Setup > Layouts > Request details page: tab order and More, Details tab blocks, side panel order; technicians' own layouts when allowed (Phase 97); a requester layout: the portal request page's properties (up to 20, in order) and a Requester details card (Phase 103); the technicians' panel properties, picked and ordered (Phase 106), twenty at most (Phase 138); additional fields as properties in both panels (Phase 107); the requester layout's tabs (Details, Resolution) and Details blocks (Phase 109); every reference tab for requesters (Tasks, Checklists, Reminders, Announcements, History, read-only) and tabs under More (Phase 111) | 🟡 rows are dragged in a list (Phase 105), not on the reference's canvas; touch devices type order numbers |

### Automation
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Business rules (criteria, execute during hours, cascade, order) | Yes | ✅ |
| SLAs for incidents and service requests: criteria, response / resolution, hours, holidays, weekends, escalations | Yes | ✅ |
| Life cycles: request | Yes | ✅ |
| Life cycles: problem, asset | Yes (Phase 34) | ✅ |
| Triggers (create / edit / delete, hours, conditions, custom actions) | Yes | ✅ |
| Schedules (custom functions on a calendar) | — | ⛔ |
| Custom actions: notification, approval, field update, timer, task, checklist, webhook | Yes | ✅ |
| Custom actions: custom function | — | ⛔ |
| Notification rules: request, problem, change, project, release, solution, purchase, contract, asset, CMDB, task | Yes (editable per event; projects and milestones from Phase 49, solutions from Phase 50, the full asset tab from Phase 51, CMDB downtimes from Phase 52, purchase orders from Phase 53, tasks from Phase 54); the release rule about a change's downtime approved in the release (Phase 132) | ✅ |
| Notification rules: project, solution, CMDB, task, other | Project, solution, CMDB and task modules (Phase 33) | ✅ |
| Closure rules: request, problem, change, release | Yes | ✅ |
| Closure rules: purchase order, task | Yes, plus wider request, problem, change and release rules (Phase 34) | ✅ |
| Delegation | Yes | ✅ |
| Technician auto-assign (round robin / load, availability, exclusions) | Yes | ✅ |
| Asset auto-assign | — | ⛔ needs discovery scans (left out) |
| Workflows: change, release (stage-based) | Yes | ✅ |
| Workflows: incident, service request, problem, asset; visual designer | — | ⛔ |
| Conflict detection: freeze and maintenance windows | Yes | ✅ |

### Probes and discovery
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Probe, credential library, domain scan, network scan, SCCM, scan settings | — | ⛔ (all) |

### User survey
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Survey settings (when sent, texts) | Yes; the three schedules: every request, every N requests, every N of a requester (Phase 131) | ✅ |
| Questions | Yes | ✅ |
| Satisfaction levels | Setup > Satisfaction levels: 2 to 10 named levels, worst first, add, rename, move, delete; scores stay on 1–5 (Phase 84) | ✅ |
| Translations, preview | Setup > Survey translations: one per language (enable, disable, delete; created and updated by and on), a box for each question, satisfaction level and page message beside the default text; requesters get the browser's language and can switch; answers are stored in the default language. Setup > Survey preview shows the survey read-only in any language (Phase 110) | ✅ the language follows the browser, as there is no personal language yet; the survey email is not translated |
| Results | Yes | ✅ |

### Data administration
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Data archive | Requests archive (as in the reference): completed statuses, days after closing or raising, never from chosen templates or for requests matching exclusion conditions (Phase 89) | ✅ |
| Sandbox | — | ⛔ |
| Audit log | Yes | ✅ |
| System log | Setup > System log: scheduled jobs that changed something and their failures with a probable cause, mail given up after every retry; filters, delete ticked or all shown, CSV export, kept 90 days (Phase 88); container logs for the rest | ✅ |
| PII / ePHI log, telephony log | — | ⛔ |
| Import wizard and history | Yes; projects too, from the reference's columns (Phase 146) | ✅ |
| Export data (jobs, files) | CSV export per list and report; Setup > Export data: modules, created-date range, CSV (zipped when several) or XLSX, 3,000 rows per module, a job list with downloads (Phase 87) | ✅ |

### General settings
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Advanced portal settings (quick incident, SLA selection, first response, note defaults, status-change reason, reopen rules, ID prefixes, worklog, availability) | Request settings: first response, note defaults, status-change reason, reopen rules, ID prefixes, worklog (Phase 68); technicians in the requester list and SLA selection for service requests (Phase 75); quick incident (Phase 76); technician availability set by technician, system or both (Phase 80) | ✅ |
| Requester portal settings | Portal settings | ✅ |
| Requester portal customisation | — | ⛔ |
| Theme settings | Appearance | ✅ |
| Navigation and footer: technician | Navigation tabs | ✅ |
| Navigation and footer: requester | Yes (Phase 33) | ✅ |
| Cloud attachments | — | ⛔ |
| Approval settings | Yes | ✅ |

### Apps and add-ons, developer space, Zia
| ManageEngine | Ours | Status |
| --- | --- | --- |
| Chat, Analytics Plus, SMS, Zoho Survey, extensions / marketplace, third-party integrations | — | ⛔ |
| Projects settings | Contract, purchase and project settings | ✅ |
| Custom menu | Yes | ✅ |
| Custom widgets, custom functions, connections, global variables, custom modules | — | ⛔ |
| Zia: predictive features, GenAI, cluster analysis, agents, chatbot | — | ⛔ |

---

## What this says
- Everything a service desk team uses day to day is here and behaves the same way: the
  request life from email or portal to survey, approvals, SLAs, automation, problems and
  changes with CAB, releases, projects, purchases, contracts, assets, CMDB and reports.
- The ❌ items left after Phase 33 are small, buildable pieces: closure rules for purchase
  orders and tasks, problem and asset life cycles, form rules for problems / changes /
  releases, services and service types, vendor additional fields, report settings,
  translations, asset auto-assign and details page layouts. The 🔧 items are the
  record-field gaps already migrated for Phase 31.
- The ⛔ items are the reference's platform features (scripting, AI, discovery agents,
  third-party apps, ESM multi-instance, rich-text editor) that need your decision before
  they are built, because each brings its own dependencies.
