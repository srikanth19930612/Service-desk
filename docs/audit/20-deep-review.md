# Deep review: every Setup page and module, read again (2026-10-19)

The reference (ManageEngine ServiceDesk Plus Cloud, the demo instance "SV network") was read
page by page with write access granted for this demo. Setup pages were opened from the full
menu, the "New" forms opened where a page has one, and each module's list, record page,
"Actions" menu, tabs and side panel were read. Nothing was saved in the reference.

Our own application was checked the same day by a crawler that signed in as an
administrator and as a requester and followed links, opening at most two pages of each kind:
about 450 console pages and 15 portal pages, with no HTTP errors, no browser console errors and
no error pages. It stopped at its page cap with links still queued, and it only opened pages:
no form was submitted, so it says nothing about actions (the browser test suite covers those).

Status: ✅ we match · 🟡 we have it with fewer options · ❌ missing · ⛔ needs a decision
(scripting, AI, discovery agents, telephony, third-party services). "P34", "P35" and "P36" name
the phase that builds the row.

## 1. What the reference has that we still lack

### Closure rules (Automation > Closure Rules)
| Reference | Ours | Status |
| --- | --- | --- |
| Request: mandatory fields for closing, from every standard field (mode, level, group, technician, category, sub category, item, priority, description, resolution, worklog, urgency, impact, request type, attachments) and every additional field | Resolution, closure code, category | ✅ (Phase 34) |
| Request: associated tasks closed, child requests closed, checklists 100 % | Tasks closed, checklists 100 % (Phase 34); child requests closed, with parent and child requests (Phase 67) | ✅ (Phase 67) |
| Request: prompt the technician to confirm the requester acknowledged the fix, with "mandate closure code" and "mandate closure comments" | — | ✅ (Phase 34) |
| Request: closing process manual or automated; move the request to Closed or Resolved when every task / every checklist is done | Auto-close resolved after N days | ✅ (Phase 34) |
| Problem: mandatory fields for closing (resolution, category tree, services affected, impact, urgency, priority, assets, CIs, root cause, workaround, symptoms, impact details, technician, group, description, reported by, worklog); tasks closed; at least one change, changes closed; at least one request; every approval level approved; closure confirmation with mandatory code / comments | Root cause and resolution, closure code | ✅ (Phase 34) |
| Change and release: mandatory fields and rules PER STAGE (submission: category tree, type, urgency, priority, impact, risk, services, assets, reason; planning: rollout, backout, impact details, checklist; implementation: worklog; UAT: actual start / end, description, test plans; testing: test cases), stage tasks completed, stage approvals approved | Closure code; tasks per stage | ✅ (Phase 34) |
| Purchase order: required by, cost centre, GL code mandatory before closing | — | ✅ (Phase 34) |
| Task: mandatory fields for closing (estimated effort, group, priority, owner, scheduled start / end, actual start / end, task type, description, comments, worklog, additional cost); which status counts as completed | — | ✅ (Phase 34) |

### Tasks (Templates & Forms > Task Template & Layout)
| Reference | Ours | Status |
| --- | --- | --- |
| One task layout for every module: title, rich description, scheduled start / end, actual start / end, group, owner, priority, additional cost, notify before scheduled start (never … 1 week), estimated effort (days / hours / minutes), status, task type, % completed | Request tasks: title, description, owner, group, type, due date. Problem / change / release tasks: title, description, owner, due date. Project tasks: dates, %, estimated hours | ✅ (Phase 34) |
| Task templates name the modules they apply to and carry every task field | Name, title, description, type, group, due in hours | ✅ (Phase 34) |

### Life cycles (Automation > Life Cycles)
| Reference | Ours | Status |
| --- | --- | --- |
| Request life cycles | Yes | ✅ |
| Problem life cycles: allowed status moves shown as buttons on the problem ("Analyse root cause"), "Revoke life cycle" in Actions | — | ✅ (Phase 34) |
| Asset life cycles: name, description, applies to product types, moves between asset states, published or draft | — | ✅ (Phase 34) |

### Form rules (Templates & Forms > Form Rules)
| Reference | Ours | Status |
| --- | --- | --- |
| Modules: incident, service request, problem, change, release; rule applies to technicians or requesters, to selected or all templates, on the new and / or edit form, on load / field change / submit; criteria; actions hide, show, enable, disable, mandate, non-mandate, clear options, add options, set value | Incident and service request | ✅ (Phase 34) |

