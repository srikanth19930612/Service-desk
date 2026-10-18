# Second pin-to-pin review (2026-10-18)

Read-only pass after Phase 19 over the reference's full Setup index (the menu that lists
every Setup page), the SLA form, Organization Roles, Mail Filter, Theme Settings,
Navigation & Footer Settings, Import Data and the Quick Actions and Personalize panels.
Notes are in our own words. Nothing was saved, changed or submitted in the reference.

## Gaps to build

Phase 20 — mail, SLA and data loading
1. Mail filter: rules (sender address or domain, words in the subject) that stop incoming
   email from becoming requests; blocked mail shows in the mailbox with the reason.
2. SLA "including weekends", separate from "including holidays", for SLAs that ignore
   operational hours.
3. Special operational hours: different hours (or a closed day) on given dates, per
   operational-hours calendar; SLA clocks follow them.
4. Import wizard for more modules: sites, departments, technician groups, categories,
   vendors (by name), and past requests (with requester by email, status, dates), with
   an import history listing who imported what and when, and a sample file per module.
5. Additional fields on users (requesters and technicians).

Phase 21 — organisation and approvals
6. Organization roles: roles at organisation, region, site, department or technician
   group level (CEO, Site Manager, Department Head, Group Head…), each held by one person
   per scope; usable as approvers on request templates ("the department head of the
   requester's department") and as notification recipients in business rules.
7. Project types as an admin list (statuses and roles stay fixed: they drive permissions).
8. Closure rules for problems, changes and releases (fields required before closing).
9. Announcement templates.

Phase 22 — look and navigation
10. Organisation default appearance (theme, accent, text size) with a switch that lets or
    stops people choosing their own.
11. Navigation tabs: choose the order of the top tabs and which go under "More", for the
    organisation and per person.
12. Notifications: "do not disturb" (no bell notices, emails unaffected), "delete all
    read".

## Status (2026-10-18)
All twelve gaps above are built: 1 to 5 in Phase 20, 6 to 9 in Phase 21 and 10 to 12 in
Phase 22 (see docs/SPEC.md).

## Already matched (spot-checked this pass)
Instance settings, regions, sites, operational hours, holiday groups, unavailability
types, departments, currency (single currency), roles, users, user groups, technician
groups, mail server, mailbox folders (received, sent, failed), email commands, every
helpdesk lookup, priority matrix, change types/CAB/risk/reason/closure/stages, release
stages/closure codes, product types, products, vendors, asset states, CI types and
relationship types, cost centres, GL codes, contract types, additional fields (requests,
problems, changes, releases, projects, solutions, purchases, contracts, assets, CIs),
checklists, announcement types, all templates listed, reply/resolution templates, form
rules for requests, business rules, SLAs with escalations, request life cycles, request
closure rules, delegation, technician auto-assign, freeze and maintenance windows,
survey, data archive, audit log, requester portal settings, approval settings.

## Left out (separate decisions)
As in docs/audit/10-pin-to-pin-review.md, plus: fine-grained asset/CMDB access, privacy
settings and PII logs, sandbox, system and telephony logs, triggers/schedules/custom
actions built on custom functions and webhooks, visual workflows, task and details-page
layout designers, subform types, CMDB sync rules, asset auto-assign (needs discovery),
problem and asset life cycles, form rules for problems/changes/releases, additional fields
on tasks (four separate task kinds here), multiple
currencies with exchange rates, font family choice, sidebar navigation layouts, XLS
import (CSV only), Zia, chat, SMS, integrations and extensions.
