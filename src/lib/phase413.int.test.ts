// Phase 413: encrypted backups. The scripts are tried in a throwaway Linux container without a
// network (scripts/test/phase413.sh, with a stand-in for gpg); the desk's side, what Setup shows of
// a backup, is tried here against the database.
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { newestBackupEncrypted } from "@/lib/backups/service";
import { db } from "@/lib/db";
import { gatherChecks } from "@/lib/monitoring/gather";

const IMAGE = "node:24-bookworm-slim";
const haveImage = spawnSync("docker", ["image", "inspect", IMAGE], { stdio: "ignore" }).status === 0;
const NAME = "phase413-int";

afterAll(async () => {
  await db.backupRun.deleteMany({ where: { name: { startsWith: NAME } } });
});

describe("the backup scripts with a passphrase, in a container", () => {
  it.skipIf(!haveImage)("encrypt, refuse an unusable passphrase, copy and restore", { timeout: 180_000 }, () => {
    const out = execFileSync(
      "docker",
      ["run", "--rm", "--network", "none", "-v", `${path.resolve("scripts").replace(/\\/g, "/")}:/in:ro`, IMAGE, "bash", "-c", "tr -d '\\r' < /in/test/phase413.sh > /t.sh; bash /t.sh /in"],
      { encoding: "utf8" },
    );
    expect(out.split("\n").filter((l) => l.startsWith("not ok") || l.startsWith("#"))).toEqual([]);
    expect(out.match(/^ok /gm)).toHaveLength(19);
  });
});

describe("what the desk knows of a backup", () => {
  // A time far ahead, so these rows are the newest whatever else the database holds.
  const at = (minutes: number) => new Date(Date.UTC(2099, 0, 1, 0, minutes));

  it("a backup recorded as the script records it is plain unless it says otherwise", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "BackupRun" ("at", "name", "dbBytes", "filesBytes") VALUES ($1, $2, 10, 10)`, at(0), `${NAME}-plain`);
    expect(await newestBackupEncrypted()).toBe(false);
    const row = (await gatherChecks(new Date(), { NODE_ENV: "production" })).find((c) => c.key === "backupEncryption")!;
    expect(row).toMatchObject({ state: "problem", alert: "none" });
  });

  it("and encrypted when the script says so, in the words it uses", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "BackupRun" ("at", "name", "dbBytes", "filesBytes", "encrypted") VALUES ($1, $2, 10, 10, 'true')`, at(1), `${NAME}-sealed`);
    expect(await newestBackupEncrypted()).toBe(true);
    const row = (await gatherChecks(new Date(), { NODE_ENV: "production" })).find((c) => c.key === "backupEncryption")!;
    expect(row.state).toBe("ok");
  });
});