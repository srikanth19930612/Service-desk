# Seventh pin-to-pin review: automation and the rest of Setup (2026-10-18)

First pass with write access to the reference. We generated its default notification
templates (a one-time step the earlier passes left alone), which opened the Notification Rules
pages, and opened every Custom Action editor. Every other Setup page in the admin search index
was opened and read. Nothing else was changed in the reference.

## What the reference has under Automation
- **Custom actions** are named, reusable and chosen by module (requests, problems, changes,
  ...). Eight kinds: notification (email or SMS; recipients, subject, message with `$`
  variables), approval (approvers, anyone/all rule, custom template and settings), field
  update (one or more fields set to values), timer (wait a duration, optionally counting only
  operational hours and pausing in stop-timer statuses; abort on conditions; actions when the
  timer aborts and when it ends; cleared on closure), task (from a task template with
  overrides), checklist (items), custom function (script) and webhook (URL, GET/PUT/POST/DELETE,
  headers and parameters with variables, daily call limit, "save and test").
- **Triggers** run custom actions when a record is created, edited or deleted, any time or
  only within/outside operational hours, with or without conditions. Business rules stay as
  before (set fields, notify) and are separate from triggers.
- **Schedules** run a custom function on a calendar. Scripting is out of scope, so nothing to
  build; noted.
- **Notification rules** exist per module: request, problem, change, project, release,
  solution, asset, CMDB, purchase, contract, task and "other". Each page lists the events
  with an on/off switch and an editable template, plus a few "pick who to notify" lists.
  Requests have about fifty events; problems and changes about fifteen each.
- **Custom menu**: admin-defined items in a record's Actions menu that run custom actions by
  hand.
- Details page layouts (technician and requester layouts, "allow technicians to edit their
  layout") exist but were not expanded.

## Gaps to build (Phase 29)
1. Custom actions for requests: notification, field update, task, checklist, approval,
   webhook and timer, kept as named records an admin manages in one place and reuses.
2. Triggers: on created, edited or deleted; any time, within or outside operational hours;
   optional conditions; run one or more custom actions. Deleting (trash) becomes an event.
3. Timers: wait for a duration (optionally operational hours only, paused in stop-timer
   statuses), abort on conditions, run actions when the timer ends or aborts, cleared on
   closure. Timers run in the worker.
4. Webhooks: called from the worker with a timeout, a per-day limit and a log of calls; a
   "test" button sends a sample payload.
5. Notification rules for problems, changes and releases (and the purchase, contract and
   asset emails we already send): on/off and editable templates per event, like requests.
   More request events: requester edited a request, requester reopened, request cancelled,
   added as a follower, request shared. (The reference also has "follower removed",
   "approval acted on" and "SLA changed"; not built.)
6. Custom menu: admin-defined entries in the request Actions menu that run a custom action.

## Status (2026-10-18)
All six gaps above are built in Phase 29 (see docs/SPEC.md).

## Already matched (spot-checked this pass)
Theme settings, currency, checklists, task templates, maintenance ID prefixes, data archive,
export, business rules (criteria, execute during operational hours, cascade), closure rules,
delegation, auto-assign, survey settings.

## Left out (separate decisions)
Schedules and custom functions (scripting), SMS mode for notifications, cloud attachments
(Google Drive and the like), subform types, privacy/PII masking, fine-grained asset access,
global variables, custom widgets and custom modules, Zia. Details page layouts are deferred
to a later phase.
