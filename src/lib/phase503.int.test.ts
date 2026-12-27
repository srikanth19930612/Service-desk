// Phase 503: what an administrator may now set: the file limits, how long a sign-in lasts, how long a
// password is, and a customer's own logo and colour in the portal.
import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { passwordTooShort } from "@/lib/auth/password";
import { sessionLimits, sessionOver } from "@/lib/auth/session-limits";
import { customerLookOf, readCustomerLogo, saveCustomerLook } from "@/lib/customers/look";
import { deleteCustomer } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { getSetting, saveSetting, SETTINGS } from "@/lib/settings";
import { checkFiles, storageRoot } from "@/lib/storage";

const MARK = "@p503.int.test";
const NAME = "INTP503 ";
const MB = 1024 * 1024;
const file = (name: string, mb: number) => new File([new Uint8Array(Math.round(mb * MB))], name);
const png = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);
const id = {} as Record<"own" | "other" | "person" | "colleague" | "tech", string>;
let before: { files: Awaited<ReturnType<typeof files>>; signIn: Awaited<ReturnType<typeof signIn>> };
const files = () => getSetting("fileRules");
const signIn = () => getSetting("signInRules");

async function cleanup() {
  await db.auditLog.deleteMany({ where: { actor: { email: { endsWith: MARK } } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.customer.deleteMany({ where: { name: { startsWith: NAME } } });
}
beforeAll(async () => {
  await cleanup();
  before = { files: await files(), signIn: await signIn() };
  id.own = (await db.customer.create({ data: { name: `${NAME}Own` } })).id;
  id.other = (await db.customer.create({ data: { name: `${NAME}Other` } })).id;
  const person = async (key: string, customerId: string | null, userType: "REQUESTER" | "TECHNICIAN" = "REQUESTER") => (await db.user.create({ data: { email: `${key}${MARK}`, name: `P503 ${key}`, userType, customerId } })).id;
  id.person = await person("person", id.own);
  id.colleague = await person("colleague", id.other);
  id.tech = await person("tech", id.own, "TECHNICIAN");
});
afterAll(async () => {
  await saveSetting("fileRules", before.files);
  await saveSetting("signInRules", before.signIn);
  await cleanup();
  await db.$disconnect();
});

describe("the file rules", () => {
  it("start as they were: ten files, 10 MB each, 25 MB together", () => {
    expect(SETTINGS.fileRules.parse({})).toEqual({ maxFiles: 10, maxFileMb: 10, maxTotalMb: 25, alsoBlocked: "" });
  });
  it("hold what was set, and never let a program through", async () => {
    await saveSetting("fileRules", { maxFiles: 2, maxFileMb: 3, maxTotalMb: 4, alsoBlocked: "zip, .RAR" });
    expect(await checkFiles([file("a.txt", 1), file("b.txt", 1)])).toBeNull();
    expect(await checkFiles([file("a.txt", 0.1), file("b.txt", 0.1), file("c.txt", 0.1)])).toBe("Attach at most 2 files.");
    expect(await checkFiles([file("a.txt", 3.5)])).toBe("a.txt is larger than 3 MB.");
    expect(await checkFiles([file("a.txt", 2.5), file("b.txt", 2)])).toBe("Attachments are larger than 4 MB in total.");
    expect(await checkFiles([file("x.ZIP", 0.1)])).toBe("x.ZIP: this file type is not allowed.");
    expect(await checkFiles([file("x.rar", 0.1)])).toBe("x.rar: this file type is not allowed.");
    expect(await checkFiles([file("x.exe", 0.1)])).toBe("x.exe: this file type is not allowed.");
  });
  it("cannot go beyond what the server takes, and take only file endings", () => {
    for (const bad of [{ maxTotalMb: 26 }, { maxFileMb: 100 }, { maxFiles: 0 }, { alsoBlocked: "zip, <b>" }]) expect([bad, SETTINGS.fileRules.safeParse(bad).success]).toEqual([bad, false]);
  });
});

describe("the sign-in rules", () => {
  it("start as they were, and cannot be made weak", () => {
    expect(SETTINGS.signInRules.parse({})).toEqual({ idleHours: 12, maxDays: 7, minPassword: 12 });
    for (const bad of [{ minPassword: 8 }, { idleHours: 48 }, { idleHours: 0 }, { maxDays: 90 }]) expect([bad, SETTINGS.signInRules.safeParse(bad).success]).toEqual([bad, false]);
  });
  it("end a sign-in made before they were tightened", async () => {
    const now = Date.now();
    const ago = (h: number) => new Date(now - h * 3_600_000);
    const session = { createdAt: ago(30), lastSeenAt: ago(3), expiresAt: new Date(now + 9 * 3_600_000) };
    await saveSetting("signInRules", { idleHours: 12, maxDays: 7, minPassword: 12 });
    expect(sessionOver(session, await sessionLimits(), now)).toBe(false);
    await saveSetting("signInRules", { idleHours: 2, maxDays: 7, minPassword: 12 });
    expect(sessionOver(session, await sessionLimits(), now)).toBe(true);
    await saveSetting("signInRules", { idleHours: 12, maxDays: 1, minPassword: 12 });
    expect(sessionOver(session, await sessionLimits(), now)).toBe(true);
  });
  it("ask for the length set", async () => {
    await saveSetting("signInRules", { idleHours: 12, maxDays: 7, minPassword: 16 });
    expect(await passwordTooShort("abcdefghijk12")).toBe("Use at least 16 characters.");
    expect(await passwordTooShort("abcdefghijklmn12")).toBeNull();
  });
});

describe("a customer's look", () => {
  const onDisk = (key: string) => existsSync(path.join(storageRoot(), key));
  const keyOf = async (customerId: string) => (await db.customer.findUniqueOrThrow({ where: { id: customerId }, select: { logoKey: true } })).logoKey;

  it("shows to its own requesters alone, while the customer is active", async () => {
    await saveCustomerLook(id.tech, id.own, { accent: "teal", logo: { name: "logo.png", data: png(1) }, removeLogo: false });
    expect(await customerLookOf(id.person)).toEqual({ id: id.own, logoKey: await keyOf(id.own), accent: "teal" });
    expect(await customerLookOf(id.colleague)).toEqual({ id: id.other, logoKey: null, accent: null });
    expect(await customerLookOf(id.tech)).toBeNull();
    expect((await readCustomerLogo(id.own))?.type).toBe("image/png");
    await db.customer.update({ where: { id: id.own }, data: { isActive: false } });
    expect(await customerLookOf(id.person)).toBeNull();
    await db.customer.update({ where: { id: id.own }, data: { isActive: true } });
  });

  it("keeps one file: a new logo replaces the old, and the box takes it away", async () => {
    const first = (await keyOf(id.own))!;
    expect(onDisk(first)).toBe(true);
    await saveCustomerLook(id.tech, id.own, { accent: "", logo: { name: "logo.png", data: png(2) }, removeLogo: false });
    const second = (await keyOf(id.own))!;
    expect([onDisk(first), onDisk(second)]).toEqual([false, true]);
    await saveCustomerLook(id.tech, id.own, { accent: "rose", logo: null, removeLogo: false });
    expect(await keyOf(id.own)).toBe(second);
    await saveCustomerLook(id.tech, id.own, { accent: "rose", logo: null, removeLogo: true });
    expect([await keyOf(id.own), onDisk(second)]).toEqual([null, false]);
  });

  it("refuses what is not a picture, too large, or no colour of ours", async () => {
    const save = (over: object) => saveCustomerLook(id.tech, id.own, { accent: "", logo: null, removeLogo: false, ...over });
    await expect(save({ logo: { name: "logo.png", data: new TextEncoder().encode("<svg onload=alert(1)>") } })).rejects.toThrow("Use a PNG, JPEG, GIF or WebP image.");
    await expect(save({ logo: { name: "logo.png", data: new Uint8Array(513 * 1024) } })).rejects.toThrow("The logo is larger than 512 KB.");
    await expect(save({ accent: "url(x)" })).rejects.toThrow("Choose one of the colours.");
  });

  it("goes with the customer when it is deleted", async () => {
    const gone = (await db.customer.create({ data: { name: `${NAME}Gone` } })).id;
    await saveCustomerLook(id.tech, gone, { accent: "", logo: { name: "logo.png", data: png(3) }, removeLogo: false });
    const key = (await keyOf(gone))!;
    expect(await deleteCustomer(id.tech, gone)).toEqual({ ok: true });
    expect(onDisk(key)).toBe(false);
  });
});