// Phase 432: the malware scan of files sent to the desk, against a stand-in for the ClamAV daemon
// (src/lib/scan/fake-scanner.ts). A file the scanner names is never stored and is written down and
// told; a scanner that does not answer refuses or lets through as Setup says; a file is scanned
// once; the desk's own copies are not; a mail keeps its clean files and loses the bad one.
//
// The settings are handed to the functions here wherever that is possible. Where the stored
// setting itself is tried it says "store without a scan" for a scanner that is away, and it is put
// back at the end: other tests store files while this one runs.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { storeInbound } from "@/lib/mail/inbound";
import { malwareScanCheck, SIGNATURES_MAX_DAYS } from "@/lib/monitoring/checks";
import { scanBytes, scannerVersion, testFile } from "@/lib/scan/clamav";
import { startFakeScanner, type FakeScanner } from "@/lib/scan/fake-scanner";
import { DOWN_TEXT, FileRefusedError, MailWaitsError, refusalOf, saveScanSettings, scanItems, scannerFacts, testScanner, type ScanConfig } from "@/lib/scan/service";
import { getSetting, saveSetting } from "@/lib/settings";
import { checkFiles, readStoredFile, removeFiles, saveBuffer, saveFiles, type StoredFile } from "@/lib/storage";

const RUN = randomBytes(4).toString("hex");
const MARK = `@p432-${RUN}.int.test`;
const MARKER = `P432-BAD-${randomBytes(8).toString("hex")}`;
const ROLE = `P432 watcher ${RUN}`;
const bad = (name = "invoice.pdf") => new File([`%PDF ${MARKER}`], name, { type: "application/pdf" });
const good = (name = "notes.txt") => new File(["nothing wrong here"], name, { type: "text/plain" });

let fake: FakeScanner;
let on: ScanConfig;
let dead: number;
let watcherId = "";
let was: ScanConfig;
const stored: StoredFile[] = [];

beforeAll(async () => {
  was = await getSetting("malwareScan");
  // One line is written per ten minutes while a scanner is away: an earlier run's line would hide this run's.
  await db.systemLog.deleteMany({ where: { subModule: "Malware scan", action: "Scanner down" } });
  fake = await startFakeScanner({ marker: MARKER });
  on = { enabled: true, host: fake.host, port: fake.port, whenDown: "refuse" };
  // A port where nothing listens: a stand-in started and stopped again.
  const gone = await startFakeScanner();
  dead = gone.port;
  await gone.close();
  // Someone who can open System status: they are told about a file that is refused.
  const watcher = await db.user.create({ data: { email: `watcher${MARK}`, name: "P432 watcher", userType: "TECHNICIAN" } });
  watcherId = watcher.id;
  await db.role.create({ data: { name: ROLE, permissions: { create: [{ module: "admin.data", action: "manage" }] }, users: { create: [{ userId: watcher.id }] } } });
});

afterAll(async () => {
  await saveSetting("malwareScan", was);
  await removeFiles(stored);
  await db.emailMessage.deleteMany({ where: { messageId: { contains: `p432-${RUN}` } } });
  await db.notification.deleteMany({ where: { userId: watcherId } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: watcherId }, { action: { in: ["malware.found", "malware.not_scanned"] }, changes: { path: ["fileName"], string_starts_with: `p432-${RUN}` } }] } });
  await db.systemLog.deleteMany({ where: { subModule: "Malware scan", OR: [{ message: { contains: `p432-${RUN}` } }, { action: "Scanner down" }] } });
  await db.role.deleteMany({ where: { name: ROLE } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await fake.close();
});

