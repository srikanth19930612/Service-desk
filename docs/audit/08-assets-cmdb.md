# Assets and CMDB (Stage 5 design notes, 2026-10-17)

The reference portal could not be opened again for this stage (the browser session had
ended), so the asset and CMDB screens were **not re-inspected**. The design below comes
from the first-pass notes in `05-other-modules.md` (asset tree, list columns, states,
import, assignment, loans, acknowledgements, CMDB types and relationship map) and from
common IT asset management practice. Details the first pass did not record are our own
choices and are marked as such in `docs/SPEC.md`.

## What the first pass recorded
- Asset tree by kind: IT hardware (computers, printers, network gear, mobile devices),
  non-IT, components, consumables, software and licences.
- List columns: name, user, department, "associated to", product, product type, state,
  asset tag.
- States: in store, in use, in repair, expired, disposed.
- Features: CSV import, assignment to users and departments, loans, barcodes / QR,
  replenishment, user acknowledgements, audits, asset groups, depreciation, discovery.
- CMDB: CI types, relationships, a visual relationship map, impact analysis.

## Our design
- Lookups: product types (IT, non-IT, component), products, vendors, asset states with
  built-in keys so they can be renamed.
- Assets with unique auto-numbered tags, assignment rules in one service (assigning puts an
  asset in use, returning puts it back in store, disposed assets cannot be assigned), loans
  with due dates, field history, straight-line book value, user acknowledgement in the
  portal, CSV import with a preview.
- Software, licences (keys masked, never in history or exports), allocations, installations,
  and a compliance view.
- CMDB: CI type tree, relationship types with an inverse name and an impact direction,
  CIs optionally tied to one asset, a neighbourhood map and impact analysis.
- Links: requests to assets, problems and changes to CIs, with the impacted CIs shown to
  the CAB.
- Not in this stage: discovery and scanning, physical audits, consumables and replenishment,
  asset groups, purchase orders, depreciation other than straight line, expiry reminders,
  QR labels.
