// Phase 168: the restore drill's checks on a real database (the development one standing in for a
// restored copy). Planted: one attachment with its file and one without, and two sealed values, one
// sealed with the key given and one with another. The drill must count each exactly, and its record
// must be a valid INSERT. Everything planted is removed again.
import { randomBytes } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { drillFacts } from "@/lib/drill/check";
import { drillRecordSql, drillVerdict, parseDrillSteps } from "@/lib/drill/verdict";
import { sealSecret } from "@/lib/secret-box";
import { storageRoot } from "@/lib/storage";

const KEY = randomBytes(32).toString("base64");
const OTHER_KEY = randomBytes(32).toString("base64");
const PROBE = "drillTest.probe";
const DIR = `drill-test-${randomBytes(4).toString("hex")}`;
const present = `${DIR}/${randomBytes(8).toString("hex")}`;
const absent = `${DIR}/${randomBytes(8).toString("hex")}`;
const savedKey = process.env.SETTINGS_SECRET_KEY;
const PLACE = "Setup settings (mail servers, Microsoft)";

beforeAll(() => {
  // The test's own key: the desk's other sealed values do not open with it, which the counts allow for.
  process.env.SETTINGS_SECRET_KEY = KEY;
});

afterAll(async () => {
  await db.setting.deleteMany({ where: { key: PROBE } });
  await db.attachment.deleteMany({ where: { storageKey: { in: [present, absent] } } });
  await db.restoreDrill.deleteMany({ where: { backupName: { startsWith: "drilltest" } } });
  await rm(path.join(storageRoot(), DIR), { recursive: true, force: true });
  if (savedKey === undefined) delete process.env.SETTINGS_SECRET_KEY;
  else process.env.SETTINGS_SECRET_KEY = savedKey;
  delete process.env.DRILL_KEY_GIVEN;
});

describe("the restore drill (Phase 168)", () => {
  it("counts attachments without their file and saved values the key does not open", async () => {
    const before = await drillFacts();
    const settingsBefore = before.secrets.find((s) => s.place === PLACE)!;

    await db.setting.create({ data: { key: PROBE, value: { mine: sealSecret("smtp-pass", KEY), nested: [{ theirs: sealSecret("other", OTHER_KEY) }], plain: "v1:not-sealed" } } });
    await mkdir(path.join(storageRoot(), DIR), { recursive: true });
    await writeFile(path.join(storageRoot(), present), "a restored file");
    await db.attachment.createMany({
      data: [
        { fileName: "here.txt", mimeType: "text/plain", size: 15, storageKey: present },
        { fileName: "lost.txt", mimeType: "text/plain", size: 15, storageKey: absent },
      ],
    });

    const after = await drillFacts();
    expect(after.attachments.rows).toBe(before.attachments.rows + 2);
    expect(after.attachments.missing).toBe(before.attachments.missing + 1);
    expect(after.attachments.missingExamples.length).toBeGreaterThan(0);
    expect(after.storageFiles).toBe(before.storageFiles + 1);
    expect(after.counts.attachments).toBe(after.attachments.rows);
    const settingsAfter = after.secrets.find((s) => s.place === PLACE)!;
    // Two sealed values more (the plain "v1:" text is not one), and only one opens with the key.
    expect(settingsAfter.total).toBe(settingsBefore.total + 2);
    expect(settingsAfter.opened).toBe(settingsBefore.opened + 1);
    expect(after.keyGiven).toBe(true);

    // The migrations the copy has: all of them, the latest the newest shipped.
    expect(after.migrations.pending).toEqual([]);
    expect(after.migrations.failed).toEqual([]);
    const shipped = (await readdir(path.join(process.cwd(), "prisma", "migrations"), { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    expect(after.migrations.latest).toBe(shipped.at(-1));
    expect(Object.keys(after.counts)).toEqual(["people", "technicians", "requesters", "requests", "problems", "changes", "releases", "assets", "solutions", "attachments"]);

    // So the verdict fails on both, naming the key.
    const steps = parseDrillSteps(JSON.stringify({ backupName: "drilltest1", totalSeconds: 30, healthOk: true, loginOk: true, archiveFiles: after.storageFiles }));
    const v = drillVerdict(after, steps);
    expect(v.ok).toBe(false);
    expect(v.failures.join(" ")).toMatch(/attachments? of \d+ (has|have) no file/);
    expect(v.failures.join(" ")).toContain("The settings key given does not open");

    // A made-up key (none was kept): said so.
    process.env.DRILL_KEY_GIVEN = "0";
    expect((await drillFacts()).keyGiven).toBe(false);
    delete process.env.DRILL_KEY_GIVEN;
  });

  it("records the drill with the INSERT it writes for psql", async () => {
    const facts = await drillFacts();
    const steps = parseDrillSteps(JSON.stringify({ backupName: "drilltest2", totalSeconds: 42, healthOk: true, loginOk: true }));
    const verdict = { ok: true, failures: [], notes: ["It's a test: nothing was restored."] };
    await db.$executeRawUnsafe(drillRecordSql(facts, steps, verdict));
    const row = await db.restoreDrill.findFirstOrThrow({ where: { backupName: "drilltest2" } });
    expect(row).toMatchObject({ ok: true, seconds: 42, summary: "Restored and working in 42 s." });
    const details = row.details as { notes: string[]; steps: { totalSeconds: number }; counts: Record<string, number> };
    expect(details.notes).toEqual(["It's a test: nothing was restored."]);
    expect(details.steps.totalSeconds).toBe(42);
    expect(details.counts.people).toBe(facts.counts.people);
    expect(JSON.stringify(row.details)).not.toMatch(/v1:[A-Za-z0-9+/]{20}/);
  });
});
