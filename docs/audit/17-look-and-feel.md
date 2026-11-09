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

## Applied in Phase 37: the requester portal

The reference does not give requesters a separate site: they get the console's own frame with
fewer modules. We measured the reference's requester pages (2026-10-20) and moved the portal
onto the Phase 36 kit. Who sees what did not change: requesters still see only their own
requests (plus those shared with them, and their department's when that is switched on),
the templates they may use, public conversation entries and requester actions.

### Shell
- `PortalShell` (`src/components/portal-shell.tsx`) replaces the centred top menu. The
  console's frame moved unchanged into `ConsoleShell`; the `(console)` layout still sends
  everyone who is not a technician to `/portal` before rendering it.
- **Rail** (nav "Modules"), from Setup > Portal settings:
  - Home, current only on `/portal` itself.
  - Requests, Catalog (also current on `/portal/new/…`), Solutions (also needs the knowledge
    base switch), Assets and Approvals.
  - Approvals shows when its tab is on or whenever something waits on the person. Its icon
    then carries an amber count (99+ at most), and the link's name gains ", N waiting".
  - More holds Announcements, Reminders (also needs the reminders switch) and the extra links.
    There is no Notifications entry: the bell is the way in. (Changed after the Studio
    redesign at the owner's request: these now follow Approvals in the one tab row, and the
    portal has no More menu.)
  - Only the main list scrolls when the rail is too short (or the phone strip too narrow); More
    sits outside that scrolling box, so its menu opens beside it instead of being clipped.
    This also fixed the console's More menu, which was clipped since Phase 36.
  - The Setup page's tab names now match the rail, with a hint saying where each tab goes.
- **Top bar:** "SVNT Help Center" on the left; on the right the search icon (to
  `/portal/search`, "/" still jumps to it), the bell (to `/portal/notifications`) and the
  account menu. Technicians find "Technician console" in that menu. Requesters get no New,
  Recent, Team or Setup.
- `/approvals` and `/account` have their own layouts: the console frame for technicians, the
  portal frame for everyone else. The URLs did not move.
- The content area is full width with the console's padding; the announcement banner and the
  optional footer stay.

### Home
- **Hero:** a light grey gradient (`sd-hero-from` to `sd-hero-to`, dark values included) with
  a soft inset shadow, and our own line drawing of a desk on the left from the `lg` width.
  ManageEngine's photo is not copied.
  - "Hello, {first name} 👋" at 24px/400, then the welcome text at 32px/900. The default
    welcome text is now "How can we help you?".
  - The search sits in a 6px grey frame (`sd-hero-frame`). Its placeholder names what portal
    search looks in, from the settings.
- **Tiles:** up to three, white text on fixed colours, 10px corners and the
  `sd-tile-shadow` shadow. Hover darkens them (a lighter tile would drop the white text under
  4.5:1) and the focus ring is the dark title colour, which stays visible on the light hero:
  - "Something not working?" / "Report an issue" (the default incident template);
  - "Need something new?" / "Service request" (the catalog);
  - "Need quick answers?" / "Knowledge base" (solutions).
- **Widgets:** three white cards in a row, each with a 64px title row and a body that scrolls
  inside 18rem. Each shows only with its tab.
  - My summary: a "Requests" band with Pending, On hold and Completed, then Awaiting update
    and To confirm. People who approve, or ever have, also get an "Approvals" band with
    "Waiting for you".
  - Announcements: the title and the date of each running announcement.
  - My assets: an icon from the product type, the name, the product, the serial number and a
    "Report an issue" pill.
- Every summary number links to the requests list with the same filter. `SUMMARY_FILTERS` and
  `ownTabWhere` in `src/lib/portal.ts` build both the count and the list, so the number is the
  list's total.

### Catalog
- A tree page (`TreeScreen`, `TreePanel` "Service categories") with:
  - All services;
  - Report a problem, for incident templates without a category;
  - the categories in their sort order;
  - Other requests, for the rest without a category.
- The tree is built from the templates the requester may use, so it never offers an empty
  category.
- Each category has an icon, chosen in Setup (a new Icon field on service categories, 24
  icons), in the grey 16px style of the console trees.
- The list beside it: incident or service icon, the template name as the only link, a
  "Category" and "Cost" meta line, and two lines of description. A chosen category's own
  description from Setup sits above its services.

### Requests
- The list is a `ListScreen`:
  - the views: My open, My closed, My department's (when switched on) and Shared with me;
  - search on the subject or the number;
  - a chip for the summary filter, with a link to clear it;
  - the split "Raise a request" button, whose caret lists the requester's templates;
  - a flush table of ID, Subject, Requester (department and shared views only), Technician,
    Status and Created.

### Record
- **Request page** (`RecordScreen`):
  - A back arrow, then an action group with only what the requester may do: Edit, Cancel
    (or Ask to cancel) and Reopen. Each opens a small form below it. There is no Close item:
    the fix is confirmed in the band.
  - Reminders sit under Actions, when they are switched on.
  - The title row: the large module icon, the reference, the subject, a "Waiting for
    approval" badge, the template chip, "Raised on" and "Handled by".
  - The band holds the "has been received" note, the department note, and for a resolved
    request a green band in the status band's shape ("We think this is fixed.", the
    resolution, "Yes, it is fixed"). Its last line says a reply reopens the request only when
    it would (the reopen rule); otherwise it suggests a new request, as the reply box does. A
    completed request otherwise shows its resolution.
  - The Properties panel is read-only: Request ID (with a copy button), Status, Request type,
    Technician, Requester (department view only), Raised on, Last updated, Approval status
    and Attachments. Nothing internal is shown.
  - Conversations: the composer above the console's timeline (`ConversationTimeline`,
    `TimelineEntry`), with public entries only. The composer's label says whether a reply
    reopens a completed request (`reopensOnReply`, the rule the reply itself follows).
  - An Approvals tab (stage, approver, decision) when the request has approval stages.
