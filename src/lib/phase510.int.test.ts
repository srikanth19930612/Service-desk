// Phase 510: every login of a site in one place, and an upload that never keeps half a password.
// Thirty switches with one name are thirty logins; a login has a host name; a password that Excel
// changed is refused by its line, with nothing of it shown. Phase 512: in the desk's own format.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { FORMAT_COLUMNS } from "@/lib/vault/format";
import { previewOf, validateVaultWorkbook } from "@/lib/vault/import";
import { xlsx } from "@/lib/xlsx";

const P = "INTP510 ";
const HEAD = FORMAT_COLUMNS.map((c) => c.label);
const SITE = `${P}Site 1`;

async function cleanup() {
  await db.credential.deleteMany({ where: { systemName: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { name: { startsWith: P } } });
}
let siteId = "";
let customerId = "";
beforeAll(async () => {
  await cleanup();
  const site = await db.site.create({ data: { name: SITE, customer: { create: { name: `${P}Works` } } } });
  siteId = site.id;
  customerId = site.customerId!;
});
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

type Cell = string | number;
const row = (name: string, type: string, host: string, address: string, user: string, password: Cell): Cell[] => [SITE, type, name && `${P}${name}`, host, address, user, password, ""];
const check = (rows: Cell[][], headers = HEAD) => validateVaultWorkbook(xlsx([{ name: "Passwords", headers, rows }]), null);

describe("one site's logins from one file", () => {
  it("takes five servers, two storages, thirty switches and the video software", async () => {
    const lines = [
      ...Array.from({ length: 5 }, (_, i) => row("Server", "Server", `SRV-0${i + 1}`, `10.1.1.${i + 1}`, "administrator", `Srv-Pass-${i}`)),
      ...Array.from({ length: 2 }, (_, i) => row("Storage", "Storage", `NAS-0${i + 1}`, `10.1.2.${i + 1}`, "admin", `Nas-Pass-${i}`)),
      ...Array.from({ length: 30 }, (_, i) => row("Access switch", "Switch", "", `10.1.3.${i + 1}`, "admin", `Sw-Pass-${i}`)),
      row("Genetec Security Center", "Video management (VMS)", "VMS-01", "10.1.4.1", "admin", "Vms-Pass-1"),
    ];
    const { rows, error } = await check(lines);
    expect(error).toBeUndefined();
    expect(rows).toHaveLength(38);
    expect(rows.flatMap((r) => [...r.errors, ...r.remarks])).toEqual([]);
    expect(rows.every((r) => r.input.siteId === siteId && r.input.customerId === customerId && !r.kept)).toBe(true);
    expect(rows[37].input).toMatchObject({ kind: "vms", hostname: "VMS-01", address: "10.1.4.1" });
    expect(previewOf(rows[0])).toMatchObject({ hostname: "SRV-01", address: "10.1.1.1", username: "administrator", site: SITE });
    expect(JSON.stringify(rows.map(previewOf))).not.toContain("Pass-");
    // The same switch with another password is still said, and so is one named without its address; with the same password it counts once.
    const twice = await check([...lines, row("Access switch", "Switch", "", "10.1.3.7", "ADMIN", "x"), row("Storage", "Storage", "", "", "admin", "x"), row("Access switch", "Switch", "", "10.1.3.8", "admin", "Sw-Pass-7")]);
    expect(twice.rows.flatMap((r) => r.errors.map((e) => [r.line, e]))).toEqual([
      [40, "Line 15 has another password for this one. Keep the line that is right."],
      [41, "Line 7 has another password for this one. Keep the line that is right."],
    ]);
    expect(twice.rows.filter((r) => r.twice).map((r) => r.line)).toEqual([42]);
  });

  it("knows a login it already has by its host name or address, and adds another device beside it", async () => {
    await db.credential.create({ data: { systemName: `${P}Core switch`, kind: "switch", hostname: "SW-CORE-1", address: "10.1.5.1", username: "admin", siteId, customerId } });
    await db.credential.create({ data: { systemName: `${P}Old recorder`, kind: "camera", username: "admin", siteId, customerId } });
    const { rows } = await check([
      row("Core switch", "Switch", "sw-core-1", "10.1.5.1", "admin", "a"),
      row("Core switch", "Switch", "", "10.1.5.1", "Admin", "a"),
      row("Core switch", "Switch", "SW-CORE-2", "10.1.5.2", "admin", "a"),
      // Kept before host names, and with no address: the file says where it is; it is the same login.
      row("Old recorder", "Camera or recorder", "NVR-01", "10.1.5.9", "admin", "a"),
    ]);
    expect(rows.map((r) => r.kept)).toEqual([true, true, false, true]);
    expect(rows[2].remarks).toEqual([expect.stringMatching(/another host name or IP address/)]);
    expect(rows.flatMap((r) => r.errors)).toEqual([]);
  });

  it("takes the format's own column names, in any order, and a row named by its host name only", async () => {
    const { rows, error } = await check([["Dc-Pass-1", "administrator", "10.1.6.1", `${P}DC-01`, "", "Server", SITE]], ["Password", "User name", "IP address", "Host name", "Name", "Type", "Site"]);
    expect(error).toBeUndefined();
    expect(rows[0].errors).toEqual([]);
    expect(rows[0].input).toMatchObject({ systemName: `${P}DC-01`, hostname: `${P}DC-01`, address: "10.1.6.1", username: "administrator", password: "Dc-Pass-1", siteId });
    // Other column names, one column twice, or one too few: not the format.
    for (const [head, said] of [
      [["Site", "Type", "Server name", "Pwd"], /first line is not the column names/],
      [["Site", "Type", "Name", "Password", "Password"], /two columns "Password"/],
      [["Site", "Type", "Password"], /no column "Name"/],
      [["Site", "Type", "Name", "Password", "Rack"], /The format has no column "Rack"/],
    ] as const) {
      const other = await check([["a", "b", "c", "d", "e"]], [...head]);
      expect(other.error, head.join()).toMatch(/not in the desk's format/);
      expect(other.notes.join(), head.join()).toMatch(said);
    }
  });
});

describe("a password that Excel changed", () => {
  const said = async (password: Cell) => {
    const { rows } = await check([row("Gate", "Firewall", "", "10.0.0.1", "admin", password)]);
    expect(rows).toHaveLength(1);
    return rows[0];
  };

  it("is refused, and one that only looks a little like it is taken", async () => {
    for (const spoilt of ["#NAME?", "1.23E+15", "4E+12"]) expect((await said(spoilt)).errors, spoilt).toEqual([expect.stringMatching(/Excel took it/)]);
    for (const fine of ["#NAME", "1.23E+15x", "E+12", "1234567890123456", "007123"]) expect(await said(fine), fine).toMatchObject({ errors: [], remarks: [], input: { password: fine } });
    // Typed into a cell that is not Text, a number loses the 0 it began with: said beside it.
    expect(await said(7123)).toMatchObject({ errors: [], remarks: [expect.stringMatching(/If it began with 0/)] });
  });
});