describe("a file shown to the scanner", () => {
  it("is passed when clean and refused, written down and told when the scanner names it", async () => {
    expect(await scanItems([{ name: "a.txt", data: Buffer.from("clean") }], on)).toEqual({ state: "clean" });

    const name = `p432-${RUN}-bill.pdf`;
    const outcome = await scanItems([{ name: "first.txt", data: Buffer.from("clean") }, { name, data: Buffer.from(`x ${MARKER} y`) }, { name: "never-looked-at.txt", data: Buffer.from("z") }], on, { by: null, from: "a test" });
    expect(outcome).toEqual({ state: "found", name, signature: "Fake.Marker" });
    expect(refusalOf(outcome)).toBe(`${name}: the malware scanner found a threat in this file, so nothing was stored.`);

    const entry = await db.auditLog.findFirstOrThrow({ where: { action: "malware.found", changes: { path: ["fileName"], equals: name } } });
    expect(entry.changes).toMatchObject({ fileName: name, signature: "Fake.Marker", from: "a test" });
    expect(entry.entityType).toBe("Upload");
    const line = await db.systemLog.findFirstOrThrow({ where: { subModule: "Malware scan", action: "Found", message: { contains: name } } });
    expect(line).toMatchObject({ type: "ERROR", module: "Admin" });
    expect(line.message).toContain("The file was not stored.");
    const told = await db.notification.findMany({ where: { userId: watcherId, entityType: "MalwareScan" } });
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ title: "Malware found in a file sent to the desk", link: "/admin/system-log" });
    expect(told[0].body).toContain(name);
  });

  it("is passed without a question while scanning is off", async () => {
    const before = fake.seen.length;
    expect(await scanItems([{ name: "x.pdf", data: Buffer.from(MARKER) }], { ...on, enabled: false })).toEqual({ state: "off" });
    expect(fake.seen).toHaveLength(before);
  });

  it("is refused, or stored unscanned, as Setup says when the scanner does not answer", async () => {
    const items = [{ name: "a.txt", data: Buffer.from("clean") }];
    const refuse = await scanItems(items, { ...on, port: dead });
    expect(refuse.state).toBe("down");
    expect(refusalOf(refuse)).toBe(DOWN_TEXT);
    const accept = await scanItems(items, { ...on, port: dead, whenDown: "accept" });
    expect(accept.state).toBe("unchecked");
    expect(refusalOf(accept)).toBeNull();
    // Written to the System log, and not once for every file.
    const lines = await db.systemLog.count({ where: { subModule: "Malware scan", action: "Scanner down", createdAt: { gte: new Date(Date.now() - 60_000) } } });
    expect(lines).toBe(1);

    // A scanner that answers with an error has not judged the file: the same as no answer.
    const broken = await startFakeScanner({ mode: "error" });
    expect((await scanItems(items, { ...on, port: broken.port })).state).toBe("down");
    await broken.close();
  });

  it("is refused as not looked through, and not called a threat, when it is over the scanner's limits", async () => {
    const strict = await startFakeScanner({ overLimitOn: "TOO-BIG" });
    const name = `p432-${RUN}-huge.zip`;
    const told = await db.notification.count({ where: { userId: watcherId } });
    const outcome = await scanItems([{ name, data: Buffer.from("PK TOO-BIG") }], { ...on, port: strict.port }, { by: null, from: "a test" });
    await strict.close();
    expect(outcome).toEqual({ state: "found", name, signature: "Heuristics.Limits.Exceeded.MaxFileSize" });
    expect(refusalOf(outcome)).toBe(`${name}: this file is too large or too deeply packed for the malware scanner to look through, so nothing was stored.`);
    // Written down as what it is; nobody is told that malware was found.
    expect(await db.auditLog.count({ where: { action: "malware.not_scanned", changes: { path: ["fileName"], equals: name } } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "malware.found", changes: { path: ["fileName"], equals: name } } })).toBe(0);
    expect((await db.systemLog.findFirstOrThrow({ where: { subModule: "Malware scan", action: "Not scanned", message: { contains: name } } })).message).toContain("too large or too deeply packed");
    expect(await db.notification.count({ where: { userId: watcherId } })).toBe(told);
  });

  it("gets an answer within the time given, however slowly a scanner trickles bytes", async () => {
    const { createServer } = await import("node:net");
    const open: { destroy(): void }[] = [];
    const drip = createServer((socket) => {
      open.push(socket);
      const timer = setInterval(() => socket.write("x"), 50);
      socket.on("close", () => clearInterval(timer));
      socket.on("error", () => {});
    });
    await new Promise<void>((resolve) => drip.listen(0, "127.0.0.1", resolve));
    const port = (drip.address() as { port: number }).port;
    const started = Date.now();
    await expect(scanBytes(Buffer.from("clean"), { host: "127.0.0.1", port }, 600)).rejects.toThrow("did not answer in time");
    expect(Date.now() - started).toBeLessThan(3000);
    // And a peer that floods is cut off long before it fills memory.
    const flood = createServer((socket) => {
      open.push(socket);
      socket.on("error", () => {});
      socket.write(Buffer.alloc(64 * 1024, 65));
    });
    await new Promise<void>((resolve) => flood.listen(0, "127.0.0.1", resolve));
    await expect(scanBytes(Buffer.from("clean"), { host: "127.0.0.1", port: (flood.address() as { port: number }).port }, 5000)).rejects.toThrow("more than a verdict");
    for (const socket of open) socket.destroy();
    await new Promise((resolve) => drip.close(resolve));
    await new Promise((resolve) => flood.close(resolve));
  });
});

