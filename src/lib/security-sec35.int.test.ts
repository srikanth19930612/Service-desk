// SEC-35: backup files. The off-site copy and the drill used whatever folder the database named, the
// backup wrote through links planted in its folder, a restore unpacked links (which the app then
// followed) and nothing told a changed backup from the real one. The scripts are tried for real in a
// throwaway Linux container without a network (scripts/test/sec35.sh), since Windows has no such
// links; the app's side, reading stored files, is tried here.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { readStoredFile, removeStoredFile, saveBufferIn, storageRoot, storedFilePath } from "@/lib/storage";

const IMAGE = "node:24-bookworm-slim";
const haveImage = spawnSync("docker", ["image", "inspect", IMAGE], { stdio: "ignore" }).status === 0;
const FOLDER = "sec35-int";
const MARK = "@sec35.int.test";
let outside = "";
const link = path.join(storageRoot(), `${FOLDER}-link`);

beforeAll(async () => {
  outside = await mkdtemp(path.join(os.tmpdir(), "sec35-"));
  await writeFile(path.join(outside, "secret"), "a secret of the server");
  await mkdir(storageRoot(), { recursive: true });
  await rm(link, { recursive: true, force: true });
  // A junction needs no special right on Windows; elsewhere it is an ordinary link.
  await symlink(outside, link, "junction");
});

afterAll(async () => {
  await rm(link, { recursive: true, force: true });
  await rm(path.join(storageRoot(), FOLDER), { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
  await db.emailMessage.deleteMany({ where: { fromAddress: { endsWith: MARK } } });
});

describe("the backup scripts, in a container", () => {
  it.skipIf(!haveImage)("refuse planted folders, links and changed files, and still do their work", { timeout: 120_000 }, () => {
    const out = execFileSync(
      "docker",
      ["run", "--rm", "--network", "none", "-v", `${path.resolve("scripts").replace(/\\/g, "/")}:/in:ro`, IMAGE, "bash", "-c", "tr -d '\\r' < /in/test/sec35.sh > /t.sh; bash /t.sh /in"],
      { encoding: "utf8" },
    );
    expect(out.split("\n").filter((l) => l.startsWith("not ok") || l.startsWith("#"))).toEqual([]);
    expect(out.match(/^ok /gm)).toHaveLength(22);
  });
});

describe("a link in the storage folder", () => {
  it("is there, and leads outside", async () => {
    expect(await readFile(path.join(link, "secret"), "utf8")).toBe("a secret of the server");
  });

  it("is not followed when a stored file is read", async () => {
    await expect(readStoredFile(`${FOLDER}-link/secret`)).rejects.toThrow("Not a stored file");
    await expect(storedFilePath(`${FOLDER}-link`)).rejects.toThrow("Not a stored file");
  });

  it("is not followed for a mail's files: the mail goes without, and says so", async () => {
    const real = await saveBufferIn(FOLDER, Buffer.from("a real file"));
    const mail = await db.emailMessage.create({
      data: {
        direction: "OUTBOUND",
        status: "QUEUED",
        fromAddress: `desk${MARK}`,
        toAddresses: [`someone${MARK}`],
        subject: "SEC-35",
        textBody: "Files",
        createdAt: new Date(0),
        sendAfter: new Date(0),
        attachments: [
          { storageKey: real, fileName: "real.txt", mimeType: "text/plain", size: 11 },
          { storageKey: `${FOLDER}-link/secret`, fileName: "planted.txt", mimeType: "text/plain", size: 22 },
        ],
      },
    });
    const given: { filename: string; path: string }[][] = [];
    const transport = { sendMail: async (m: { attachments?: { filename: string; path: string }[] }) => (given.push(m.attachments ?? []), { messageId: "x" }) };
    // Queued first of all, so a batch of one is this mail.
    await deliverQueuedEmails(1, transport as never);
    expect(given.map((files) => files.map((f) => f.filename))).toEqual([["real.txt"]]);
    expect(await readFile(given[0][0].path, "utf8")).toBe("a real file");
    expect(await db.emailMessage.findUniqueOrThrow({ where: { id: mail.id } })).toMatchObject({ status: "SENT", lastError: "Sent without missing files: planted.txt" });
  });

  it("stored files are still written, read and removed, and one that is gone is an error", async () => {
    const key = await saveBufferIn(FOLDER, Buffer.from("kept"));
    expect((await readStoredFile(key)).toString()).toBe("kept");
    await removeStoredFile(key);
    await expect(readStoredFile(key)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readStoredFile("../outside")).rejects.toThrow("Invalid storage key");
  });
});
