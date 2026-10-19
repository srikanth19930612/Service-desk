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

## Applied in Phase 31: screen archetypes

The second pass stopped restyling pages one by one and gave the console four screen
shapes, all in `src/components/screens.tsx`, then moved every page onto one of them:

- `ListScreen` — the white page panel. Row one: the view name as the title with a
  drop-down of the other views (`ViewSelector`), the record count beside it, and the
  layout toggles, Columns, Save this view, Export and New on the right. Row two: the
  Filter button (`FilterPanel`, open when a filter is applied), the actions on selected
  rows, and the page range with previous/next (`Paging`). Rows fill the panel
  (`Table flush`). Used by requests, problems, changes, releases, solutions, CMDB,
  projects, purchase orders, contracts and preventive maintenance.
- `RecordScreen` — a white action bar (back control, Edit, Pick up, Print, Move to
  trash, module actions), then the module icon, the grey reference, the title with its
  status and other badges, a one-line meta line, tabs, and the properties column on the
  right where the module has one. Used by problems, changes, releases, projects, assets,
  CIs, contracts, purchase orders and solutions; the request page already had this shape.
- `FormScreen` + `FormFooter` — a header bar with the title and Cancel, side-labelled
  fields, and a sticky footer with the submit button and Cancel. Used by the new and
  edit request forms.
- `PageHeader` — every other page's header is now the same white bar across the top of
  the content, with the "← Back" link folded into it as a back control (82 pages).

Update (2026-10-19): every module's new and edit form now sits on `FormScreen` with the
footer, in two side-labelled columns under section headings. Still different from the
reference: the asset list keeps its tree layout beside the rows, and setup pages keep
cards on the canvas under the header bar.

## Applied in Phase 36: the reference's screens, piece by piece

The third pass put our screens beside the reference's, measured each piece and rebuilt the
shared kit to match. Then every module moved onto it. The kit lives in
`src/components/screens.tsx` (safe in server pages), `screens-client.tsx`, `tree-panel.tsx`
and `home-tabs.tsx`. The small class strings (`listToolButton`, `groupItem`, `menuItem`,
`rowTitleLink`, `rowIconLink`) live in `ui.tsx`.