describe("the upload check and the store, with the scan switched on", () => {
  it("refuse a named file before anything is written, scan a file once, and leave the desk's own bytes alone", async () => {
    // Scanner away means "store unscanned" here, so a test that stores files meanwhile is not refused.
    await saveSetting("malwareScan", { ...on, whenDown: "accept" });
    try {
      // The form's check gives the person a message.
      expect(await checkFiles([good(), bad(`p432-${RUN}-form.pdf`)])).toBe(`p432-${RUN}-form.pdf: the malware scanner found a threat in this file, so nothing was stored.`);
      // The limits still come first, and cost no scan.
      const seen = fake.seen.length;
      expect(await checkFiles([new File(["x"], "run.exe")])).toBe("run.exe: this file type is not allowed.");
      expect(fake.seen).toHaveLength(seen);

      // The store itself refuses what no form checked: nothing of the pair is written.
      await expect(saveFiles([good(), bad(`p432-${RUN}-store.pdf`)])).rejects.toBeInstanceOf(FileRefusedError);
      await expect(saveBuffer(`p432-${RUN}-buffer.pdf`, "application/pdf", Buffer.from(MARKER))).rejects.toMatchObject({ reason: "found" });

      // Checked by the form, then stored: one scan, not two.
      const file = good(`p432-${RUN}-once.txt`);
      const before = fake.seen.length;
      expect(await checkFiles([file])).toBeNull();
      const [kept] = await saveFiles([file]);
      stored.push(kept);
      expect(fake.seen).toHaveLength(before + 1);
      expect((await readStoredFile(kept.storageKey)).toString()).toBe("nothing wrong here");

      // A copy the desk makes of what it already holds is not sent to the scanner.
      const copy = await saveBuffer("copy.pdf", "application/pdf", Buffer.from(`own ${MARKER}`), { scan: false });
      stored.push(copy);
      expect(fake.seen).toHaveLength(before + 1);
    } finally {
      await saveSetting("malwareScan", was);
    }
  });
});

