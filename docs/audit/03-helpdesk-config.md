# Helpdesk configuration (lookups, SLA, roles)

## Lookups (all admin-editable: name, description, optional colour, sort order)
- **Category tree**: Category > Sub category > Item. Each category may have a default
  technician. Sample categories: Desktop hardware, Firewall, General, Hardware, Internet,
  Network, Operating system, Printers, Routers, Services, Software, Switches, Telephone,
  User administration. Tree view available.
- **Status**: name, description, colour, *status type* (In progress vs Completed) and
  *stop SLA timer* flag. Samples - in progress: Open (timer running), In progress (stop),
  On hold (stop), Pending verification (running), Staging (running); completed: Resolved
  (awaiting requester confirmation), Closed, Canceled, Rejected.
- **Priority**: name, description, colour. Critical, High, Medium, Normal, Low.
- **Priority matrix**: grid of Impact (rows) x Urgency (columns) -> Priority; option to let
  requesters/technicians override the computed priority.
- **Impact**: affects business / department / group / user; high / medium / low.
- **Urgency**: urgent, high, medium, normal, low.
- **Level** (support tier): Tier 1-4.
- **Mode** (channel): e-mail, live chat, mobile app, phone call, web form.
- **Request type**: incident, service request (+ custom).
- **Task type**, **Worklog type**, **Closure code** (e.g. "moved"), **Downtime type**.

## SLA (separate lists for incidents and service requests, filterable by site)
- List columns: name, description, response time, resolution time, enabled/disabled.
- Each SLA: match criteria (field conditions, e.g. priority is High), respond-within and
  resolve-within durations (days/hours/minutes), honour operational hours / holidays
  (per site), escalation on response breach and on resolution breach (notify technicians
  at N minutes before/after breach, multiple escalation levels, reassign), enable/disable.
- Organize SLA = evaluation order (first match wins). Global switch to disable all SLA
  escalation emails. SLAs can apply to multiple sites.
- Defaults: High 1h, Medium 2h, Normal 4h, Low 8h resolution.

## Roles & permissions
- Role = named permission set with description. Permission matrix per module
  (requests, problems, changes, releases, projects, assets, CMDB, solutions, purchase,
  contracts, reports, admin areas) with view / add / edit / delete / approve / close /
  assign style rights, plus scope (all / own group / own site / assigned only).
- System roles (non-deletable): administrator, site admin (admin limited to own sites),
  guest (self-service requester), report, remote control, asset manager / auditor,
  change manager, release manager, CMDB admin / manager, maintenance manager, coordinator.
- Example config roles: announcements config, asset config, contract config, helpdesk
  config (fields, templates, SLAs, business rules, notifications, closure rules,
  preventive maintenance, auto assign, archive), project config, purchase config.
