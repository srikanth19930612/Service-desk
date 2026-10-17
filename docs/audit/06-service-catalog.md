# Service catalog and service request templates (second pass, 2026-10-17)

Read-only review; nothing was saved.

## Service categories
- Admin page lists categories (name, description, status). Opening one shows three tabs:
  sub categories ("Service Categories"), its **service templates**, and incident templates.
- Example: an onboarding category holds four service templates (cab allotment, background
  verification, onboarding preliminary, new employee onboarding).

## Service request template editor
Confirmed tabs: Technician view (form layout), Resource info, Approvals, Tasks, Checklists,
Form rules (plus an overflow menu, assumed to hold the requester view).
- **Form layout**: sections of fields dragged from an "available fields" palette (standard
  and custom fields); workflow / life cycle link; template name and comments.
- **Cost details**: service cost (currency) and cost comments.
- **Visibility**: associate technician groups with the template; "show to requester" flag.
- **Tasks**: trigger tasks on creation of the service request, on approval, or manually;
  task list with add, quick add, organise and delete.
- **Resource info, Approvals, Checklists**: tabs exist, but their content did not load
  during the audit. *Unconfirmed*, so we follow the usual pattern: resource questions
  (text, multi-line, choice, checkbox, date) shown to the requester; approval stages whose
  approvers can be the reporting manager, the department head or named users, with
  auto-approval rules.

## Our design (Stage 2)
- Service categories with an icon and description; service request templates belong to one.
- Template "questions" (resource info): text, paragraph, single choice, multiple choice,
  date, number, yes/no; required flag; answers stored on the request and shown to
  technicians.
- Template approvals: up to three stages; each stage lists approver rules: requester's
  manager, department head, or specific users. Started automatically when the request
  is created.
- Template tasks: created on submission or on approval.
- Visibility: everyone, or only listed user groups / sites / departments.
- Optional cost shown to requesters and approvers.