### Tokens
- New colours, each with a dark value:
  - `sd-bubble`, `sd-stage` and `sd-panel` (#f5f5f5): conversation bubbles, the current stage and tree panels.
  - `sd-ref` (#767676): record numbers.
  - `sd-label` (#666): 12px labels and breadcrumbs.
- `rounded-lg` is now 10px.
- Side-labelled forms use 12rem labels at 14px/400.
- An empty select reads as a placeholder.
- Every measured size is written in rem against the 15px root (12px is `0.8rem`, 13px
  `0.8667rem`, 14px `0.9333rem`, a 25px control `1.6667rem`), so the Text size preference still
  scales the whole console. Only the 72px rail, hairlines, small dots and wide table minimums
  stay in pixels. e2e/phase19.spec.ts checks that a real text size grows.
- Badges come in three shapes:
  - a dot (the default);
  - a small square (priorities, types);
  - a filled flag (statuses in the Properties panel).

### Lists
- **Title row.**
  - The view name sits at 16px/400 and opens the drop-down of views (`ViewSelector`).
  - Saved views and "Save this view" are inside that drop-down.
  - The record count is gone; the page range in the toolbar gives it.
  - Tree pages add a small breadcrumb above the title.
- **Filters and search.**
  - Filters are an icon beside the title (`FilterPanel`), with a dot while a filter is on.
  - Search is a magnifier that opens a small box (`ToolbarSearch`). It keeps the other list parameters.
- **Toolbar (`ListToolbar`).**
  - 25px white buttons with 12px text.
  - On requests, from the left: Columns, search, the split New button, then Edit, Pick up, Close, Merge, Link, Assign and Delete. Paging, Export and Rows per page sit on the right.
  - The split New button (`NewSplitButton`) has a caret that lists the module's templates.
  - The request buttons stay enabled with nothing ticked, and say "Select at least one request." instead.
- **Bulk actions.**
  - Problems, changes and releases gain bulk Delete, Pick up and Assign (`BulkForm`).
  - Each record is checked with the same permissions as the single-record action.
  - Assets keep their bulk form behind an "Actions" button.
- **Rows.**
  - The module's hexagon icon (`ModuleIcon`), the grey reference, and a dark 14px title that turns blue on hover.
  - Under them, a 12px line of "Label : value" pairs (`RecordCell`).
  - Row icons (edit, reply, note, quick view) at 16px.
  - Tasks show as a ring with the percent and done/total (`TaskRing`).
  - Priority is a small square, not a stripe.
  - Technicians carry a presence dot; VIP requesters carry a shield.

### Record pages
- **Action bar.**
  - It sits on the grey canvas, with no white bar.
  - On the left: a back arrow and the joined action group (`ActionGroup`), with 26px items such as Edit, Close, Pick up, Assign and Print.
  - On the right: the "Actions" menu (`ActionsMenu`) for the less frequent actions.
    - Its entries are grouped, with Notify and Custom headings.
    - Small forms open in place inside the menu (`MenuDisclosure`).
  - Then previous/next arrows (`PrevNext`), which follow the list order.
- **The record card.**
  - One white card with 10px corners.
  - At the top: the 40px module icon, the grey reference and the 20px title.
  - A 12px meta line: template chip, priority, "Requested by" in indigo, the date.
  - Then the tabs.
- **Properties panel (`PropertiesPanel`).**
  - Label/value rows in sections that collapse, with small count boxes.
  - An Associations section whose counts link to their tab (`AssocCount`).
  - On requests, the Associations rows have small "Attach" popovers instead.
  - The request's Status, Priority, Technician and Group read as values. "Update" appears only once one of them changes.
- **Status band (`StatusBand`)**, on problems, changes and releases: the status first, then the moves open from it.
- **Stage navigator (`StageNav`)**, on changes and releases.
  - It sits in a left column of the card: the stages with done, current and to-come dots, then the sections with icons.
  - The heading names the current stage.
- **Details tabs** list fields as two columns of label/value rows under small headings (`DetailSection`, `DetailRow`).
- **Request conversations.**
  - A filter for emails and notes.
  - Bubbles on a timeline with round icons.
  - The composer opens only from "Reply all", "Add note" or a message's own reply and note links.

### Forms
- `FormScreen` puts a back arrow before a 16px title.
- The "Select template" picker sits at the right of the header. Choosing a template reloads the form straight away.
- The template pills, the inline template cards and "Use template" are gone. Their notes show as a hint under the header.
- The request form follows the reference's blocks:
  1. the request fields;
  2. "Requester details";
  3. site, group, technician and category;
  4. subject and description.
- Placeholders read "— Select … —".

### Tree screens
- Assets, CMDB and Setup pages use `TreeScreen`.
- On the left, a 250px grey panel (`TreePanel`) with collapsible nodes, counts and a search. The list or page is on the right.
- On phones the tree folds into a drop-down above the content.

### Top bar and home
- Search, New and Setup are 32px icon buttons, and search opens a box.
- The Setup gear is the only "Admin" link; the rail's Admin entry is gone.
- The home pages share one row of tabs (`HomeTabs`): Dashboard, Scheduler, Tech Availability Chart, Tasks, Reminders and Announcements.
- The dashboard:
  - Its title row has a joined Site / Group filter that applies itself, a Customise icon and "+ New".
  - The four reference charts come first: by technician, by mode, received, and SLA by technician.
- Reminders and Announcements are lists.

### Setup
- **Setup home:** a centred search, then the groups in a grid, each with a 40px icon, an indigo title and its pages inline.
- **Setup pages:**
  - The tree is on the left, with the current group open.
  - Above the page: a breadcrumb, a search and a strip of the group's pages.
  - Lookup lists have a small toolbar with the New button and the page range.

### For the browser tests
- Menus are `<details>` elements, marked so tests can find them:
  - `data-menu`: `views`, `actions`, `bulk`, `new-templates`.
  - Actions entries, `data-item`: `reminder`, `share`, `followers`, `send-back` and others.
  - The request's association popovers, `data-assoc`: `link`, `releases`, `contracts`.
- `e2e/helpers.ts` has helpers for these:
  - `openDetails`, `openActions` and `openMenuItem` open a menu only when it is closed, because a menu can stay open across a server action or a redirect.
  - `pickTemplate` and `pickAndWait` repeat a pick in a select that submits itself, because a pick made before the page hydrates sends nothing.

### Not done, and why
- **Request list:**
  - Bold unread rows: they need a new field and a migration.
  - The "Last 30 days" button: it needs a new list parameter and adds little.
- **Record tabs:** no "…" overflow. It would hide Time in status, which the tests use, so every tab stays visible.
- **Problems:**
  - No Approvals or Announcements tabs, because nothing backs them.
  - No Conversations tab, because Notes covers it.
  - Requests, Assets and CIs stay separate tabs. Their counts go in the Properties panel instead.
- **Conversations:** no "Auto notifications" filter. System notifications are not stored per request.
- **Icons with no setting behind them:** the record settings gear, the list table-settings icon, and the dashboard's full-screen and settings icons.
- **Asset tree:** no nested product types. A product type has no parent.
- **Left out by the deep review:**
  - CMDB business views and baselines.
  - Scan now, remote control, the scan rows and tab.
  - Zia and the rich-text editor.
- **Rail:** no hamburger or collapse, because nothing sits behind it.
- **Changes and releases:**
  - No bulk Close. Closing runs stage, task and CAB checks on each record.
  - No Print, because there is no print page for them.
  - No filter funnel on their lists, because they have no filters besides search.
- **Dashboard:** the counters stay a widget under the charts, not a "My Summary" drawer.
- **Activities:** no view drop-down. The page is restyled and keeps its title and "All open tasks".
- **Our button names stay:** we do not use the reference's wording ("New Incident", "Pickup").
- **Request aside:**
  - The Requester card moves to Details. "Previous requests" stays in the aside.
  - The problem, change, project and asset cards stay on Details. Only linked requests, releases and contracts become aside rows.
- **Tree panels:** no "Expand" link.
- **Record numbers:** #767676, not the reference's #888, which fails the contrast check on white.
