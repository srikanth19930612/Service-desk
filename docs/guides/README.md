# SVNT Service Desk guides

| Guide | For | File |
| --- | --- | --- |
| Admin guide | Administrators who set up and run the desk in Setup | [admin/admin-guide.md](admin/admin-guide.md) |
| Operations guide | Whoever runs the server: install, upgrade, backups, monitoring, recovery | [operations/operations-guide.md](operations/operations-guide.md) |
| User SOPs | Requesters, approvers and technicians: step-by-step procedures | [user-sops/README.md](user-sops/README.md) |

A PDF of each guide is in [pdf/](pdf/). The pictures and clips were taken from the desk with fictional
sample data (the "Load sample data" people and records); no real person or customer appears.

## How the guides are made

Each guide is Markdown, with its pictures in `images/` and its short clips in `videos/` beside it.

- **Pictures and clips** are taken by capture scripts, not by hand, so they can be taken again after the
  desk changes: `docs/guides/capture/<guide>/*.capture.ts`, run against the dev server (port 3100).
  ```bash
  npx tsx docs/guides/capture/setup.ts        # once: sample data and the four doc accounts
  DOCS_GUIDE=admin npx playwright test -c docs/guides/capture/playwright.config.ts docs/guides/capture/admin
  npx tsx docs/guides/capture/teardown.ts     # when done: the doc accounts are signed out
  ```
  The doc accounts are sample people: Asha Thomas (administrator), Priya Nair (technician, Service Desk
  group), Meera Iyer (requester) and Suresh Babu (requester and approver). Their passwords are random,
  kept in a file outside the project, and never printed.
- **PDFs:** `npx tsx docs/guides/tools/build-pdf.ts` (dev server not needed) writes `pdf/<guide>.pdf`.
  In a PDF each clip shows as its still picture with the clip's file name.

## Writing conventions

- Plain Markdown only, so the PDF builder reads it: `#` to `####` headings, paragraphs, `-` and `1.`
  lists (nested by 2 spaces), `**bold**`, `*italic*`, `` `code` ``, fenced code blocks, links, images,
  pipe tables, `>` notes (start with `**Note:**`, `**Tip:**` or `**Important:**`), `---`. No raw HTML.
- A picture: `![What it shows](images/name.png)` on its own line, with a sentence before it saying
  what to look at.
- A clip: its still picture, then a link to the clip on the next line:
  ```markdown
  ![Clip: raising a request](videos/raise-request.png)

  ▶ [Watch the clip: raising a request (25 seconds)](videos/raise-request.webm)
  ```
- Name buttons, fields and menus exactly as the screen shows them, in **bold**: **Setup > Data >
  Backups**, **Save**.
- English only. Write for the reader's task: what to do, in order, and what they see when it worked.
- Never name other products the desk was compared with; say "the desk" or "SVNT Service Desk".
- No real names, addresses, server names, IP addresses, passwords or keys. Commands use placeholders
  such as `<storage-account>`.
