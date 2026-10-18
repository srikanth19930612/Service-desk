# Fourth pin-to-pin review: projects, contracts, CMDB (2026-10-18)

Read-only pass after Phase 25 over the reference's project list and project details,
contract details and the CMDB list. Notes are in our own words. Nothing was saved, changed
or submitted in the reference.

## Gaps to build (Phase 26)
1. Project details the reference keeps that we do not: priority, project code, project
   requester, estimated cost (actual cost is the cost of logged time), department and
   site, actual start and actual end (filled in when the project starts and finishes).
2. Project list showing milestone and task progress ("3/5 milestones, 7/14 tasks") and
   how many days a late project is behind.
3. Project associations: link requests and changes to a project, shown on a tab and on
   the linked record.
4. Contracts: an indefinite term (no end date), a parent contract with its child contracts
   shown as a relationship, the sites a contract covers, and support details.

## Status (2026-10-18)
All four gaps above are built in Phase 26 (see docs/SPEC.md).

## Already matched (spot-checked)
Project milestones, tasks, members, Gantt plan, notes (feeds), time spent, templates;
contract renewals, associated assets, reminders, owner, vendor, type and cost; CMDB CI
types tree, relationships and impact.

## Left out (separate decisions)
CI states as an editable list (ours are fixed: planned, active, in maintenance, retired),
project import from CSV, project-level "projected end" forecasting.
