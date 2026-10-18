# Third pin-to-pin review: module screens (2026-10-18)

Read-only pass after Phase 22 over the reference's Reports module (all report folders,
the list of its 429 ready-made reports, the new-report wizard), the purchase order form
and details page, and the Assets menu. Notes are in our own words. Nothing was saved,
changed or submitted in the reference; the report wizard was closed with Cancel.

## Gaps to build

Phase 23 — reports
1. Request counters the reference reports on: times reopened, times put on hold, hours on
   hold, technician and group reassignments, number of updates, and first-call
   resolution (resolved at the first assignment without reassignment or reopening).
2. Report datasets for releases, projects (estimated against actual hours, overdue),
   time spent (worklogs by technician, request, type) and asset loans.
3. A much larger built-in library grouped in system folders the way the reference does it
   (requests, incidents, service requests, completed, pending, SLA violated, archived,
   request metrics, problems, changes, releases, survey, assets, asset loans, contracts,
   purchase, projects, time spent), with measures and groupings from the points above.

Phase 24 — costs and purchase orders
4. Technician cost per hour; each worklog gets a cost (time × rate) plus "other charges";
   requests, problems and changes show their total cost, and reports can sum it.
5. Purchase order totals as in the reference: part number and tax rate per line, discount,
   shipping cost, sales tax, additional tax and cost adjustment giving the total cost;
   shipping and billing addresses, terms, place and signing authority on the order.
6. Invoices and payments recorded against a purchase order, with the amount still owed.

Phase 25 — asset views
7. Acknowledgements: one list of every asset hand-over waiting for, accepted or refused by
   its assignee.
8. Asset allocation details: who holds which assets, by person and department.
9. Replenishment: consumables at or below their reorder level, with a way to start a
   purchase order for them.

## Status (2026-10-18)
All nine gaps above are built: 1 to 3 in Phase 23, 4 to 6 in Phase 24 and 7 to 9 in
Phase 25 (see docs/SPEC.md).

## Already matched (spot-checked)
Report types (tabular, matrix, summary), folders, drill-down, scheduled reports, purchase
approval steps, asset tree by type, loans, labels (barcode and QR), audits, groups,
consumables with reorder levels.

## Left out (separate decisions)
Scan and inventory reports (need discovery), Zia problem prediction, multiple currencies
per order, time-elapsed reports that walk every request's history across a period (the
per-request time-in-status tab stays), hard disk, RAM and OS reports.
