// Phase 510: every login of a site in one place, and an upload that never keeps half a password.
// Thirty switches with one name are thirty logins; a login has a host name; a line that cannot be
// taken apart safely is refused by its number, with nothing of it shown.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { previewOf, validateVaultImport, VAULT_IMPORT_COLUMNS } from "@/lib/vault/import";

const P = "INTP510 ";
const HEAD = VAULT_IMPORT_COLUMNS.join(",");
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

const row = (name: string, type: string, host: string, address: string, user: string, password: string) => [`${P}Works`, SITE, name && `${P}${name}`, type, host, address, "", user, password, "", "", ""].join(",");
const check = (lines: string[], head = HEAD) => validateVaultImport([head, ...lines].join("\r\n"), null);

describe("one site's logins from one file", () => {
  it("takes five servers, two storages, thirty switches and the video software", async () => {
    const lines = [
      ...Array.from({ length: 5 }, (_, i) => row("Server", "Server", `SRV-0${i + 1}`, `10.1.1.${i + 1}`, "administrator", `Srv-Pass-${i}`)),
      ...Array.from({ length: 2 }, (_, i) => row("Storage", "NAS", `NAS-0${i + 1}`, `10.1.2.${i + 1}`, "admin", `Nas-Pass-${i}`)),
      ...Array.from({ length: 30 }, (_, i) => row("Access switch", "Switch", "", `10.1.3.${i + 1}`, "admin", `Sw-Pass-${i}`)),
      row("Genetec Security Center", "Genetec", "VMS-01", "10.1.4.1", "admin", "Vms-Pass-1"),
    ];
    const { rows, error } = await check(lines);
    expect(error).toBeUndefined();
    expect(rows).toHaveLength(38);
    expect(rows.flatMap((r) => [...r.errors, ...r.remarks])).toEqual([]);
    expect(rows.every((r) => r.input.siteId === siteId && r.input.customerId === customerId && !r.kept)).toBe(true);
    expect(rows[37].input).toMatchObject({ kind: "vms", hostname: "VMS-01", address: "10.1.4.1" });
    expect(previewOf(rows[0])).toMatchObject({ hostname: "SRV-01", address: "10.1.1.1", username: "administrator", site: SITE });
    expect(JSON.stringify(rows.map(previewOf))).not.toContain("Pass-");
    // The same switch twice is still said, and so is one named without its address.
    const twice = await check([...lines, row("Access switch", "Switch", "", "10.1.3.7", "ADMIN", "x"), row("Storage", "NAS", "", "", "admin", "x")]);
    expect(twice.rows.flatMap((r) => r.errors.map((e) => [r.line, e]))).toEqual([39, 40].map((l) => [l + 1, "The same system and user name is on an earlier line of this file."]));
  });

  it("knows a login it already has by its host name or address, and adds another device beside it", async () => {
    await db.credential.create({ data: { systemName: `${P}Core switch`, kind: "switch", hostname: "SW-CORE-1", address: "10.1.5.1", username: "admin", siteId, customerId } });
    await db.credential.create({ data: { systemName: `${P}Old recorder`, kind: "camera", username: "admin", siteId, customerId } });
    const { rows } = await check([
      row("Core switch", "Switch", "sw-core-1", "10.1.5.1", "admin", "a"),
      row("Core switch", "Switch", "", "10.1.5.1", "Admin", "a"),
      row("Core switch", "Switch", "SW-CORE-2", "10.1.5.2", "admin", "a"),
      // Kept before host names, and with no address: the file says where it is; it is the same login.
      row("Old recorder", "NVR", "NVR-01", "10.1.5.9", "admin", "a"),
    ]);
    expect(rows.map((r) => r.kept)).toEqual([true, true, false, true]);
    expect(rows.map((r) => r.remarks.length)).toEqual([0, 0, 1, 0]);
    expect(rows[2].remarks[0]).toMatch(/another host name or address/);
    expect(rows.flatMap((r) => r.errors)).toEqual([]);
  });

  it("reads the headings people use, and a row named by its host name only", async () => {
    const { rows, error } = await check([`${SITE},${P}DC-01,10.1.6.1,administrator,Dc-Pass-1`], "Site,Hostname,IP Address,Username,Password");
    expect(error).toBeUndefined();
    expect(rows[0].errors).toEqual([]);
    expect(rows[0].input).toMatchObject({ systemName: `${P}DC-01`, hostname: `${P}DC-01`, address: "10.1.6.1", username: "administrator", password: "Dc-Pass-1", siteId });
    expect((await check(["a,b,c,d"], "System name,IP,Address,Password")).error).toBe('Two columns of this file are the "Address" column. Keep one of them.');
    expect((await check(["a,b"], "Address,Password")).error).toBe('The file has no "System name" column.');
  });
});

describe("a line that cannot be read safely", () => {
  const said = async (line: string) => {
    const { rows } = await check([line]);
    expect(rows).toHaveLength(1);
    return { errors: rows[0].errors, shown: JSON.stringify(previewOf(rows[0])), kept: JSON.stringify(rows[0].input) };
  };

  it("is refused when a comma cut the password in two, with neither half shown", async () => {
    const cut = await said(`${P}Works,${SITE},${P}Gate,Firewall,,10.0.0.1,,admin,Left-Half,Right-Half,,,`);
    expect(cut.errors).toEqual([expect.stringMatching(/^This line has 13 values, but the first line names 12 columns\./)]);
    for (const half of ["Left-Half", "Right-Half", "Gate", "admin"]) {
      expect(cut.shown).not.toContain(half);
      expect(cut.kept).not.toContain(half);
      expect(cut.errors.join()).not.toContain(half);
    }
    // In double quotes the same password arrives whole.
    const { rows } = await check([`${P}Works,${SITE},${P}Gate,Firewall,,10.0.0.1,,admin,"Left-Half,Right-Half",,,`]);
    expect(rows[0].errors).toEqual([]);
    expect(rows[0].input.password).toBe("Left-Half,Right-Half");
  });

  it("is refused when a letter was lost, or when Excel changed the password", async () => {
    const lost = await said(row("Gate", "Firewall", "", "10.0.0.1", "admin", "Pa\ufffdss-Lost"));
    expect(lost.errors).toEqual([expect.stringMatching(/^A letter on this line was lost/)]);
    expect(lost.shown + lost.kept).not.toContain("ss-Lost");
    for (const spoilt of ["#NAME?", "1.23E+15", "4E+12"]) expect((await said(row("Gate", "Firewall", "", "", "admin", spoilt))).errors).toEqual([expect.stringMatching(/Excel took it/)]);
    // A real password that only looks a little like it is taken.
    for (const fine of ["#NAME", "1.23E+15x", "E+12", "1234567890123456"]) expect((await said(row("Gate", "Firewall", "", "", "admin", fine))).errors).toEqual([]);
  });
});