describe("incoming mail", () => {
  const mail = (id: string, files: { name: string; text: string }[]) => {
    const b = `p432-${RUN}-boundary`;
    const parts = files.flatMap((f) => [`--${b}`, "Content-Type: application/octet-stream", `Content-Disposition: attachment; filename="${f.name}"`, "Content-Transfer-Encoding: base64", "", Buffer.from(f.text).toString("base64")]);
    return Buffer.from(
      [`From: Someone <sender${MARK}>`, "To: support@servicedesk.test", `Subject: p432-${RUN} ${id}`, `Message-ID: <${id}-p432-${RUN}@int>`, "Date: Thu, 24 Dec 2026 08:00:00 +0000", "MIME-Version: 1.0", `Content-Type: multipart/mixed; boundary="${b}"`, "", `--${b}`, "Content-Type: text/plain", "", "Please see the files.", ...parts, `--${b}--`, ""].join("\r\n"),
    );
  };
  const kept = (id: string) => db.emailMessage.findUnique({ where: { messageId: `<${id}-p432-${RUN}@int>` } });

  it("keeps the mail and its clean file, and leaves out the file the scanner names", async () => {
    expect(await storeInbound(mail("mixed", [{ name: "report.txt", text: "all fine" }, { name: `p432-${RUN}-virus.bin`, text: `bad ${MARKER}` }]), "x", on)).toBe(true);
    const row = await kept("mixed");
    const headers = row!.headers as { attachments: StoredFile[]; skippedAttachments?: string[] };
    stored.push(...headers.attachments);
    expect(headers.attachments.map((f) => f.fileName)).toEqual(["report.txt"]);
    expect(headers.skippedAttachments).toEqual([`p432-${RUN}-virus.bin`]);
    expect(row!.textBody).toContain("Please see the files.");
    // Written down with where it came from.
    const entry = await db.auditLog.findFirstOrThrow({ where: { action: "malware.found", changes: { path: ["fileName"], equals: `p432-${RUN}-virus.bin` } } });
    expect((entry.changes as { from: string }).from).toBe(`a mail from sender${MARK}`);
  });

  it("is not kept at all while the scanner is away and files are to be refused: it stays in the mailbox", async () => {
    const source = mail("waits", [{ name: "report.txt", text: "all fine" }]);
    const waits = (await storeInbound(source, "x", { ...on, port: dead }).catch((e: unknown) => e)) as Error;
    expect(waits).toBeInstanceOf(MailWaitsError);
    // The text reaches a log: it names no subject and no sender.
    expect(waits.message).toBe("The malware scanner does not answer: a mail with files waits in the mailbox until it does.");
    expect(await kept("waits")).toBeNull();
    // Once the reading knows the scanner is away, the next mail with files waits without asking it.
    const before = fake.seen.length;
    await expect(storeInbound(mail("waits-too", [{ name: "a.txt", text: "fine" }]), "x", on, { away: true })).rejects.toBeInstanceOf(MailWaitsError);
    expect(fake.seen).toHaveLength(before);
    expect(await storeInbound(mail("plain-meanwhile", []), "x", { ...on, port: dead }, { away: true })).toBe(true);
    // The next reading, with the scanner back, takes it whole.
    expect(await storeInbound(source, "x", on)).toBe(true);
    const headers = (await kept("waits"))!.headers as { attachments: StoredFile[] };
    stored.push(...headers.attachments);
    expect(headers.attachments).toHaveLength(1);
    // A mail without files never asks the scanner.
    expect(await storeInbound(mail("plain", []), "x", { ...on, port: dead })).toBe(true);
  });

  it("reports nothing of a mail that has to wait, so a waiting mail is not reported once a minute", async () => {
    // Names the first file, then goes away before the second.
    const leaving = await startFakeScanner({ marker: MARKER, goneAfter: 1 });
    const source = mail("half", [{ name: `p432-${RUN}-half.bin`, text: `bad ${MARKER}` }, { name: "second.txt", text: "fine" }]);
    await expect(storeInbound(source, "x", { ...on, port: leaving.port })).rejects.toBeInstanceOf(MailWaitsError);
    await leaving.close();
    expect(leaving.seen).toHaveLength(1);
    expect(await kept("half")).toBeNull();
    expect(await db.auditLog.count({ where: { action: "malware.found", changes: { path: ["fileName"], equals: `p432-${RUN}-half.bin` } } })).toBe(0);
    // The scanner back, the mail is taken and the file reported, once.
    expect(await storeInbound(source, "x", on)).toBe(true);
    stored.push(...((await kept("half"))!.headers as { attachments: StoredFile[] }).attachments);
    expect(await db.auditLog.count({ where: { action: "malware.found", changes: { path: ["fileName"], equals: `p432-${RUN}-half.bin` } } })).toBe(1);
  });

  it("keeps the mail and leaves out a file the scanner cannot look at while it is there", async () => {
    const picky = await startFakeScanner({ marker: MARKER, errorOn: "CHOKE" });
    const name = `p432-${RUN}-odd.bin`;
    expect(await storeInbound(mail("odd", [{ name: "one.txt", text: "fine" }, { name, text: "CHOKE on this" }, { name: "two.txt", text: "fine too" }]), "x", { ...on, port: picky.port })).toBe(true);
    await picky.close();
    const headers = (await kept("odd"))!.headers as { attachments: StoredFile[]; skippedAttachments?: string[] };
    stored.push(...headers.attachments);
    expect(headers.attachments.map((f) => f.fileName)).toEqual(["one.txt", "two.txt"]);
    expect(headers.skippedAttachments).toEqual([name]);
    // Tried twice, then written down with the scanner's own words.
    expect(picky.seen).toHaveLength(4);
    const line = await db.systemLog.findFirstOrThrow({ where: { subModule: "Malware scan", action: "Not scanned", message: { contains: name } } });
    expect(line.message).toContain("tried twice. The file was left out and the mail was kept.");
    expect(line.probableCause).toContain("INSTREAM size limit exceeded");
  });

  it("keeps a picture inside the text as a file of the mail, never as bytes in the stored HTML", async () => {
    const b = `p432-${RUN}-related`;
    const picture = Buffer.from(`GIF89a ${MARKER}`);
    const source = Buffer.from(
      [
        `From: Someone <sender${MARK}>`,
        "To: support@servicedesk.test",
        `Subject: p432-${RUN} inline`,
        `Message-ID: <inline-p432-${RUN}@int>`,
        "MIME-Version: 1.0",
        `Content-Type: multipart/related; boundary="${b}"`,
        "",
        `--${b}`,
        "Content-Type: text/html; charset=utf-8",
        "",
        '<p>Look: <img src="cid:pic1"></p>',
        `--${b}`,
        "Content-Type: image/gif",
        "Content-ID: <pic1>",
        `Content-Disposition: inline; filename="p432-${RUN}-pic.gif"`,
        "Content-Transfer-Encoding: base64",
        "",
        picture.toString("base64"),
        `--${b}--`,
        "",
      ].join("\r\n"),
    );
    expect(await storeInbound(source, "x", on)).toBe(true);
    const row = (await kept("inline"))!;
    // The scanner named the picture: it is in no place of the kept mail.
    expect((row.headers as { skippedAttachments?: string[] }).skippedAttachments).toEqual([`p432-${RUN}-pic.gif`]);
    expect((row.headers as { attachments: StoredFile[] }).attachments).toEqual([]);
    expect(row.htmlBody).toContain("cid:pic1");
    expect(row.htmlBody).not.toContain("data:");
    expect(row.htmlBody).not.toContain(picture.toString("base64"));
  });
});

