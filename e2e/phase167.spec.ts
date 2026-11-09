// Phase 167: the load test kit end to end against the development server. The kit makes people
// and history, runs a few simulated people and one writing browser against the desk, writes a
// report that counts only real signed-in pages, and takes everything out again. The development
// database is marked as a load copy only while this spec runs; the kit refuses any database
// without the mark.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

const dir = mkdtempSync(path.join(tmpdir(), "sd-load-"));
const envFile = path.join(dir, "load.env");
const db = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { stdio: "inherit", shell: true });
const kit = (...args: string[]) => spawnSync("npx", ["tsx", "scripts/load/cli.ts", ...args], { env: { ...process.env, LOAD_ENV_FILE: envFile }, encoding: "utf8", shell: true });

type Sample = { role: string; page: string; error: string | null };

test.beforeAll(() => db("load-copy", "on", envFile));
test.afterAll(() => {
  kit("cleanup");
  db("load-copy", "off");
  rmSync(dir, { recursive: true, force: true });
});

test("the load kit runs readers and a writing browser against the desk, reports real pages only, and cleans up", async ({ baseURL }) => {
  test.setTimeout(420_000);
  // What the kit relies on: a page without a session sends people to sign in.
  const signedOut = await fetch(`${baseURL}/requests`, { redirect: "manual" });
  expect(signedOut.status).toBeGreaterThanOrEqual(300);
  expect(signedOut.headers.get("location")).toMatch(/\/login/);

  const prep = kit("prepare", "--technicians", "2", "--requesters", "3", "--requests", "6");
  expect(prep.status, prep.stdout + prep.stderr).toBe(0);
  expect(prep.stdout).toContain("Ready: 2 technicians, 3 requesters, 6 requests");

  // Generous targets: the development server compiles pages as they are first opened.
  const out = path.join(dir, "results");
  const run = kit("run", "--target", baseURL!, "--people", "4", "--seconds", "60", "--think", "1", "--writers", "1", "--mail-per-minute", "0", "--page-target-ms", "120000", "--write-target-ms", "120000", "--timeout", "90", "--out", out);
  expect(run.status, run.stdout + run.stderr).toBe(0);
  expect(run.stdout).toContain("Passed.");

  const [stamp] = readdirSync(out);
  const results = JSON.parse(readFileSync(path.join(out, stamp, "results.json"), "utf8")) as { samples: Sample[]; verdict: { pass: boolean; heldUpTo: number } };
  const pages = results.samples.filter((s) => s.role !== "writer");
  expect(pages.length).toBeGreaterThan(4);
  // Every page counted was a real signed-in page, for technicians and requesters alike.
  expect(pages.filter((s) => s.error)).toEqual([]);
  expect(new Set(pages.map((s) => s.role))).toEqual(new Set(["technician", "requester"]));
  // The writing browser raised a request in the portal and added a note, through the forms.
  const writes = results.samples.filter((s) => s.role === "writer");
  expect(writes.filter((s) => s.error)).toEqual([]);
  expect(new Set(writes.map((s) => s.page))).toEqual(new Set(["Raise a request in the portal", "Add a note to a request"]));
  expect(results.verdict).toMatchObject({ pass: true, heldUpTo: 4 });
  const report = readFileSync(path.join(out, stamp, "report.md"), "utf8");
  expect(report).toContain("**Passed.** The pages met their targets up to 4 people at once.");
  expect(report).toContain("## Writing (1 browser)");

  // Clean-up takes out the people, the history and what the writer raised.
  const gone = kit("cleanup");
  expect(gone.status, gone.stdout + gone.stderr).toBe(0);
  expect(gone.stdout).toMatch(/Taken out: 5 people, (\d+) requests/);
  expect(Number(gone.stdout.match(/5 people, (\d+) requests/)![1])).toBeGreaterThan(6);
});