### Request settings, approvals, archive (General Settings)
| Reference | Ours | Status |
| --- | --- | --- |
| Prompt for a reason when the status changes (to on hold / to any status; mandatory) | — | ✅ (Phase 34) |
| Worklog: no worklogs on closed requests, problems, changes and releases | — | ✅ (Phase 34) |
| Technicians may reopen a request when a reply comes by email; reopen rules per completed status | Reopen within N days, from the completed statuses ticked (Phase 35); the reference's four modes (reopen, reopen within N days else a new request, keep as conversation and tell the technician, raise a new request), the remaining completed statuses (reopen or keep quietly), picked on-hold statuses, and technicians' email replies moving on-hold and completed requests when allowed (Phase 68) | ✅ (Phase 68) |
| Change and release settings: disable spot edit on the details page when a form rule is set for the template | Our change and release pages have no spot edit: every change goes through the Edit form, where form rules run (checked in Phase 75) | ✅ |
| Technician availability set by the technician, by the system, or both | — (leave is entered as unavailability; not seen on the reference with the option on) | 🟡 later |
| Request settings: first response when a technician adds a note / replies from an email client; note defaults (show to requester, email the technician); disable spot edit on the request page; open on the Conversations tab; worklog timer with or without non-operational hours; auto-start the timer when the owner opens the request | All of them (Phase 68), with an "Email the technician" box on each note | ✅ (Phase 68) |
| Change settings: block operations on a closed change | — | ✅ (Phase 34) |
| Approvals: notify the other pending approvers when one acts; auto-approve when the approver is the requester or the technician; auto-approve when the same approver approved an earlier level; restart approval of a service request after it is updated | All of them; the restart (Phase 62) follows a change to the service request's resources (its questions' answers), which technicians can now edit | ✅ (Phase 62) |
| Approval reminders every day for N operational days at a set time | — | ✅ (Phase 34) |
| Data archive by status set and created / closed date, with exclusions | Statuses, days from closing or raising, excluded templates | ✅ (Phase 35) |
| Technicians in the requester list; SLA choice for service requests (condition based, selected by the user, or both, with condition based winning on conflict) | Both (Phase 75): the switch on the requester picker and the request forms, and an SLA field on service requests | ✅ (Phase 75) |
| Quick incident for technicians | The setting, the New menu entry and Alt+Q, the short form (requester, site, subject, description) and "Add more details" to the full form (Phase 76) | ✅ (Phase 76) |
| Zia options, Zoho Directory sync | — | ⛔ |

