# Eighth pin-to-pin review: the records' fields (2026-10-18)

With write access, every "new record" form of the reference was opened and its fields listed
(labels read from the page, not guessed), then compared with our Prisma models and forms.
Nothing was saved in the reference.

## Reference forms, field by field
- **Problem**: reported by, impact, urgency, priority, site, group, technician, status,
  category/sub category/item, due by date, closed date, services affected, assets involved,
  CIs involved, title, description, attachments.
- **Change**: change requester, change type, retrospective, impact, urgency, priority,
  change risk, site, group, change owner, change manager, stage, status, status comment,
  category/sub category/item, scheduled start/end, services affected, assets involved,
  reason for change, title, description, attachments; roles: change approver, reviewer,
  UAT owner, line manager, implementer.
- **Release**: release requester, type, impact, urgency, stage, status, status comment,
  site, group, release engineer, release manager, priority, risk, category/sub category/
  item, scheduled start/end, services affected, assets involved, CIs involved, reason for
  change, title, description, attachments; roles: development head, QA manager, UAT owner,
  release reviewer.
- **Project**: title, priority, project code, project requester, department, status,
  project type, owner, site, estimated hours, estimated cost, % completed, actual hours,
  actual cost, schedule start, actual start, projected end, schedule end, actual end,
  description, attachments.
- **Purchase order**: PO #, name, required by, site, currency, item-level cost center and
  GL code, category, product type, products (lines), sub total, discount, total (net),
  shipping cost, sales tax, additional tax, cost adjustment, total cost, created date,
  requested by, owner, cost center, GL code, remarks, terms, attachments, place, signing
  authority.
- **Contract**: name, vendor, contract term (definite/indefinite), parent contract, cost,
  currency and exchange rate, owner, type, active period, sites, comments, support details,
  assets, software licences, attachments; expiry notification (users and emails to notify,
  notify N days before); create a request N days before expiry; auto-renewal with a
  prolongation period.
- **Solution**: title, content, topic, review date, expiry date, keywords, internal comments,
  attachments, technician groups, publish in self-service portal, user groups.
- **Consumable**: product, track consumables (with or without batch/lot details), quantity,
  purchase cost, vendor, barcode/QR code, location, site, comments.
- **Requester**: display name, first name, last name, employee ID, description, email,
  phone, mobile, site, department, job title, reporting manager, enable self-service login,
  view permissions (own requests, or also direct reportees' requests), VIP user,
  organization roles.
- **Technician**: the same plus SMS mail ID, cost per hour, sites association, groups
  association, enable login.

## Gaps to build (schema in Phase 31, built in Phase 32)
1. Assets involved on problems, changes and releases (CIs involved already exist on
   problems and changes; add them to releases).
2. Releases: type, impact, urgency, category/sub category/item, reason for change.
3. Changes: a "change approver" role next to the CAB.
4. Projects: % completed, projected end, and actual hours and cost shown from time entries.
5. Purchase orders: an owner, a currency per order, and cost center / GL code per line.
6. Contracts: emails to notify, "create a request N days before expiry", auto-renewal with
   a prolongation period, software licences under a contract.
7. People: first and last name, description, VIP, "see direct reportees' requests" for
   requesters, SMS mail address for technicians.
8. Solutions: internal comments and user groups (which requesters may read an article).
9. Consumables: batch/lot tracking, barcode, location.

## Already matched
Everything else on these forms: services affected, scheduled dates, roles, stages and
statuses with comments, retrospective changes, closure codes, cost centers and GL codes,
tax and shipping on orders, contract terms, parents and sites, reporting managers, employee
IDs, cost per hour, keywords, review and expiry dates, technician-group sharing.

## Left out (separate decisions)
Rich-text content (we keep plain text), the asset "new" dialog of the reference (its product
type picker was not opened in this pass), software licence keys beyond a single key.

## Status (2026-10-19)
All nine gaps are built: services, forms, record pages and tests (Phase 32 in
docs/SPEC.md). Two small departures from the reference: "assets involved" and "CIs
involved" are multi-selects with up to a thousand entries plus a link-by-tag form on the
record, not a search dialog; and the projects' actual hours and cost come from time
entries logged on the project, as the reference computes them.
