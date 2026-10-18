# Look and feel: measurements from the reference (2026-10-18)

Read from the reference's own pages at 1440x900 (computed styles, not guesses), then applied
to our console and portal in Phase 30. Nothing was changed in the reference.

## Shell
- Module rail on the left: 72px wide, background `#262f36`, items 64-73px tall with a 20px
  icon over an 11px label in white; the current module is `#181919`. Order: Home, Requests,
  ... with "More" at the bottom opening the rest.
- Top bar: white, 48px, 1px `#e6e6e6` bottom border; instance name on the left (18px,
  `#333`); search, "+ New", recent, notifications, settings and the avatar on the right.
- Canvas `#f7f9fa`; cards white with 1px `#e6e6e6` borders and 10px corners.
- Type: Zoho Puvi with Roboto as the fallback (we use Roboto); 13px body, 12px/600 table
  heads in `#515562`, 14px labels, 18px/700 titles in `#262f36`; accent `#4588f0`.

## Lists
- The view name is the page title with a drop-down of the other views beside it; "New
  Custom View" next to it; list/template/kanban toggles on the right.
- A toolbar of small white buttons (25px, 12px text, `#ccd3de` border, 4px corners): New
  Incident, Edit, Pick Up, Close, Merge, Link Requests, Assign, Delete; the page count and
  arrows on the right.
- Table: head `#f7f9fa`, 39px; rows 48px, 13px `#333`, 12px/10px padding, 1px `#e6e6e6`
  dividers; status as a 9px dot (green `#00c655` for Open) before the name.

## Record pages
- A grouped action bar (Edit, Close, Cancel, Pick up, Assign, Print; "Actions" on the
  right): white 32px buttons, 13px/600, `#ccd3de` border, 4px corners on the group's ends.
- Title "#33 Subject" with the request icon, a meta line (type, priority, requester, date).
- Tabs 14px/600, the current one blue with a bottom border; a "Properties" panel on the
  right listing label/value rows and an "Associations" section.

## Forms
- Labels to the left of their controls (182px, 14px `#515562`), controls 30px tall with a
  `#ccd3de` 1px border and 4px corners, two columns of fields; section headings such as
  "Requester Details"; the description in a rich text editor.

## Setup
- Home: a search box, then every group in a four-column grid with an icon, its title and the
  pages listed inline.
- Pages: the full tree in a left panel, the page on the right.

## Applied in Phase 30
Design tokens (`sd-*` colours, 15px root so Tailwind's text-sm is 13px, Roboto), the rail
and top bar, the shared kit (buttons, inputs, tables, badges, cards, side-label forms), the
request list's view selector, the request form's side labels, the Setup home grid and left
tree, and the portal bar. Not changed: the rich text editor (we keep plain text), the
list/template/kanban toggle icons (ours are labelled buttons) and the login page.