### Notification rules (Automation > Notification Rules)
| Reference | Ours | Status |
| --- | --- | --- |
| About fifty request events (all of them after Phase 62, with request list views for cancel flags and requests waiting for their editor): requester told on update, assignment, cancellation rejected, cancelled request reopened, rejected email request, public note, approval decided, SLA changed; people copied on the email on create / resolve / close; chosen technicians on create, close, cancel, cancel flag and reopen; group members on unpicked and updated requests; technician on follower added or removed; approvals (automated approval matched, chosen users when an approver acts, need-more-info both ways); mention in a note; followers on update, reply, requester reply, note, removed | Nineteen request events | ✅ (Phase 62) |
| Technician groups pick who hears of new, updated and unpicked requests (with the wait in days, hours and minutes); left unpicked; chosen technicians on create and close; cancel flags (raised from the portal, accepted or rejected, the technicians and the requester told) | All of them (Phase 59); with nobody picked a group notice goes to the group email or every member, as before | ✅ (Phase 59) |
| Need More Info on request approvals (the requester told, the approver told of the answer); mentions in a request note | Both (Phase 60): Need more info is a third choice beside Approve and Reject, answered from the portal; @ in a note suggests technicians who may see the request. Change and CAB approvals have no Need more info | ✅ (Phase 60) |
| Request editors: an Editor field on a template, the requester names someone (not a technician) who fills in more details; the request waits On Hold, the editor updates it once and it opens; technicians change the editor; the five editor rules | All of it (Phase 61), with a "Waiting for my update" view in the portal. The editor fills in the subject and details (not additional fields), approvals start when the wait ends, and the portal home has no "Waiting update" count. The flow follows the MSP admin guide; Cloud labels may differ | 🟡 (Phase 61) |
| Junk notification filter: requests matching criteria send no notifications | — | ✅ (Phase 34) |
| Projects: assigned, re-assigned, comments added / edited / deleted / replied / reply updated, change owner told when a project it started closes or is canceled; milestones assigned, re-assigned, closed, all closed, rescheduled (project owner and milestone owner), projected date updated, and the five comment rules | All twenty, switched off as in the reference, with the milestone page and the project and milestone comments they need (Phase 49) | ✅ (Phase 49) |
| Solutions: author told of approval or rejection, technicians told on approval, picked technicians on create / edit and on comments added or edited, picked technicians and the topic owner N days before the review and expiry dates and when they are reached | All of them (Phase 50); "technicians told on approval" goes to the others who wrote it; the topic owner is set on the topic (the reference names one but shows no field) | ✅ (Phase 50) |
| Solution forward notification email (sending a solution to someone by email) | Forward on the solution page (Phase 73): To, Cc, Bcc, subject and message from the "Forward solution" template, attachments; and Print. Outgoing mail now carries attachments and Bcc, so request replies send their files too | ✅ (Phase 73) |
| Assets: warranty and asset / licence ending (N days before), prohibited software found (picked technicians and the machine's user), asset assigned, confirmation pending (every N days), received / not received, removed from a user, added to / removed from a department, consumable given to a user, assets lent / returned / loan extended, loan due (N days before or after, repeating until returned), stock below its threshold | All of these (Phase 51), with an Extend loan action; the expiry reminders moved from Asset settings to two rules, keeping their days and people | ✅ (Phase 51) |
| Assets lent to a department (and its head told when lent, returned or due); consumables allocated to a department; editing a consumable allocation (and the mails for both) | All of these (Phase 66): a loan or an issue goes to a person or a department; the head hears of a department's loan, its return and its due date (with the technicians picked on that rule); an issue's amount can be changed, keeping the history. Batch-kept consumables cannot have an issue changed | ✅ (Phase 66) |
| CMDB: downtime scheduled for a CI, before its scheduled start, before its scheduled end, to picked people and the CI's Owned by / Managed by | All three (Phase 52), with CI downtimes (the CI's Downtimes tab, which also lists the downtimes planned on its changes) and Managed by on CIs. The lead time before start and end is ours (hours; one when empty): the reference shows none | ✅ (Phase 52) |
| One downtime covering several CIs, entered once | "CIs involved" on the downtime form (Phase 71): one downtime for several CIs, shown on each CI's tab, with views by state (scheduled, active, completed) and the duration | ✅ (Phase 71) |
| Purchase: PO owner when overdue (on), the linked service request's technician when the order is rejected, received, partly received or canceled, the PO requester when approved, rejected, received or closed | All of them (Phase 53), with orders linked to the service request they are for; approved and rejected stay one rule for the requester | ✅ (Phase 53) |
| Task rules: assigned, reassigned, rescheduled, closed, group assigned, not completed within the schedule; the associated record's owner when a task is rescheduled, completed, all completed or overdue | All of them, for request, problem, change, release and project tasks (Phase 54) | ✅ (Phase 54) |
| A task's own page (Details, Comments, History) and task comments, with the owner told of comments added / updated / deleted / replied / reply updated | All of it, for every kind of task (Phase 55); tasks are still edited on their record's Tasks tab | ✅ (Phase 55) |
| On the task page: Task Dependency and Worklogs tabs, Close, Pick up, Delete; the rules for time spent and preceding tasks (owner and group) | All of them (Phase 56); preceding tasks are picked from the same record instead of the reference's project-wide diagram | ✅ (Phase 56) |
| Task dependency diagram, task order, a worklog timer per task, editing a task on its own page, "notify before the scheduled end" | Task order, a timer per task and "notify before the scheduled end" (Phase 64); editing on the task page with the record's own form (Phase 65). No project-wide dependency diagram: preceding tasks are listed on each task | 🟡 (Phase 65) |
| Contract email templates: expiry, Contract Owner and Contract Vendor Notification, canceled, note added, auto-renewed; Cancel Contract, Add Note, Email the Owner / the Vendor and the Conversations tab | All of them (Phase 57), with Details, Conversations and History tabs; Conversations lists the mails and notes but not the reference's System Notifications view | ✅ (Phase 57) |
| Contract page tabs Associations, Renewals, Contract Relationship and Contract Usage; Select Parent Contract / Associate Child Contract from the Actions menu | All of them (Phase 63): Associations with Assets, Software Licenses and Purchase Orders (associate and dissociate), the renewal chain with who renewed, parent and child contracts (loops refused at any depth), and the requests that invoked the contract; vendor details and association counts in the side panel. Contract Usage lists requests only (assets do not invoke contracts here) | ✅ (Phase 63) |
| Purchase order email templates: approval reminder, approval / rejection / closure / cancellation to the PO owner and approvers, invoice received, items ordered, payment, payment overdue, notes, Email Purchase Order Owner / Vendor | All of them (Phase 58), with notes, a Conversations tab and Send approval reminder on the order page | ✅ (Phase 58) |
| Milestone page: Details, Tasks, Time sheet, Comments, History; Edit, Close, Delete; milestone order | All of them: the page (Phase 49), the Time sheet tab and moving milestones in the order (Phase 72). Not the time sheet's Export as PDF | ✅ (Phase 72) |
| Problem: incident attached / detached, group members on a new problem, new response; closure mail to the incidents' technicians and requesters | All of them; "new response": a reply to a problem's email is kept on the problem and its technician told (Phase 47); the closure mails ship switched off | ✅ (Phase 47) |
| Change: removed from a role, problem / incident / project attached or detached, CI downtime scheduled or cancelled | All of the reference's Change notification rules: role given or taken away, new change and change closed to picked technicians, link and detach mails to the owner, the incident requester and the project owner, CI downtime scheduled or canceled to CI owners, approval actions, edits during or after CAB to picked roles (Phase 46); CIs have owners only, no "managed by" | ✅ (Phase 46) |

