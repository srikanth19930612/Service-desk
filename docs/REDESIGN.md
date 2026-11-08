# Studio redesign

The console and the portal have a look of their own ("Studio") instead of ServiceDesk Plus
Cloud's. Features, routes, server actions and data rules are unchanged; only the look and the
layout changed.

## The look

- **Tokens** (`src/app/globals.css`):
  - a lavender canvas, with white cards that have a soft shadow (`shadow-card`) and pop-ups with `shadow-pop`;
  - violet as the default accent ("Studio violet"), with coral (`sd-coral`) as the second colour for counts and badges;
  - lavender-tinted greys in place of Tailwind's slate, and corners of 10, 12, 18 and 22px;
  - a warm charcoal dark theme;
  - a 16px root; the Small and Large text sizes are now 15px and 17px.
- **Type:** Plus Jakarta Sans for the interface and Geist Mono for record numbers. Both are bundled through `next/font`, so the CSP is unchanged.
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