- **Articles and announcements** are record cards too. Announcements share one view between
  the console and the portal, with a pink announcement icon. On an article, "Was this
  helpful?" keeps the answer given pressed, with a tick, bold text and an accent bar, so it
  does not rely on colour (the dark theme repaints the white buttons). "N of M found it
  helpful" sits beside the buttons and follows each vote; the vote returns the new totals, so
  the page is not reloaded (which would count another view).

### Forms
- The new request form is a `FormScreen`:
  - a back arrow to the catalog and "Select template" at the top right;
  - the template's description, approval note and cost as the hint under the header;
  - side-labelled fields, with "Requester details" when the requester may raise for others;
  - the article suggestions lined up with the fields;
  - a sticky footer with "Submit request" and Cancel.
- **Report an issue** from My assets opens the default incident template with `?asset=`.
  - The page checks that the asset is the requester's and not deleted.
  - It shows "Asset : name (tag)" and fills the subject "Problem with {name}".
  - On submit the asset is checked again, then linked to the new request.
  - Anyone else's asset, or an unknown id, is ignored.

### Lists
- **Solutions:** 25 per page, with Topic and Updated in the meta line. An empty search
  suggests raising a request.
- **Announcements:** Title, Type, Starts and Ends.
- **My assets:**
  - Receipts waiting for an answer sit in a band above the table.
  - The table has a Receipt column and the "Report an issue" pill.
- **Notifications** (console and portal): the toolbar holds "Mark all as read", "Delete all
  read" and "Do not disturb".
- **Reminders:** Summary, Date, Request and Remove.
- **Search:**
  - a section per area with its count;
  - a view list to narrow it to one area (`?in=`);
  - the toolbar search "Search the help center".
- **My approvals:** one card per decision, with a line of facts under the title.

### For the browser tests
- **Rail:** `getByRole("navigation", { name: "Modules" })`. While something waits, the
  Approvals link's name is "Approvals, N waiting": match `/^Approvals/`, and scope it to the
  rail, because the request page's "Approvals" tab matches it too.
