import { describe, expect, it } from "vitest";
import { sealSecret } from "@/lib/secret-box";
import { drillRecordSql, drillReport, drillSummary, drillVerdict, isSealed, parseDrillSteps, sealedIn, type DrillFacts, type DrillSteps } from "./verdict";

const KEY = Buffer.alloc(32, 7).toString("base64");

const facts = (over: Partial<DrillFacts> = {}): DrillFacts => ({
  counts: { people: 120, technicians: 20, requesters: 100, requests: 2400, problems: 3, changes: 4, releases: 1, assets: 40, solutions: 12, attachments: 2 },
  migrations: { applied: 116, latest: "20261209070000_phase168_restore_drill", pending: [], failed: [] },
  attachments: { rows: 2, missing: 0, missingExamples: [] },
  storageFiles: 2,
  secrets: [
    { place: "Setup settings (mail servers, Microsoft)", total: 2, opened: 2 },
    { place: "two-factor sign-in", total: 0, opened: 0 },
  ],
  keyGiven: true,
  ...over,
});

const steps = (over: Partial<DrillSteps> = {}): DrillSteps => ({
  backupName: "20261110T021500Z",
  dbBytes: 5_400_000,
  filesBytes: 80_000,
  archiveFiles: 2,
  restoreSeconds: 9,
  migrateSeconds: 4,
  startSeconds: 12,
  totalSeconds: 25,
  healthOk: true,
  loginOk: true,
  ...over,
});

describe("sealed values", () => {
  it("finds the desk's sealed passwords anywhere in a JSON value, and nothing else", () => {
    const sealed = sealSecret("smtp-password", KEY);
    expect(isSealed(sealed)).toBe(true);
    expect(isSealed("v1:abc")).toBe(false);
    expect(isSealed("v1: not base64 !")).toBe(false);
    expect(isSealed("hello")).toBe(false);
    const json = { outgoing: { host: "smtp.example.com", password: sealed }, list: [{ value: sealed }, "v1:short"], n: 3, nothing: null };
    expect(sealedIn(json)).toEqual([sealed, sealed]);
  });
});

describe("the restore drill's verdict", () => {
  it("passes a whole, working copy and says how long the restore took", () => {
    const v = drillVerdict(facts(), steps());
    expect(v).toEqual({ ok: true, failures: [], notes: [] });
    expect(drillSummary(v, steps())).toBe("Restored and working in 25 s.");
  });

  it("fails when the kept key does not open the saved passwords, the most useful thing a drill finds", () => {
    const v = drillVerdict(facts({ secrets: [{ place: "Setup settings (mail servers, Microsoft)", total: 2, opened: 0 }] }), steps());
    expect(v.ok).toBe(false);
    expect(v.failures).toEqual(["The settings key given does not open 2 of 2 in Setup settings (mail servers, Microsoft)."]);
    expect(v.notes[0]).toMatch(/^Keep the settings key that was in use when a backup was made together with the backups/);
    // The one line on the status page stays short.
    expect(drillSummary(v, steps())).toBe("Failed: The settings key given does not open 2 of 2 in Setup settings (mail servers, Microsoft).");
    expect(drillVerdict(facts({ keyGiven: false }), steps()).failures[0]).toMatch(/^The backup holds 2 saved passwords and keys, but no settings key was given/);
  });

  it("says so when there was nothing to open, rather than passing the key unseen", () => {
    const v = drillVerdict(facts({ secrets: [], keyGiven: false }), steps());
    expect(v.ok).toBe(true);
    expect(v.notes).toEqual(["The backup holds no saved passwords or keys, so the settings key was not tested."]);
  });

  it("fails on missing files, migrations left over, and a copy that does not answer", () => {
    const v = drillVerdict(
      facts({ attachments: { rows: 5, missing: 2, missingExamples: ["a/1", "b/2"] }, storageFiles: 3, migrations: { applied: 115, latest: null, pending: ["x"], failed: ["y"] } }),
      steps({ archiveFiles: 5, healthOk: false, loginOk: false }),
    );
    expect(v.failures).toEqual([
      "Migrations failed on the copy: y.",
      "Migrations still pending on the copy: x.",
      "The copy's health check did not answer.",
      "The copy's sign-in page did not open.",
      "2 attachments of 5 have no file in the restored storage (for example a/1, b/2).",
      "The archive holds 5 files but only 3 came back.",
    ]);
    expect(drillSummary(v, steps())).toBe("Failed: Migrations failed on the copy: y. (and 5 more problems)");
  });

  it("reports the verdict first, the timed steps, the checks and the counts", () => {
    const at = new Date("2026-11-10T03:00:00Z");
    const md = drillReport(facts(), steps(), drillVerdict(facts(), steps()), at);
    const lines = md.split("\n");
    expect(lines[0]).toBe("# Restore drill, 2026-11-10T03:00:00.000Z");
    // The script prints line 5 as its last word.
    expect(lines[4]).toBe("**Passed.** The backup restored and the copy answered in 25 s: about what a real restore would take on this machine.");
    expect(md).toContain("Backup `20261110T021500Z` (database 5.1 MB, attachments 78 KB)");
    expect(md).toContain("| In all | 25 s |");
    expect(md).toContain("- Saved passwords and keys in Setup settings (mail servers, Microsoft): 2 of 2 opened with the settings key given.");
    expect(md).not.toContain("two-factor sign-in:");
    expect(md).toContain("| Requests | 2400 |");
    expect(md).toContain("ran without its worker");
  });

  it("writes the record as one INSERT with its quotes doubled, and no secret in it", () => {
    const sql = drillRecordSql(facts(), steps({ backupName: "20261110T021500Z" }), drillVerdict(facts(), steps()));
    expect(sql).toMatch(/^INSERT INTO "RestoreDrill" \("backupName", "ok", "seconds", "summary", "details"\) VALUES \('20261110T021500Z', true, 25, 'Restored and working in 25 s\.', '\{.*\}'::jsonb\);\n$/);
    const failed = drillRecordSql(facts({ keyGiven: false }), steps(), drillVerdict(facts({ keyGiven: false }), steps()));
    expect(failed).toContain(", false, 25, 'Failed: The backup holds");
    expect(failed).not.toMatch(/v1:/);
    // An apostrophe in a message is doubled, never ends the string.
    expect(drillRecordSql(facts({ attachments: { rows: 1, missing: 1, missingExamples: ["it's"] } }), steps(), drillVerdict(facts({ attachments: { rows: 1, missing: 1, missingExamples: ["it's"] } }), steps()))).toContain("it''s");
  });

  it("reads the script's timings, refusing a backup name that is not a plain stamp", () => {
    expect(parseDrillSteps('{"backupName":"20261110T021500Z","totalSeconds":25,"healthOk":true,"loginOk":false,"dbBytes":"x"}')).toMatchObject({ backupName: "20261110T021500Z", totalSeconds: 25, healthOk: true, loginOk: false, dbBytes: 0 });
    expect(parseDrillSteps('{"backupName":"x\'; DROP TABLE"}').backupName).toBe("unknown");
    expect(parseDrillSteps(undefined)).toMatchObject({ backupName: "unknown", healthOk: false });
  });
});
