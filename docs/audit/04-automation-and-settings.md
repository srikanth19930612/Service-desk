# Automation & global settings

## Business rules (per module: incident, service request; filter by site)
- List: name, description, applies to (sites), applied when (created / edited / created
  or edited / email received), cascade execution on/off, enabled/disabled.
- Organize = execution order. Bulk actions: enable, disable, delete.
- Rule = criteria builder (field / operator / value, AND/OR groups) + actions: set field
  values (group, technician, category, priority, status...), place in group, assign
  technician, send notification, run custom function / webhook, stop processing.
- Sample rules: dispatch hardware / network / printer requests to the right group.

## Life cycles (request / problem / asset)
- Visual state machine: statuses as nodes, transitions as edges, each transition can
  restrict who may perform it, require fields (mandatory fields during transition),
  run actions (field updates, notifications), and has before/during/after stages.
- Associated with templates (e.g. major incident life cycle -> major incident template).
- Draft / published states.

## Technician auto assign
- Enable/disable; apply to incidents or incidents + service requests.
- Model: round robin or load balancing (fewest open requests).
- Trigger: on create, on edit, or both; unassigned only vs all requests.
- Honour technician availability (based on created date or due date).
- Exclude technicians; exclude requests matching criteria.
- Assignment is within the request's technician group.

## Request closure rules
- Choose mandatory fields for closing (standard + custom fields: mode, level, group,
  technician, category, subcategory, item, priority, urgency, impact, request type,
  description, resolution, worklog, attachments...).
- Require: associated tasks closed, child requests closed, checklists completed.
- Confirm user acknowledgement prompt before resolving; mandate closure code; mandate
  closure comments.
- Closing process: manual vs automated (requester confirms or auto-close after N days).
- Auto-move request to Closed/Resolved when all tasks / checklists complete.

## Approval settings
- Mandate approval comments; notify other pending approvers when one acts.
- Auto-approve if approver is (requester / technician ...); auto-approve if the same
  approver approved at an earlier stage.
- While awaiting approval: stop timer + set status (e.g. On Hold); on approve: start timer
  + set status (e.g. Open); on reject: set status (e.g. Closed).
- Restart approvals of a service request after a resource change.
- Approval reminders: notify approvers daily for N days when no action after N days.
- Approval delegation (out-of-office delegate).

## Advanced portal settings
- Quick incident (minimal form) for technicians; include technicians as requesters.
- SLA selection for service requests: condition-based / user-selected / both with
  override rule.
- First response time set when technician adds a note and/or replies via email.
- Note defaults: visible to requester, email technician on note.
- Prompt (optionally mandatory) reason on status change (to On hold / to any).
- Disable inline (spot) edit on request details.
- Reopen rules: requester reply to on-hold request -> set status; reply to completed
  request within N days -> reopen with chosen status, else raise new request; option to
  add reply to conversation and notify technician.
- ID settings: incident prefix, service request prefix, starting number (shared sequence);
  change / project / release prefixes and sequences.
- Worklog: block worklogs on closed items; include non-operational hours; auto-start
  timer when the owner opens the request.
- Technician availability: set by technician / system / system with override.
- Directory sync behaviour on deactivated users (delete vs disable login).
- Change: disable spot edit when form rules exist; block operations on closed changes.

## Requester (self-service) portal settings
- Requester reminders on/off.
- Requesters may: close their resolved requests, see incident approvals, edit their
  requests (incidents / service requests / both), cancel requests (direct or notify
  technician), add recipients when replying (scoped to dept / site / all), raise
  requests on behalf of others (scoped), edit their profile.
- Hide default request template; show only requester's own assets when creating;
  auto-attach requester's assets for email requests.
- Show service catalog cost to requesters and/or approvers.
- Portal search scope: announcements, solutions, request templates, requests.
- Optional AI assistant as landing page.

## Notification rules
- One-time language selection to generate default notification templates, then a
  per-event matrix (request created, assigned, replied, status changed, SLA breach,
  approval required, note added, etc.) with recipient choice and editable templates
  (placeholders such as request id, subject, link).

## Additional detail (second pass)
- **Business rule editor**: name, description, site; applies to requests; execute when
  created / edited / deleted; execute during any time / within operational hours /
  outside operational hours; cascade execution toggle; enable toggle.
  Conditions: criteria builder (column, operator, value, AND/OR), custom function, or none.
  Actions: run custom actions (field update, notification, approval, timer, task,
  checklist, webhook, custom function) or abort processing. Field updates may optionally
  override values already set. Example: category = Desktop hardware AND subject contains
  "system crashed" -> set group = Hardware problems.
- **SLA editor**: name, site(s), description; criteria builder or no condition; respond
  within and resolve within (days / hours / minutes); "resolve irrespective of operational
  hours", "including holidays", "including weekends" flags; response escalation (level 1)
  and resolution escalation (levels 1-4). Escalation detail (whom to notify, before/after
  how long, reassign) was not expanded in the UI. *Unconfirmed*: modelled on the usual
  pattern of notify-users + offset + optional reassign.
- **Mail server**: built-in mailbox, or a custom server (IMAP/POP + SMTP / OAuth);
  support address, reply-back name, reply-to address; accept mail from unknown senders;
  option to disable request creation by email.
- **Email command**: when the subject contains a marker, parse `@@Field=Value@@` pairs
  from the body to set category, status, priority and so on.
- **Holiday groups**: named sets of holidays, assignable to sites (default + per site).
- **Sites**: name, region, with per-site operational hours, holidays, groups, SLAs.
- **Survey settings**: enable; email template; welcome / success / failure / thanks
  messages; send on every closure, after every N closures, or every N closures per requester.
- **Schedules**: named scheduled actions with next-run time (empty in this instance).
- **Notification rules**: NOT inspected. The page only offers a one-time, irreversible
  template-language setup, so it was left untouched. We will design our own event matrix.
