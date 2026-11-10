// Phase 87: Export Data — modules as CSV (zipped when several) or XLSX (a sheet per module), a
// created-date range, the exporter's own access, and the ZIP and XLSX writers underneath.
import { DateTime } from "luxon";
import { appTimeZone } from "@/lib/time";
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { deleteExport, ExportError, runExport } from "@/lib/data-export";
import { db } from "@/lib/db";
import { createRequest } from "@/lib/requests/service";
import { readStoredFile, storagePath } from "@/lib/storage";
import { columnName, xlsx } from "@/lib/xlsx";
import { crc32, zip } from "@/lib/zip";

const MARK = "@p87.int.test";
const P = "INTP87 ";
let admin: CurrentUser;
let ownOnly: CurrentUser;
let requesterId = "";

const viewer = (id: string, scope: "ALL" | "OWN"): CurrentUser => ({
  id,
  email: `x${MARK}`,
  name: "x",
  userType: "TECHNICIAN",
  siteId: null,
  groupIds: [],
  siteIds: [],
  grants: [
    { module: "requests", action: "view", scope },
    { module: "problems", action: "view", scope },
  ],
});

/** The entries of a stored ZIP: name and text, read from its central directory. */
function unzip(buf: Uint8Array) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = buf.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const out: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(at, true)).toBe(0x02014b50);
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 20, true);
    const nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(buf.subarray(at + 46, at + 46 + nameLen));
    const localNameLen = v.getUint16(local + 26, true);
    const data = buf.subarray(local + 30 + localNameLen, local + 30 + localNameLen + size);
    expect(crc32(data)).toBe(crc);
    out[name] = new TextDecoder().decode(data);
    at += 46 + nameLen;
  }
  return out;
}

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const jobs = await db.dataExport.findMany({ where: { createdById: { in: ids } }, select: { id: true } });
  for (const j of jobs) await deleteExport(j.id, ids[0]);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `admin${MARK}`, name: "P87 Admin", userType: "TECHNICIAN" } });
  const o = await db.user.create({ data: { email: `own${MARK}`, name: "P87 Own", userType: "TECHNICIAN" } });
  admin = viewer(a.id, "ALL");
  ownOnly = viewer(o.id, "OWN");
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P87 Requester" } })).id;
  const actor = { id: a.id, name: "P87 Admin", type: "user" as const };
  for (const s of ["Printer, jammed", 'Quote "this"']) await createRequest({ kind: "INCIDENT", subject: `${P}${s}`, requesterId }, actor, { source: "console" });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("writers", () => {
  it("compute CRC-32 and write ZIP entries that read back", () => {
    expect(crc32(new TextEncoder().encode("The quick brown fox jumps over the lazy dog"))).toBe(0x414fa339);
    expect(unzip(zip([{ name: "a.csv", data: "x\n" }, { name: "b/é.txt", data: "ok" }]))).toEqual({ "a.csv": "x\n", "b/é.txt": "ok" });
  });

  it("name columns and write a sheet per table with escaped text", () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
    const parts = unzip(xlsx([{ name: "A/B", headers: ["n", "t"], rows: [[1.5, "a & <b>"]] }, { name: "A/B", headers: ["x"], rows: [] }]));
    expect(parts["xl/workbook.xml"]).toContain('name="A B"');
    expect(parts["xl/workbook.xml"]).toContain('name="A B 2"');
    expect(parts["xl/worksheets/sheet1.xml"]).toContain("<v>1.5</v>");
    expect(parts["xl/worksheets/sheet1.xml"]).toContain("a &amp; &lt;b&gt;");
  });
});

describe("export jobs", () => {
  it("export one module as CSV, within a created-date range, quoted properly", async () => {
    // Today where the desk is: exports read dates in its time zone (not UTC).
    const today = DateTime.now().setZone(appTimeZone()).toISODate()!;
    const job = await runExport(admin, { modules: ["requests"], from: today, to: today, format: "CSV" });
    expect(job).toMatchObject({ status: "DONE", modules: ["requests"] });
    expect(job.fileName).toMatch(/^requests-.*\.csv$/);
    const text = (await readStoredFile(job.storageKey!)).toString("utf8");
    expect(text).toContain(`"${P}Printer, jammed"`);
    expect(text).toContain(`"${P}Quote ""this"""`);
    // Nothing was created in 2000.
    const old = await runExport(admin, { modules: ["requests"], from: "2000-01-01", to: "2000-01-02", format: "CSV" });
    expect((old.counts as Record<string, number>).requests).toBe(0);
  });

  it("zip several modules as CSV, or put them in one workbook", async () => {
    const csv = await runExport(admin, { modules: ["requests", "problems"], from: "", to: "", format: "CSV" });
    expect(csv.fileName).toMatch(/\.zip$/);
    expect(Object.keys(unzip(new Uint8Array(await readStoredFile(csv.storageKey!))))).toEqual(["requests.csv", "problems.csv"]);
    const book = await runExport(admin, { modules: ["requests", "problems"], from: "", to: "", format: "XLSX" });
    const parts = unzip(new Uint8Array(await readStoredFile(book.storageKey!)));
    expect(parts["xl/workbook.xml"]).toContain('name="Requests"');
    expect(parts["xl/worksheets/sheet1.xml"]).toContain(`${P}Printer, jammed`);
  });

  it("keep to the exporter's access, refuse what they cannot see, and delete with the file", async () => {
    const mine = await runExport(ownOnly, { modules: ["requests"], from: "", to: "", format: "CSV" });
    expect((await readStoredFile(mine.storageKey!)).toString("utf8")).not.toContain(P);
    await expect(runExport(ownOnly, { modules: ["assets"], from: "", to: "", format: "CSV" })).rejects.toBeInstanceOf(ExportError);
    await expect(runExport(admin, { modules: ["requests"], from: "2026-02-01", to: "2026-01-01", format: "CSV" })).rejects.toThrow(/ends before/);
    const path = storagePath(mine.storageKey!);
    expect(existsSync(path)).toBe(true);
    await deleteExport(mine.id, admin.id);
    expect(existsSync(path)).toBe(false);
    expect(await db.dataExport.findUnique({ where: { id: mine.id } })).toBeNull();
  });
});