### Other settings read in the second pass
| Reference | Ours | Status |
| --- | --- | --- |
| Business rules also run when a request is deleted, and can abort processing | Created / edited / deleted, with the reference's "Abort process execution" and "Execute custom actions" (Phase 74) | ✅ (Phase 74) |
| Unavailability types are "leave" or "non-leave" (meeting, away) | "Counts as leave" flag | ✅ (Phase 35) |
| Solution settings: ID prefix and start, approvers may approve their own, only approved solutions in suggestions, hide suggestions on the request form, requesters may not comment, hide Solutions from requesters, versioning on / off | All of them on Setup > Solution configuration, with solution comments (Phase 45) | ✅ (Phase 45) |
| Announcements: banner, priority, module they belong to, access level, comments, views, followers | Banner, priority and views (Phase 35); made from a record and linked back to it (Phases 41, 42); access levels Private / Public / Shared with groups, comments with replies, followers (Phase 43) | ✅ (Phase 43) |
| Home tabs: dashboard, scheduler, technician availability chart, tasks, reminders, announcements | All six tabs (Phase 36; the availability chart is the scheduler's team view) | ✅ (Phase 36) |

### Lists we keep fixed, the reference lets admins edit
| Reference | Ours | Status |
| --- | --- | --- |
| Project statuses, project roles | Setup lists; roles with the access grid and visibility (Phase 38) | ✅ |
| Change roles, release roles | Setup lists with View / Edit / Approve per stage and stage sign-offs (Phase 39); no user-criteria filter | ✅ |
| CI states | Setup list with Active / End of life (Phase 38) | ✅ |
| Software licence types: track by computer / user / CAL, installations allowed (single, volume, unlimited, OEM), perpetual, free; ten defaults | Setup list with the ten defaults; a licence's type sets how it counts | ✅ (Phase 35) |
| Service types (others, training / consultancy, labour, infrastructure, annual maintenance) and services (part number, type, GL code) bought on purchase orders | Both lists; services on order lines | ✅ (Phase 35) |

### Record actions
| Reference | Ours | Status |
| --- | --- | --- |
| Copy a problem, a change, a project (also "copy as project template"), an asset; duplicate a purchase order | All of them | ✅ (Phase 35) |
| Linked changes; parent release and sub releases; problems caused by / that initiated a release; projects caused by a change | Linked changes, sub releases, release problems (Phase 35); projects link to changes already | ✅ (Phase 35) |
| Problem: notify the incidents' technicians or requesters; send notification; reminders, approvals, conversations and announcements tabs | Notifications (Phase 35); announcements tab (Phase 41); reminders tab (Phase 42); approvals and conversations tabs (Phase 44) | ✅ (Phase 44) |
| Change: enter impact / rollout / backout / checklist / review details from Actions; refresh schedule conflicts; reminders and announcements | Planning fields from the stage navigator, conflicts, copy, the Actions menu (Phase 36); reminders and announcements tabs, also on releases (Phase 41) | ✅ (Phase 41) |
| Request: Reminders and Announcements tabs; reminders with "Email me before", an Open / Completed state, edit, and All / Completed / Incomplete views | All of them; "At the time" is an extra email choice, kept for reminders set before (Phase 42) | ✅ (Phase 42) |
| Asset: mark as loanable, email the user, raise an incident or service request from the asset, age shown | All of them (Phase 35); lending only loanable assets is a setting | ✅ (Phase 35) |
| Request maintenance uses the whole request form (request type, mode, level, impact, urgency, category tree, asset, emails to notify, attachments, resolution, `$` variables in the subject) | Site, category tree, impact, urgency, level, mode, request type, emails to notify, `$` variables (Phase 35); status, impact details, assets, attachments and resolution (Phase 70) | ✅ (Phase 70) |
| Purchase defaults: sales tax rate, signing authority, tax on shipping, shipping and billing address, cost centre, approvers, terms, remarks, "PO owner as approver", approver limit | Sales tax, signing authority, addresses, cost centre, terms, remarks (Phase 35); tax on shipping, default approver(s), PO owner as approver and the approver limit with each technician's Unlimited / Limited approval limit (Phase 69). The reference's "Purchase Order Approver" box on a technician is our purchases approve permission | ✅ (Phase 69) |
| Contract expiry request template | A request template chosen in Setup (Phase 35) | ✅ (Phase 35) |
| CMDB business views (a diagram built from a base CI) | Relationship map per CI | 🟡 later |

### Look and layout (the console and the portal)
The reference's screens were read for the rework in P36: the list toolbar and view header,
two-line rows with progress rings on problems, changes and projects, the change and release
stage navigator on the left of the record, the record "Actions" menus grouped under headings
(Approve, Notify, Resolution, Conflict, Raise request), the status band with life-cycle
buttons on problems, the assets and CMDB tree panel on the left, the asset age and scan
cards, the activities list with calendar-style due chips, the "delay by 9 hrs 13 mins"
figure, unread requests in bold, the presence dot beside technicians and the VIP shield.
These were built in Phase 36 (docs/audit/17-look-and-feel.md lists them), except the bold
unread rows, added in Phase 40, and the asset age and scan cards (scans are left out);
"delay by" shows in the Properties panel's Due by row.
The requester portal followed in Phase 37: the console's frame with the requester's modules,
the home hero with three tiles and the My summary, Announcements and My assets widgets, the
catalog as a category tree, and the request, article and announcement pages as record cards
(docs/audit/17-look-and-feel.md). The reference's photo is replaced by our own drawing.

## 2. Re-read today and matching
Sites, operational hours (with special hours), organization roles, roles (the reference's
fixed SD roles map to our permission sets), users and the technician form (SMS address, cost
per hour, VIP, login, site and group association), user groups, technician groups, mail
server settings, mail addresses, mail box, mail filter, email command, the helpdesk lists
(category with default technician, status with stop-timer and colour, level, mode, impact,
urgency, priority, matrix, request type, task type, worklog type, closure code, downtime
type), change types, CAB, risk, reasons, change and release stages and statuses, product
types, products, vendors, software types and categories, manufacturers, asset states, asset
acknowledgement, CI types, relationship types, cost centres, GL codes, contract types,
additional fields per module, purchase invoices and payments, project milestones, Gantt and
resources, activities with standalone tasks, maintenance for tasks.

Instance settings stay 🟡: the reference adds more currencies with exchange rates and the
first day of the week.

## 3. Left out (needs your decision)
Workflows (visual designer), custom scripts and functions, schedules of custom functions,
details page layout designer, subform types, sandbox, probes and network / domain scans,
SCCM, asset auto-assign (needs scan data), remote control, telephony and chat, SMS, Zia,
Analytics Plus, marketplace and custom modules.
