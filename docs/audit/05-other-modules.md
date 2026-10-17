# Other modules

## Service catalog & templates
- Service categories (e.g. corporate website, email, onboarding, feature request,
  internet access, intranet, payroll, telephony) each holding service request templates;
  "general incident templates" bucket for unmapped incident templates. Catalog home with
  category tiles, template search, "preferred" templates, catalog customization.
- Incident templates: name, description, linked workflow / life cycle, created by,
  show-to-requester flag, enabled. Form designer per template (drag fields, sections,
  default values, mandatory / requester-visible / technician-only fields, resolution).
- Service request templates additionally: approval stages (approvers by role, manager,
  group, specific users), resources section (questions for the requester: text, select,
  checkbox, date, user lookup), auto-created tasks, SLA, cost, who can see the template
  (user groups / sites / departments).
- Reply templates (canned responses), resolution templates, task templates,
  announcement templates.
- Form rules: conditions on field values (on load / on change / on submit) -> show / hide,
  enable / disable, mandate / non-mandate, set value, clear options, run script.

## Problems
- List: ID (PB-n), title, priority, template, reported by, status, task progress.
  Bulk: new, delete, pick up, assign. Views: all / open / pending / mine.
- Form: template, reported by, impact, urgency, priority, site, group, technician,
  status, category > subcategory > item, due by, closed date, services affected,
  assets involved, CIs involved, title, description, attachments.
- Detail: analysis (impact details, root cause, symptoms), solution (workaround,
  resolution), associated incidents, associated changes, tasks, worklogs, notes, history.
  Problem templates (general, major problem).

## Changes
- List: ID (CH-n), title, priority, change type (standard / minor / major / emergency),
  template, workflow, status, stage, task progress. Views: all / approved / pending.
- Stages: submission -> planning -> CAB evaluation (approval) -> implementation ->
  review -> close; each stage has statuses and approvals; stage-level tasks.
- Change roles (requester, owner, approver, implementer, reviewer, line manager),
  CAB members, risk, reason for change, impact, rollout / backout / checklist plans,
  scheduled start/end, downtime, freeze & maintenance windows with conflict detection,
  associated incidents / problems / assets / CIs, closure code.

## Releases, Projects, Maintenance, Purchases, Contracts
- Releases: same stage/status model as changes (release roles, stages, closure codes).
- Projects: projects -> milestones -> tasks, project roles & members, Gantt, time sheets,
  project templates, ID prefix.
- Maintenance: scheduled/preventive tasks that auto-create requests / changes / tasks on
  a schedule (daily / weekly / monthly / one-time), linked to templates.
- Purchases: purchase orders, vendors, cost centers, GL codes, approval, receiving
  into asset inventory. Contracts: vendor contracts, renewal reminders, contract types.

## Solutions (knowledge base)
- Topic tree (hierarchical), solution IDs (SOL-n), title, content (rich text), keywords,
  topic, visibility (all technicians / specific groups / requesters), publish state,
  approval workflow (unapproved -> approval pending -> approved / rejected),
  periodic review dates, expiry, trash.
- Views: all active, approved, pending approval, unapproved, due for review today /
  in 15 days, expiring in 15 days, rejected, expired, trashed.
- Actions: new, share, approve, move topic, delete; helpful votes and view counts;
  create solution from request resolution; requester portal search.

## Assets & CMDB
- Asset tree: IT (access points, computers, mobile devices, printers, routers,
  switches...), non-IT, components, consumables, software & licenses.
- Asset list columns: name, user, department, associated to, product, product type,
  state (in store / in use / in repair / expired / disposed), asset tag, type, category.
- Features: import from CSV, assign users / departments, asset loans, barcode / QR,
  replenishment, acknowledgements (users confirm receipt), audits, asset groups,
  allocation details, depreciation, scan / discovery.
- CMDB: CI types, relationships, visual relationship map, impact analysis.

## Reports
- Report library grouped by module (requests, problems, changes, releases, assets,
  contracts, purchase, projects, survey, solutions, archived data), e.g. SLA violated
  requests, average response & resolution time, request metrics, time spent,
  by technician / group / category / priority / site, first-response and FCR violations,
  reopen counts, on-hold counts.
- Custom report builder (tabular, matrix, summary, audit history), charts, drill-down,
  scheduled report emails, report settings, query (SQL-like) reports.
