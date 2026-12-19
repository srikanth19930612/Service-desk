# Studio redesign

The console and the portal have a look of their own ("Studio") instead of the earlier
reference-based one. Features, routes, server actions and data rules are unchanged; only the
look and the layout changed.

## The look

- **Tokens** (`src/app/globals.css`):
  - a lavender canvas, with white cards that have a soft shadow (`shadow-card`) and pop-ups with `shadow-pop`;
  - violet as the default accent ("Studio violet"), with coral (`sd-coral`) as the second colour for counts and badges;
  - lavender-tinted greys in place of Tailwind's slate, and corners of 10, 12, 18 and 22px;
  - a warm charcoal dark theme;
  - a 16px root; the Small and Large text sizes are now 15px and 17px.
- **Type:** Plus Jakarta Sans for the interface and Geist Mono for record numbers. Both are kept in `src/app/fonts` with their SIL OFL texts and loaded with `next/font/local`, so a build downloads nothing and the CSP is unchanged. The Plus Jakarta Sans file is the latin variable one (weights 200 to 800) from `@fontsource-variable/plus-jakarta-sans` 5.3.0; the Geist Mono file is the same one Phase 165 uses.
- **Statuses and priorities** (`Badge` in `src/components/ui.tsx`) are tinted pills. Priorities carry a small flame.
- **Module icons** are rounded tinted tiles, no longer hexagons.

## Layout

- **Console shell** (`console-shell.tsx`, `app-rail.tsx`, `header-tools.tsx`):
  - a floating menu card with a colour for each module, a "Raise a request" button, and counts beside Requests (my open ones) and Approvals;
  - the search, New, Recent, Team, the bell, Setup and the account menu sit as white pills along the top;
  - phones get a drawer opened from a menu button.
- **The three menu shapes:**
  - "Sidebar" is the floating card;
  - "Compact sidebar" is a narrow card of icons;
  - "Top navigation" is a floating bar under the top row.
- **Appearance labels** were renamed; the stored values are unchanged (`src/lib/appearance.ts`).
  - Menu shapes: Sidebar / Compact sidebar / Top navigation.
  - Menu backgrounds: Dark menu / Light menu.
  - Accents: Studio violet, Blue, Teal, Purple, Rose.
- **Portal shell** (`portal-shell.tsx`, `portal-nav.tsx`): the same top row, with the modules as pill tabs and More at their end.
- **Screen kit** (`screens.tsx`):
  - lists, forms and tree pages are rounded white sheets on the canvas;
  - a record shows its action bar, then the main card, then the properties in their own card;
  - record tabs and the Home tabs are pill switchers;
  - the status band is a soft violet strip.
- **Conversations** are chat bubbles:
  - console: the requester on the left; the desk's replies and notes (yellow) on the right;
  - portal: the requester's own messages on the right.
- **Home:** the greeting is the headline, and the counters are gradient tiles.
- **Boards** have columns tinted by status and white cards.
- **Portal home:** a violet-to-coral welcome card with the search, then four action cards, including "My devices" when the Assets tab is on.
- **Setup and sign-in:** the Setup home shows its groups as cards with icon tiles, and the sign-in page matches the new look.

## Fixes made on the way

- The requester picker's suggestions opened under a form's sticky footer; the list now sits above it.
- Hand-written field labels (requester, owner, assigned to and others) were grey; they now match the shared label style.

## Tests

- `e2e/phase85.spec.ts`: the desk's name and logo sit in the sidebar, so the test finds the link that holds the logo, not the top bar's.
- `e2e/requests.spec.ts` and `e2e/phase59.spec.ts`: `getByLabel("Status", { exact: true })`, the same change as in the main checkout.
- **Full run:** 402 passed, 2 failed and 2 skipped.
  - `phase22` failed because More sat outside the Modules landmark; that is fixed, and it passes.
  - `phase156` "cards are dragged or moved…" fails in full runs but passes on its own. It is a timing flake in long runs that predates the redesign: it also failed in the main checkout's full run on Phase 161 (the old UI) and passed when rerun on its own there.

## Merging with Phase 162

`src/app/login/page.tsx` changed on both sides. The merged sign-in page keeps Phase 162's `?sso=` alert, the "Sign in with Microsoft" link (a plain `<a href="/auth/entra/start">`) and its "or with a password" divider, styled like the card.

Phase 163 adds a "Sync users from Entra" section to `src/app/(console)/admin/sign-in/page.tsx`: a status `Card`, a settings form and a "Sync now" button. It is built from the shared components, so the restyle covers it without changes.

