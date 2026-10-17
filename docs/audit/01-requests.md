# Requests (Incidents + Service Requests)

## List view
- Saved views (dropdown): my overdue, my pending, my pending requests or tasks, my due today,
  my on hold, open, overdue, pending, approved by me, created today, due today, followed by me,
  from maintenance (scheduled), on hold, pending approval, raised by my direct reportees,
  rejected by me, unassigned, updated by me. Shared: requests shared with me / pending shared
  with me. Type filter: incidents / service / both. Trash (soft-deleted) and Archive.
- Time-range filter (e.g. last 30 days), advanced filter builder, column chooser,
  list / split / card display modes, pagination with page size, export.
- Bulk toolbar: New, Edit, Pick up (self-assign), Close, Merge, Link requests, Assign, Delete.
- Row quick actions: edit, reply (conversation), notes, quick view.
- Default columns: ID, Subject, Requester, Technician, Group, Status, Due by, Created date.

## Create / edit form
- Template selector (default request template, plus service catalog templates).
- Fields: Request type, Status, Mode (channel: email/phone/web...), Level (tier),
  Impact, Impact details, Urgency, Priority (priority matrix from impact x urgency),
  Requester (lookup, with requester details card), Assets (multi), Site, Group, Technician
  (filtered by group), Category > Sub category > Item (3-level cascade), Subject,
  Description (rich text), Emails to notify (CC), Attachments (drag and drop), Resolution.
- Actions: Add, Reset, Cancel. Forms are template-driven: field layout, mandatory fields
  and defaults vary by template.

## Detail page
- Header: #ID, subject, type badge (incident/service), priority, requester + created time.
- Top actions: Edit, Close, Cancel, Pick up, Assign, Print, Reply / Reply all / Forward.
- Actions menu: add note, add task, add task from template, add reminder, add worklog,
  share (with other users/groups), follow / manage followers, merge, duplicate, delete,
  convert incident <-> service request, create service request, approve,
  submit for approval, notify (make announcement, email technician, SMS technician).
- Tabs:
  - Conversations: emails in/out, auto notifications, notes (public/private), description;
    filter by type.
  - Details: all fields incl. category, impact, urgency, priority, level, mode, SLA,
    department, site, group, technician, response/resolution due, responded time,
    completed time, created by; "hide empty fields" toggle; Resolution section
    (text + attachments, "add to knowledge base").
  - Approvals: multi-stage approvals, approver comments, submit for approval.
  - Tasks: quick add, edit, organize, delete, close, trigger, pick up, assign owner,
    task dependencies, progress.
  - History: full audit trail (time, operation, old -> new values, performed by user/system).
  - More (overflow tabs): *unconfirmed* — the overflow menu did not open during the audit;
    expected worklogs / time spent, checklists, survey.
- Side panel properties: ID, status, life cycle (status flow), workflow, priority,
  technician, group & site, task / checklist / reminder counters, approval status,
  attachments, Due by (with "delayed by Xh Ym" indicator), worklog timer (start/stop).
- Associations: linked requests (link/detach), associated problem, changes caused by
  request, change that initiated request, associated project, releases caused by /
  initiating release, invoked contracts.
- Requester panel: contact info, assets owned, previous requests, remote connection.