- **Request page:**
  - The actions are `getByRole("group", { name: "Record actions" })`, with the summaries
    "Edit", "Cancel" (or "Ask to cancel") and "Reopen"; match them with `exact: true`.
  - Their fields are `#edit-subject`, `#edit-description`, `#cancel-note` and `#reopen-body`.
  - Reminders: `openMenuItem(page, "reminder")`.
  - A check that something is absent targets these elements (the group, or
    `details[data-item="reminder"]`), not a text, so it cannot pass on a page that never had
    it.
- **Hidden DOM:** a closed `<details>` keeps its popover in the page. `getByRole` skips it,
  but `getByText` and `getByLabel` still find it. So a text a spec expects once must not
  repeat inside a closed popover. The subject (the h1), the status (the Properties panel)
  and the reminder fields each appear once on the request page.
- **Home:**
  - The regions are "My summary", "Announcements" and "My assets", each named by its h2.
  - The hero search is `getByRole("search", { name: "Portal search" })`, with the input
    "Search the help center".
  - Tiles are named by their question first: `/^Something not working/`.
  - Asset pills are named "Report an issue with {asset name}".
- **Names used more than once:**
  - "Home" on the catalog (rail and breadcrumb): scope to the nav "Breadcrumb".
  - "Announcements" while a banner is live (the banner and the home widget).
  - "Search": the top-bar magnifier and the hero's button carry exactly that name, and a
    list's search icon starts with it ("Search services"). Fill the field and press Enter
    instead of clicking a button by that name.
  - "Technician console" sits in the closed account menu: click "Account menu" first.
  - Tree pages render a phone copy of the tree: take the desktop link with `.last()`.
- **Search areas:** `/portal/search?in=requests|solutions|templates|announcements`, with the
  headings "Requests (n)", "Announcements (n)", "Solutions (n)" and "Request templates (n)".

### Not done, and why
- **Deliberate rules:**
  - The portal's Approvals badge, and the rule that shows Approvals with its tab off, count
    CAB votes as well as request approvals. A requester who sits on a CAB reaches the
    decision without the tab.
  - "To confirm" (resolved, waiting for the requester) replaces the reference's "Pending
    Clarification", which has no matching state here. It is a substitution, not parity.
  - My summary shows "Approvals" in place of "Tasks", only to people who approve. Requesters
    cannot open tasks anywhere.
- **Following announcements:** no Follow / Following. It needs a followers table, a
  migration and a notice when an announcement changes.
- **Bold unread rows** on the requester's list: there is no per-person read state on
  requests (a new field and a migration), as on the console.
- **ManageEngine's desk photo:** our own gradient and line drawing instead.
- **The "▾" on My assets:** there is only one list to choose.
- **Coloured category tiles in the tree:** a tree node has no tint. Categories get their own
  icon in the grey style instead.
- **A shared announcements table:** the portal writes its own four columns and the console's
  list is untouched; only the record view is shared.
- **Previous / next arrows and a History tab on the request page:** history is not filtered
  for requesters, and the arrows would need a neighbours query for little gain.
- **A Close item in the action group:** closing stays "Yes, it is fixed" in the band, which
  the server action already guards.
- **A Notifications entry in the rail:** the bell is the only way in, and
  e2e/phase9.spec.ts expects a single link named "Notifications".
- **Guarding the addresses of switched-off tabs:** those pages still open by their address,
  as before; only the rail hides them.
- **The reference's exact colours:** the tile end stop #e8336d, the teal #0f9d7a and the
  green rgb(129,176,0) became #d42a5f, #0b7f63 and green-700, so the 12px white text and the
  numbers pass 4.5:1.
- **/portal/approvals:** `/approvals` keeps its address and picks its frame in a layout; no
  move and no redirect.
- **The reminders screenshot:** e2e/visual-data.ts does not switch requester reminders on,
  because that would change a shared setting for every later test. The capture stays a 404
  unless they are switched on by hand.
- **Left out of the reference's preview:** the trial banner, Buy Now, the phone number, Quick
  Setup, the PREVIEW badge, Ask Zia and the chat bubble. Requesters also get none of the
  console-only top-bar tools (New, Recent, Team, Setup).
