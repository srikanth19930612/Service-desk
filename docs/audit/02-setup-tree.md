# Admin / Setup area — full tree

Every node below is a configuration screen in the reference portal. Status column tracks our
audit depth: `tree` = only known to exist, `read` = screen reviewed in detail (see module notes).

## Instance configuration
Instance settings (name, logo, time zone, date format, language), Regions, Sites,
Operational hours (+ special operational hours), Holiday groups, Unavailability types
(technician leave types), Departments, Currency, Organization roles.

## Users & permissions
Roles (permission sets), Users (all / requesters / technicians), User groups,
Technician groups (active / inactive; support queues), Fine-grained access (asset, CMDB),
Privacy settings (PII masking).

## Mail settings
Mail server settings (incoming/outgoing), Mail addresses (per-group support addresses),
Mailbox (inbox / sent / trash / filtered / spam), Mail filters (spam rules),
Email commands (parse fields like @@PRIORITY@@ from email body).

## Customization
- Helpdesk lookups: Category (category > subcategory > item), Status (with "stop SLA timer"
  flag and status type open/onhold/closed), Level, Mode, Impact, Urgency, Priority (colour),
  Priority matrix (impact x urgency -> priority), Request type, Task type, Worklog type,
  Closure code, Downtime type.
- Problem: closure codes, configurations.
- Change: change type, CAB (change advisory boards), change risk, reason for change,
  closure code, stage & status, change roles.
- Project: project types, project status, project roles.
- Release: closure code, stage & status, release roles.
- Solution: configuration (approval of KB articles, etc.).
- Asset: product type, product, service type, service, vendor, software type,
  software category, license types, manufacturers, asset state, asset acknowledgement,
  configuration.
- CMDB: CI types, CI states, relationship types, sync rules, configuration.
- Purchase: default values, cost center, GL code.
- Contract: configuration, contract type.
- Additional (custom) fields for: request, task, user, technician, problem, change, project,
  release, solution, license, agreement, vendor, purchase, contract.
- Checklists & checklist items; Announcement types; Maintenance config; Subform types.

## Templates & forms
Service category (service catalog), Incident templates, Problem / Change / Project / Release /
Solution / Contract / Purchase order templates, Task templates & task layout, Reply templates
(canned responses), Resolution templates, Announcement templates, Form rules (show/hide/
mandatory/set value on conditions, per incident / service / problem / change / release),
Custom scripts (client-side form scripting).

## Layouts
Request details page layouts.

## Automation
Business rules (on create/update/email: conditions -> actions), Service level agreements
(incident + service request), Life cycles (request / problem / asset status flows with
transitions), Triggers, Schedules (time-based actions), Custom actions (notifications,
approvals, field updates, timers, tasks, checklists, custom functions, webhooks),
Notification rules, Closure rules (request / problem / change / release / PO / task),
Delegation (approval delegation), Technician auto-assign (round robin / load balancing),
Asset auto-assign, Workflows (visual: incident / service / problem / change / release /
asset), Conflict detection (freeze windows, maintenance windows).

## Probes & discovery
Probe, credential library, domain scan, network scan, SCCM integration, discovery settings.

## User survey
Survey settings (when to send), define survey (questions, satisfaction levels,
translations), preview, results.

## Data administration
Data archive, sandbox, audit log, system log, PII log, telephony log,
import (wizard + history, CSV/XLS), export.

## General settings
Advanced portal settings, requester (self-service) portal settings & customization,
theme settings, navigation & footer, cloud attachments, approval settings.

## Apps & add-ons
Chat, analytics integration, projects, SMS, third-party integrations, survey integration,
marketplace / extensions.

## Developer space
Custom menu, custom widgets, custom functions (server-side scripting), connections
(OAuth to external services), global variables, custom modules.

## AI
Predictive features, GenAI features, cluster analysis, custom agents, chatbot
(ask AI, blended conversations, chatbot actions, customization).
