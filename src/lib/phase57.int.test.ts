import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addContractNote, cancelContract, composeDraft, contractConversations, sendContractEmail } from "@/lib/contracts/mails";
import { autoRenewContracts, contractState, raiseContractRequests, renewContract, saveContract, sendContractReminders } from "@/lib/contracts/service";
import { db } from "@/lib/db";

const MARK = "@p57.int.test";
const P = "INTP57 ";
const OUTSIDE = `vendor-desk${MARK}`;
let actor: { id: string; name: string; type: "user" };
let ownerId: string;
let ownerEmail: string;
let watcherId: string;
let watcherEmail: string;
let vendorId: string;
let silentVendorId: string;
const DAY = 86_400_000;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const contracts = await db.contract.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const ids = contracts.map((c) => c.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.contract.deleteMany({ where: { id: { in: ids }, renewedFromId: { not: null } } });
  await db.contract.deleteMany({ where: { id: { in: ids } } });
  await db.vendor.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const mails = (contractId: string, subject: RegExp) =>
  db.emailMessage.findMany({ where: { entityType: "Contract", entityId: contractId } }).then((rows) => rows.filter((m) => subject.test(m.subject)));

const contract = (name: string, extra: Record<string, unknown> = {}) =>
  saveContract(
    null,
    { name: `${P}${name}`, startDate: new Date(Date.now() - 300 * DAY), endDate: new Date(Date.now() + 5 * DAY), ownerId, vendorId, notifyUserIds: [watcherId, actor.id], emailsToNotify: [OUTSIDE], ...extra },
    actor,
  );

beforeAll(async () => {
  await cleanup();
  const tech = (n: string) => db.user.create({ data: { email: `${n}${MARK}`, name: `P57 ${n}`, userType: "TECHNICIAN" } });
  const a = await tech("actor");
  actor = { id: a.id, name: a.name, type: "user" };
  const o = await tech("owner");
  ownerId = o.id;
  ownerEmail = o.email;
  const w = await tech("watcher");
  watcherId = w.id;
  watcherEmail = w.email;
  vendorId = (await db.vendor.create({ data: { name: `${P}Acme`, contactName: "Ada Vendor", email: `sales${MARK}` } })).id;
  silentVendorId = (await db.vendor.create({ data: { name: `${P}No mail` } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("cancel contract", () => {
  it("needs a reason, ends reminders, requests and renewals, and tells the owner and the people to notify", async () => {
    const c = await contract("Printer care", { requestBeforeDays: 10, autoRenew: true, prolongationMonths: 12 });
    await expect(cancelContract(c.id, "  ", actor)).rejects.toThrow(/why/);
    await cancelContract(c.id, "Vendor went out of business.", actor);
    await expect(cancelContract(c.id, "Again", actor)).rejects.toThrow(/already canceled/);

    const row = await db.contract.findUniqueOrThrow({ where: { id: c.id } });
    expect(row.cancelReason).toBe("Vendor went out of business.");
    expect(contractState(row)).toBe("CANCELED");
    expect(await db.auditLog.count({ where: { entityId: c.id, action: "contract.canceled" } })).toBe(1);

    const sent = await mails(c.id, /Contract canceled/);
    const to = sent.flatMap((m) => m.toAddresses);
    expect(to.sort()).toEqual([ownerEmail, watcherEmail, OUTSIDE].sort());
    expect(to).not.toContain(`actor${MARK}`);
    // Technicians get the console link; the outside address only the text.
    const inside = sent.find((m) => m.toAddresses.includes(ownerEmail))!;
    const outside = sent.find((m) => m.toAddresses.includes(OUTSIDE))!;
    expect(inside.textBody).toContain(`/contracts/${c.id}`);
    expect(outside.textBody).not.toContain(`/contracts/${c.id}`);
    expect(outside.textBody).toContain("Vendor went out of business.");

    // None of the three jobs touch it, and it cannot be renewed by hand.
    await sendContractReminders();
    await raiseContractRequests();
    expect(await db.contract.findUniqueOrThrow({ where: { id: c.id }, select: { remindedForEnd: true, requestedForEnd: true } })).toEqual({ remindedForEnd: null, requestedForEnd: null });
    await expect(renewContract(c.id, new Date(Date.now() + 400 * DAY), actor)).rejects.toThrow(/canceled contract/);

    const ended = await contract("Ended copier", { startDate: new Date(Date.now() - 400 * DAY), endDate: new Date(Date.now() - DAY), autoRenew: true, prolongationMonths: 12 });
    await cancelContract(ended.id, "Not needed", actor);
    await autoRenewContracts();
    expect(await db.contract.count({ where: { renewedFromId: ended.id } })).toBe(0);
  });
});

describe("expiry reminder", () => {
  it("gives technicians the console link and outside addresses the text only", async () => {
    const c = await contract("Expiring scanner");
    await sendContractReminders();
    const sent = await mails(c.id, /ending soon/);
    expect(sent.flatMap((m) => m.toAddresses).sort()).toEqual([ownerEmail, watcherEmail, `actor${MARK}`, OUTSIDE].sort());
    expect(sent.find((m) => m.toAddresses.includes(OUTSIDE))!.textBody).not.toContain(`/contracts/${c.id}`);
    expect(sent.find((m) => m.toAddresses.includes(ownerEmail))!.textBody).toContain(`/contracts/${c.id}`);
  });
});

describe("contract notes", () => {
  it("keep the note and mail the owner and technicians, not the author or outside addresses", async () => {
    const c = await contract("Network support");
    await expect(addContractNote(c.id, " ", actor)).rejects.toThrow(/note/);
    await addContractNote(c.id, "Called the vendor about the renewal price.", actor);
    expect(await db.contractNote.count({ where: { contractId: c.id } })).toBe(1);
    const sent = await mails(c.id, /Note on/);
    expect(sent.flatMap((m) => m.toAddresses).sort()).toEqual([ownerEmail, watcherEmail].sort());
    expect(sent[0].textBody).toContain("Called the vendor about the renewal price.");

    const feed = await contractConversations(c.id);
    expect(feed.map((i) => i.kind).sort()).toEqual(["email", "note"]);
    expect(feed.find((i) => i.kind === "note")).toMatchObject({ who: actor.name, body: "Called the vendor about the renewal price." });
  });
});

describe("auto renewal mail", () => {
  it("goes out once when the job renews, and not when someone renews by hand", async () => {
    const auto = await contract("Auto renewed", { startDate: new Date(Date.now() - 400 * DAY), endDate: new Date(Date.now() - DAY), autoRenew: true, prolongationMonths: 6 });
    await autoRenewContracts();
    await autoRenewContracts();
    const renewal = await db.contract.findFirstOrThrow({ where: { renewedFromId: auto.id } });
    const sent = await mails(renewal.id, /Renewed automatically/);
    expect(sent.flatMap((m) => m.toAddresses).sort()).toEqual([ownerEmail, watcherEmail, `actor${MARK}`, OUTSIDE].sort());

    const manual = await contract("Renewed by hand");
    const next = await renewContract(manual.id, new Date(Date.now() + 400 * DAY), actor);
    expect(await mails(next.id, /Renewed automatically/)).toHaveLength(0);
  });
});

describe("email the owner and the vendor", () => {
  it("prefill from the templates and go only to the contract's own owner or vendor", async () => {
    const c = await contract("Laptop leasing");
    const draft = await composeDraft(c.id, "vendor");
    expect(draft.to).toEqual({ name: "Ada Vendor", email: `sales${MARK}` });
    expect(draft.body).toContain("Hello Ada Vendor");
    expect(draft.subject).toContain("Laptop leasing");
    expect((await composeDraft(c.id, "owner")).to?.email).toBe(ownerEmail);

    await expect(sendContractEmail(c.id, "vendor", { subject: "", body: "x" }, actor)).rejects.toThrow(/highlighted/);
    await sendContractEmail(c.id, "vendor", { subject: "Renewal quote", body: "Please send the quote for next year." }, actor);
    const [m] = await mails(c.id, /Renewal quote/);
    expect(m.toAddresses).toEqual([`sales${MARK}`]);
    expect(await db.auditLog.count({ where: { entityId: c.id, action: "contract.emailed_vendor" } })).toBe(1);

    const quiet = await contract("No vendor mail", { vendorId: silentVendorId });
    await expect(sendContractEmail(quiet.id, "vendor", { subject: "Hi", body: "Hi" }, actor)).rejects.toThrow(/no email address/);
    await db.user.update({ where: { id: ownerId }, data: { isActive: false } });
    try {
      await expect(sendContractEmail(quiet.id, "owner", { subject: "Hi", body: "Hi" }, actor)).rejects.toThrow(/no active owner/);
    } finally {
      await db.user.update({ where: { id: ownerId }, data: { isActive: true } });
    }
  });
});
