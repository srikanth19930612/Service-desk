# Problems, changes and releases (second pass, 2026-10-17)

Read-only review; nothing was saved, toggled or submitted.

## Problems
- Record: PB-n, title, description, reported by, impact, urgency, priority, site, group,
  technician, status, category > subcategory > item, due date, closed date, services
  affected, assets / CIs involved, attachments, template, a "known error" flag.
- Tabs: details, analysis (impact details, root cause, symptoms), solution (workaround,
  resolution), tasks, reminders, approvals, worklogs, conversations, associations.
- Associations: incidents linked to the problem, changes linked to the problem, releases
  caused by or initiating the problem.
- Admin: problem closure codes; problem templates; problem workflows (visual designer).

## Changes
- List: CH-n, title, priority, change type, template, workflow, status and stage, task
  progress. Views: all, approved. Bulk: delete, pick up, close, assign.
- The record moves through **stages**, each with its own **statuses**. The sample data
  uses eight stages: submission, planning, CAB evaluation, implementation, UAT, release,
  review, close. Each stage page has its own details text, tasks, approvals and status
  comments.
  - Submission statuses: requested, accepted, rejected, requested for information,
    submitted for authorisation.
  - Planning: planning in progress, submitted for review, approved, rejected, requested
    for information. Planning holds impact details, rollout plan, backout plan and a
    checklist, plus the schedule (scheduled start / end, downtime).
  - CAB evaluation: approval pending, approved, rejected.
  - Implementation: in progress, on hold, completed, backed out, requested for
    information.
  - UAT: in progress, on hold, pending acceptance, accepted, rejected.
  - Release: in progress, completed, failed, cancelled.
  - Review: in progress, completed, failed.
  - Close: in progress, completed, cancelled.
  - Each status names the roles that are notified when a change enters it.
- Fields: requester, change type, impact, urgency, priority, change risk, site, group,
  category tree, scheduled start / end, services affected, assets, reason for change,
  retrospective flag, implementation status, budget, description, attachments.
- **Roles** on a change: requester, owner, manager, approver, CAB, implementer, reviewer,
  line manager, UAT owner.
- Associations: linked changes, requests that started the change, requests caused by the
  change, problems, projects, releases.
- Admin lists: change types (name, description, colour: e.g. standard, minor, major,
  emergency), CABs (named boards of members), change risk (low / medium / high),
  reasons for change, closure codes, stages and statuses, change roles.
- **Workflows**: named, typed "general" or "emergency", and either show every stage or
  only the stages included in the workflow. A standard (pre-approved) workflow can leave
  out CAB evaluation.
- **Conflict detection**: freeze windows (name, which changes they apply to, a recurrence
  such as every Saturday, a span) and maintenance windows. A change scheduled inside a
  freeze window is flagged.

## Releases
- Same stage-and-status engine as changes, with nine stages: submission, planning,
  development, testing, UAT, deployment, training, review, closure.
- Release roles: requester, manager, engineer, reviewer, UAT owner, development head, QA
  manager. Admin: closure codes, stages and statuses, roles, templates.

## Our design (Stage 4)
- Problems with analysis and solution sections, a known-error flag, links to incidents
  and changes, notes, tasks and history. A known error's workaround is visible from the
  linked incidents.
- One stage engine shared by changes and releases: fixed stage keys per module,
  admin-editable statuses per stage (with notified roles), workflows that pick which
  stages a record goes through.
- Changes: types, risk, reasons, roles as named people, CABs with members, CAB approval
  gating the move past CAB evaluation, plans, schedule, freeze and maintenance windows
  with conflict warnings, links to requests, problems and releases.
- Releases: the same engine with their own stages, roles and closure codes, linked to
  changes.
- Not in this stage: the visual workflow designer (a stage checklist instead), templates
  for problems / changes / releases, custom fields, projects.
