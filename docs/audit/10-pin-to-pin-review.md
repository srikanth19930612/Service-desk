# Pin-to-pin review against the reference (2026-10-18)

Read-only pass over the reference instance ("SV network") after Phase 16: the home page,
the request list and detail page (tabs and Actions menu), the problem detail page, the
Quick Actions panel and the whole Setup tree, compared with our console and admin menu.
Notes are in our own words. Nothing was saved, changed or submitted in the reference.

## Already matched (spot-checked)
Request list views, list/board/by-template layouts, column chooser, saved views, row
colours (priority stripe), bulk actions; request detail: conversations, details, tasks,
checklists, worklogs, approvals, history, merge, duplicate, convert, share, follow,
reminders, print, problem/change links, assets; Activities (my/all tasks, standalone
tasks), reminders, scheduler, technician availability chart; problems, changes (CAB,
freeze windows, stages), releases, projects (with templates and resources), assets (tree,
groups, audits, consumables, labels, loans, depreciation), CMDB (types, fields per type,
relationships, impact), solutions, purchases (approval chains, templates), contracts
(templates, renewals, reminders), maintenance (calendar, generate now), reports
(folders, drill-down, schedules), dashboards (editable), dark mode and accent colours.
Setup: regions, sites, operational hours, holiday groups, departments, roles, users,
user groups, technician groups, mail server, email commands, every helpdesk lookup,
priority matrix, problem/change/release settings and lookups, templates for requests,
problems, changes, releases, projects, purchase orders, contracts, tasks and replies,
form rules for requests, additional fields (requests, problems, changes, releases,
assets, CIs), checklists, SLAs, business rules, notification templates, closure rules for
requests, technician auto-assign, freeze and maintenance windows, survey, audit log,
portal settings, approval settings.

## Gaps found, to build (Phase 17 and on)
1. Request life cycles: named sets of allowed status moves (from → to, who may make the
   move, fields required for it), attached to request templates; the request page only
   offers the moves the life cycle allows. The reference edits them on a canvas; ours is a
   form. Problem and asset life cycles: later.
2. Time in each status ("time elapsed analysis") on the request page, from its history.
3. Data archive: closed requests older than a set age move out of the working lists into
   an "Archived requests" view (read-only), by a scheduled job.
4. Request page: manage followers (add others, not just yourself); "previous requests"
   of the same requester; email the assigned technician from the request.
5. Header: recently viewed records ("Recent items").
6. Online technicians list and a broadcast message to technicians (bell notice).
7. Technicians marking their own unavailability (today only admins add leave), with
   unavailability types (holiday, sick, training…).
8. Approval delegation: an approver hands their approvals to someone else for a period.
9. Maintenance schedules that raise tasks (standalone activities), besides requests and
   changes.
10. Home dashboard: filter by site and group; widgets for SLA violations by technician
    and requests completed in the last 20 days; "awaiting update" counter.
11. Additional fields on projects, solutions, contracts and purchase orders.
12. Problem reminders and a printable problem page.
13. Currency setting used wherever amounts are shown.
14. Announcement types; solution templates.
15. Admin view of the mailbox: received, sent and failed emails.
16. CSV import of requesters and technicians (go-live data load).
17. Font size preference.

## Status after Phases 17 to 19 (2026-10-18)
All seventeen gaps above are built: 1 to 4 in Phase 17, 5 to 8 in Phase 18 and 9 to 17
in Phase 19 (see docs/SPEC.md). Differences that remain on purpose: life cycles are edited
as a form, not on a canvas; delegation covers request approvals and CAB votes, not
purchase approval levels; reports show amounts without a currency symbol.

## Left out (separate decisions, as before)
Probes and discovery, SCCM, sandbox, telephony, chat, SMS, AI (Zia, predictions,
chatbot), custom scripts, custom functions, custom modules, marketplace, Analytics Plus,
the visual workflow designer and details-page layout designer (our workflows and pages
are fixed), CMDB sync rules, cloud attachment providers, fine-grained asset/CMDB access
beyond module scopes, PII logs.