describe("Setup > Malware scan", () => {
  it("switches on only against a scanner that answers, and checks what is typed", async () => {
    const before = await getSetting("malwareScan");
    const refused = await saveScanSettings({ enabled: true, host: "127.0.0.1", port: String(dead), whenDown: "refuse" }, watcherId);
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining(`Nothing was changed: the scanner at 127.0.0.1:${dead} does not answer.`) });
    expect(await getSetting("malwareScan")).toEqual(before);

    for (const host of ["http://clamav", "clamav/path", "clam av", "", "a;b"]) {
      const result = await saveScanSettings({ enabled: false, host, port: "3310", whenDown: "refuse" }, watcherId);
      expect(result, host).toMatchObject({ ok: false, fieldErrors: { host: expect.any(Array) } });
    }
    expect(await saveScanSettings({ enabled: false, host: "clamav", port: "70000", whenDown: "sometimes" }, watcherId)).toMatchObject({ ok: false, fieldErrors: { port: expect.any(Array), whenDown: expect.any(Array) } });
    expect(await getSetting("malwareScan")).toEqual(before);

    try {
      const saved = await saveScanSettings({ enabled: true, host: "127.0.0.1", port: String(fake.port), whenDown: "accept" }, watcherId);
      expect(saved).toMatchObject({ ok: true, config: { enabled: true, port: fake.port, whenDown: "accept" } });
      const entry = await db.auditLog.findFirstOrThrow({ where: { actorId: watcherId, entityType: "Setting.malwareScan" }, orderBy: { createdAt: "desc" } });
      expect(entry.changes).toMatchObject({ enabled: true, host: "127.0.0.1" });
      expect((await scannerFacts()).scanner?.version).toBe("ClamAV 1.4.0");
    } finally {
      await saveSetting("malwareScan", was);
    }
    // Off again without asking the scanner anything: switching off never depends on it.
    expect(await saveScanSettings({ enabled: false, host: "127.0.0.1", port: String(dead), whenDown: "refuse" }, watcherId)).toMatchObject({ ok: true });
    await saveSetting("malwareScan", was);
  });

  it("tests the scanner with the standard test file and a clean one", async () => {
    expect(await testScanner(on)).toEqual({ ok: true, message: "The scanner works: ClamAV 1.4.0 found the test file (Eicar-Test-Signature) and passed a clean one." });
    const blind = await startFakeScanner({ mode: "blind" });
    expect(await testScanner({ ...on, port: blind.port })).toMatchObject({ ok: false, error: expect.stringContaining("did not recognise the standard test file") });
    await blind.close();
    expect(await testScanner({ ...on, port: dead })).toMatchObject({ ok: false, error: expect.stringContaining("cannot be reached") });
  });
});