After a redirect, Next.js adds its own hidden route announcer with the role "alert". Browser tests that look for the sign-in page's own alert should scope the lookup to `main`.

## Merging with Phase 164 (two-factor sign-in)

Phase 164 adds these screens. Most of them pick up the new look from the shared components; the two-factor sign-in page needs restyling by hand.

- **`/login/two-factor`** (`src/app/login/two-factor/page.tsx`, `code-form.tsx`):
  - It has its own sign-in card written in slate classes. Those still work, because slate now maps to the lavender greys, but the page will look plainer than the sign-in page.
  - To match the sign-in page, give it the same `main` and card classes as `src/app/login/page.tsx`: the canvas with its two radial gradients, and `rounded-xl bg-white p-8 shadow-pop` with no border.
  - The QR image and the setup key need no change.
- **My account, "Two-factor sign-in"** (`src/app/account/two-factor-panel.tsx`, wired in `src/app/account/page.tsx`):
  - It is built from the shared buttons and messages, plus a few hand-written slate and white classes, which follow the new tokens.
  - `account/page.tsx` changed on both sides: keep the new section, and keep the redesign's styling around it.
- **Setup > Users & permissions > Two-factor sign-in** (`src/app/(console)/admin/two-factor/page.tsx`): `PageHeader`, `Card`, `Field` and `Select`, so it needs no change. Its link in `admin/nav.ts` sits in the Users & permissions group; merge that file by keeping both sides' entries.
- **Admin user page** (`src/app/(console)/admin/users/[id]/page.tsx`):
  - Keep Phase 164's header description ("· Two-factor sign-in is on").
  - Keep its "Reset two-factor sign-in" button beside "Send password reset", in the record's action bar.
  - This file changed on both sides.
- **`src/components/recovery-codes.tsx`**: a few hand-written classes, which follow the tokens.

`e2e/phase164.spec.ts` finds these screens by their labels, so a merge must not rename any of them:
- "Set up two-factor sign-in"
- "Your current password"
- "Code from the app"
- "Turn on"
- "Code"
- the "Recovery codes" list
- "Make new codes"
- "Turn off"

The redesign renames none of them.

## Merging with Phase 165 (go-live hardening)

- **Fonts (`src/app/layout.tsx`, a conflict):**
  - Phase 165 loads every font from the repository with `next/font/local`: Roboto 400, 500 and 700, and Geist Mono, from `src/app/fonts`, with their SIL OFL licence texts. `next/font/google` is gone, so building the image downloads nothing.
  - This branch now does the same:
    - `src/app/fonts` holds `plus-jakarta-sans-latin-wght-normal.woff2` with `OFL-PlusJakartaSans.txt`, and the same Geist Mono files as Phase 165.
    - `layout.tsx` loads both with `localFont`.
  - When resolving the `layout.tsx` conflict:
    - Take this branch's two `localFont` blocks (`--font-jakarta` and `--font-geist-mono`). `--font-sans` in `globals.css` reads `--font-jakarta`.
    - Drop Phase 165's Roboto block. Nothing in the redesign uses `--font-roboto`; the Roboto files and their licence can stay or go.
    - Keep everything else from Phase 165.
  - Do not bring `next/font/google` back.
- **Mail server (`src/app/(console)/admin/mail-server/page.tsx`):**
  - In production with no outgoing server set, the Outgoing summary now shows an amber `role="alert"` line ("mail waits in the queue, unsent").
  - The redesign did not restyle this page, and the amber classes are unchanged, so take Phase 165's version.
- **Production compose commands** now need `--env-file .env.deploy`. These notes give none, so nothing here changes.

## Phases 392 to 394 (readability, phones, polish)

- **Pale text:** `slate-400` and `slate-500` are redefined in `globals.css` so that text in them has a contrast of 4.5 or more, in the light theme and in both copies of the dark one. Keep the three in step.
- **Status labels** (`pillStyle`): the text mixes 55% of the configured colour. A configured white, pale grey or black can still fall short.
- **Phones:** `.sd-cards` in `globals.css` draws a list's rows as cards under 640 px. It sits outside Tailwind's layers on purpose, so a cell's own width and wrapping give way. A new full-page list gets it with `<Table flush>`.
- **Drop-down panels** are kept inside the window by `MenuCloser`; give a new one `absolute` inside its `<details>` and nothing more. Never hide a page's sideways overflow globally: it hides the fault and cuts off menus.
- **Status pages** (not found, error, no access) share `StatusPage` (`src/components/status-page.tsx`).
- **Choosing several:** `CheckList`, not a multi-select, on forms people use every day.
