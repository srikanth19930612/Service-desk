# Load test

How the desk is tested with many people at once before launch (Phase 167). The kit starts a copy of the production setup on one machine, fills it with people and a year of requests, then runs simulated technicians and requesters, a few browsers that write, and mail coming in. It ends with a report.

## What it needs

- The repository with `npm ci` done, and Docker. Playwright's Chromium (`npx playwright install chromium`) is needed for the writing browsers.
- Production's image built on this machine: `docker compose --env-file .env.deploy -f docker-compose.prod.yml build`. The copy uses that image as it is; it never builds or re-tags it.
  - `LOAD_IMAGE=servicedesk:<tag>` in front of the commands tests another image, such as a version about to be released.
  - `LOAD_CPUS=0-3` keeps the whole copy to those processors, to stand in for a server with four.
- Free ports 3300 (the copy's web server) and 55433 (its database). Both listen on 127.0.0.1 only.

## Steps

```bash
npm run load -- up
npm run load -- prepare --technicians 20 --requesters 80 --requests 2000
npm run load -- run --ramp 10,25,50,100 --step-seconds 120
npm run load -- cleanup
npm run load -- down
```

1. **`up`** starts the copy (`docker-compose.load.yml`, project `servicedesk-load`): its own database, migrations, web server and worker.
   - The first time, it makes `.env.load` with fresh secrets for the copy. Keep it to yourself; it is not committed.
   - A new copy is seeded with the desk's starting data and then marked as the load copy.
2. **`prepare`** makes the people and the history:
   - technicians, with the Technician role, in a "Load test" group;
   - requesters;
   - requests raised through the desk's own service, spread over the past year, seven in every ten closed.

   The defaults are 20 technicians, 80 requesters and 2,000 requests; running it again tops up to the numbers given. The people have addresses under `@load.test` and no password: the kit opens their sessions itself.
3. **`run`** runs the test and writes `load-results/<time>/report.md` (and `results.json` with every timing).
4. **`cleanup`** takes out everything the kit made: its people, their sessions, every request they raised with its history, notes and mail, and the "Load test" group.
5. **`down`** stops the copy and keeps its data. `down --wipe` also deletes the data, so the next `up` starts afresh.

## Who the simulated people are

- **People at once** are people with the desk open, not requests a second. Each one opens a page, pauses about 10 seconds (between 5 and 15), then opens the next. Twenty people make about two pages a second.
- **Technicians** mostly open the request list and single requests. Now and then they open the home page, a search, solutions, assets and reports.
- **Requesters** open the portal home, their requests, one of their requests, the catalog and solutions.
- The share of technicians follows the people `prepare` made (20 of 100 by default).
- A page counts only when it is a real signed-in page. A redirect to the sign-in page, an error or a page without the account menu is a failure, however fast it came back.

**Writing browsers.** Real headless browsers alternate between two actions, through the same forms people use:
- raising a request in the portal ("Something not working");
- adding a note to an open request.

**Mail coming in.** Test mails from the requesters go into the incoming queue, as the support mailbox would deliver them. The copy's worker turns them into requests. The report gives the time from arriving to being a request.

## Options for `run`

| Option | Default | What it does |
|---|---|---|
| `--people N` / `--seconds S` | 20 / 300 | One step: N people for S seconds. |
| `--ramp 10,25,50` / `--step-seconds S` | — / 120 | Steps of more people, each S seconds; the report says up to how many the pages held. |
| `--think S` | 10 | The mean pause between pages, in seconds. |
| `--technician-share X` | as made | The share of technicians, from 0 to 1. |
| `--writers N` | 2 | Writing browsers (0 for none). |
| `--mail-per-minute N` | 10 | Test mails a minute (0 for none). |
| `--drain S` | 180 | How long to wait at the end for the worker to take in the last mails. |
| `--timeout S` | 30 | When a page counts as failed. |
| `--page-target-ms`, `--write-target-ms`, `--mail-target-s`, `--error-target` | 1500, 5000, 180, 0.01 | The targets the verdict uses. |
| `--target URL` | the copy | Another address to open pages at (the database is still the copy's). |
| `--out DIR` | `load-results` | Where reports go. |

The command ends with code 0 when the run passed and 2 when it did not, so it can be scripted.

## Targets

- **Pages:** 95 in 100 within 1.5 seconds, and fewer than 1 in 100 failing, at each step.
- **Writing:** 95 in 100 actions within 5 seconds.
- **Mail:** 95 in 100 turned into a request within 3 minutes.

With a ramp, the report names the most people at once that still met the page targets.

## Safety

- The kit reads only `.env.load` (or the file `LOAD_ENV_FILE` names), never `.env` or `.env.deploy`.
- It changes a database only when that database carries the load copy's mark. Only `up` writes the mark, right after seeding an empty copy. A database that already holds people and has no mark is refused, so a restored production backup is never touched.
- **Do not restore a production backup into the copy.** Its saved mail servers, webhooks and Microsoft settings would send mail and call out to real people and systems from the copy.
- Sessions exist only for the kit's own people. Their tokens stay in memory and the sessions are closed when the run ends.
- `load-results/` is not committed.

## First run (2026-11-09, development machine)

The copy, the test and the development server all ran on one Windows workstation, with 20 technicians, 80 requesters and 2,000 requests. Each step lasted 120 seconds (90 for the last two).

| People at once | Pages a second | Median | 95 in 100 within | Failed |
|---|---|---|---|---|
| 10 | 1 | 30 ms | 0.16 s | 0 |
| 25 | 2.4 | 28 ms | 0.08 s | 0 |
| 50 | 4.9 | 26 ms | 0.14 s | 0 |
| 100 | 10 | 28 ms | 0.15 s | 0 |
| 200 | 20 | 42 ms | 0.33 s | 0 |
| 400 | 32 | 1.9 s | 5.4 s | 0 |

- Up to 200 people at once the pages stayed well inside the target.
- At 400 the one web server process could no longer keep up: pages waited, but none failed.
- Writing (2 browsers): up to 100 people, 95 in 100 notes within 1.0 s and requests raised within 0.8 s.
- Mail: 81 test mails at 10 a minute all became requests, 95 in 100 within 58 s.

The server's own figure needs the run on a machine like it, with the expected number of people.

## At real size (2026-12-21, Phase 396)

50,000 requests, 20 technicians and 200 requesters, with the whole copy held to four processors like the server's (`LOAD_CPUS=0-3`). Each step lasted 60 seconds, with 2 writing browsers and 10 mails a minute. The test itself ran on the same workstation's other processors.

| People at once | 95 in 100 pages within, before | After | Failed |
|---|---|---|---|
| 25 | 3.4 s | 0.19 s | 0 |
| 50 | 3.0 s | 0.14 s | 0 |
| 100 | 7.2 s | 0.26 s | 0 |
| 200 | 21 s | 2.9 s | 0 |

- **Before:** the run missed its targets from the first step. One technician opening the home page kept the web server busy for about 3 seconds, and everyone else waited. Its charts worked out the calendar day of every request, some of them 20 times.
- **After:** the page counts days another way (docs/SPEC.md, Phase 396). Alone it takes 0.33 s instead of 4.2 s, and the targets hold up to 100 people at once.
- **Writing:** 95 in 100 notes within 1.9 s and requests raised within 3.0 s, over the whole run.
- **Mail:** all 41 test mails became requests, 95 in 100 within 56 s.
- **Heavier than a real desk:** the kit leaves 3 in 10 requests open, so 15,000 were open here.
- The server has other processors and a slower disk than this workstation, so its own figure can differ.

## Reading the numbers

- When the copy runs on the same machine as the test (and the development server, if it is running), they share its processors. Numbers from this machine are a floor. For the real figure, run the copy on a machine like the production server and the test from another one: `--target` points the pages there.
- The worker takes in at most 50 mails a minute, so more than that waits for the next minute.
- The copy has no outgoing mail server. Its notifications fail instead of going out, and its System status page says so; that is expected.
- Pages are opened as on arrival (the whole page from the server). Moving between pages inside an open browser costs less, so real use is lighter than the test.