describe("System status", () => {
  const now = new Date("2026-12-24T12:00:00Z");
  const facts = (over: Partial<Parameters<typeof malwareScanCheck>[0]> = {}) => ({ enabled: true, whenDown: "refuse" as const, version: "ClamAV 1.4.7", signatures: new Date("2026-12-24T06:00:00Z"), error: null, ...over });

  it("watches that the scanner answers and that its signatures are fresh", () => {
    expect(malwareScanCheck(facts({ enabled: false }), now)).toMatchObject({ key: "malwareScan", state: "off" });
    expect(malwareScanCheck(facts(), now)).toMatchObject({ state: "ok", detail: "ClamAV 1.4.7 looks at every file before it is stored. Its signatures are from today.", alert: "bell+mail" });
    expect(malwareScanCheck(facts({ version: null, signatures: null, error: "The malware scanner cannot be reached (ECONNREFUSED)." }), now)).toMatchObject({
      state: "problem",
      detail: "The malware scanner does not answer. Until it does, files are refused and incoming mails that carry files wait in the mailbox. The malware scanner cannot be reached (ECONNREFUSED).",
    });
    expect(malwareScanCheck(facts({ version: null, signatures: null, whenDown: "accept" }), now).detail).toContain("files are stored without a scan");
    const old = new Date(now.getTime() - (SIGNATURES_MAX_DAYS + 1) * 86_400_000);
    expect(malwareScanCheck(facts({ signatures: old }), now)).toMatchObject({ state: "problem", detail: expect.stringContaining(`signatures are ${SIGNATURES_MAX_DAYS + 1} days old`) });
    expect(malwareScanCheck(facts({ signatures: new Date(now.getTime() - SIGNATURES_MAX_DAYS * 86_400_000) }), now).state).toBe("ok");
    expect(malwareScanCheck(facts({ signatures: null }), now).state).toBe("ok");
  });

  it("asks the scanner nothing while scanning is off, and says why when it does not answer", async () => {
    expect(await scannerFacts({ ...on, enabled: false })).toMatchObject({ enabled: false, scanner: null, error: null });
    expect(await scannerFacts(on)).toMatchObject({ enabled: true, address: `127.0.0.1:${fake.port}`, scanner: { version: "ClamAV 1.4.0" }, error: null });
    expect(await scannerFacts({ ...on, port: dead })).toMatchObject({ scanner: null, error: expect.stringContaining("cannot be reached") });
  });
});

// A real ClamAV daemon, when one is given: CLAMD_TEST=127.0.0.1:3310 npx vitest run --config vitest.int.config.ts src/lib/phase432.int.test.ts
const REAL = /^([^:]+):(\d+)$/.exec(process.env.CLAMD_TEST ?? "");
describe("a real ClamAV scanner", () => {
  it.skipIf(!REAL)("names the standard test file, passes a clean one and says what it is", { timeout: 120_000 }, async () => {
    const at = { host: REAL![1], port: Number(REAL![2]) };
    expect((await scannerVersion(at)).version).toMatch(/^ClamAV \d/);
    expect(await scanBytes(testFile(), at)).toMatchObject({ clean: false, signature: expect.stringMatching(/eicar/i) });
    expect(await scanBytes(Buffer.alloc(5_000_000, 65), at)).toEqual({ clean: true });
    expect(await testScanner({ enabled: true, host: at.host, port: at.port, whenDown: "refuse" })).toMatchObject({ ok: true });
  });
});
