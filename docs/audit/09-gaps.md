# Remaining feature gaps (Phase 7 design notes, 2026-10-17)

The reference portal could not be opened again, so these features are designed from the
first-pass notes (`02-setup-tree.md`, `04-automation-and-settings.md`,
`05-other-modules.md`, `06-service-catalog.md`). Details the first pass did not record are
our own choices and are listed in `docs/SPEC.md`.

## What the first pass recorded
- Reply templates (canned responses) and resolution templates under templates and forms.
- Form rules for incident and service request templates: conditions on field values that
  show, hide, make required or optional, set values, or clear options.
- Additional (custom) fields for requests and many other records.
- Email commands: when the subject carries a marker, `@@Field=Value@@` pairs in the body set
  fields such as category, status and priority.
- Knowledge base articles move through approval; edits of published articles are reviewed.

## Our design
- Reply and resolution templates with the same placeholders as notification emails, shown
  to everyone or to chosen technician groups; they only fill the text box.
- Solution revisions: an edit to a published article is a pending revision, so the published
  text stays live until the revision is approved; every approved state is a version.
- Custom fields for requests with stable keys and option keys, enforced by the request
  service on every path, and portal visibility per field.
- Form rules evaluated in the browser as people type and again on the server on submit.
- Email commands, off by default and limited to technicians, applied through the request
  service with the sender's permissions.
