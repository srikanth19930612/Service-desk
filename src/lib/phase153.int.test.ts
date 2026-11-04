// Phase 153: contracts saved as drafts trigger nothing until marked active; the list's views are
// the reference's, read from its own sample contracts; deleted contracts wait in a trash that
// restores them or deletes them for good, and empties itself after 30 days.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelContract } from "@/lib/contracts/mails";
import {
  autoRenewContracts,
  contractTrashWhereFor,
  contractWhereFor,
  deleteContractForever,
  markContractActive,
  purgeTrashedContracts,
  renewContract,
  restoreContract,
  saveContract,
  sendContractReminders,
  trashContract,
} from "@/lib/contracts/service";
import { contractViewWhere, CONTRACT_VIEWS, type ContractView } from "@/lib/contracts/views";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";

const MARK = "@p153.int.test";
const P = "INTP153 ";
const DAY = 86_400_000;
let actor: { id: string; name: string; type: "user" };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const contracts = await db.contract.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const ids = contracts.map((c) => c.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.contract.deleteMany({ where: { id: { in: ids }, renewedFromId: { not: null } } });
  await db.contract.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const at = (days: number) => new Date(Date.now() + days * DAY);
const contract = (name: string, startDays: number, endDays: number | null, extra: Record<string, unknown> = {}, draft = false) =>
  saveContract(null, { name: `${P}${name}`, startDate: at(startDays), endDate: endDays === null ? null : at(endDays), ...extra }, actor, { draft });

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `actor${MARK}`, name: "P153 Actor", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("contract views", () => {
  it("hold what the reference's views hold", async () => {
    // The reference's sample contracts, as they stood on 4 November 2026.
    await contract("CON-1 Dell Support", 365 * 40, 365 * 90, {}, true);
    await contract("CON-2 Instant Ink", -22, null);
    await contract("CON-3 Care Pack", -138, -21);
    await contract("CON-4 Warranty Extension", 365 * 50, 365 * 100);
    await contract("CON-5 Annual Maintenance", 365 * 60, 365 * 100);
    await contract("CON-6 Care Plus", -198, null);
    // And one of each window the samples leave empty.
    await contract("Ended 3 days ago", -100, -3);
    await contract("Ends in 5 days", -100, 5);
    await contract("Ends in 20 days", -100, 20);
    const gone = await contract("Canceled", -100, 200);
    await cancelContract(gone.id, "Vendor closed", actor);
    const old = await contract("Renewed", -400, -40);
    await renewContract(old.id, at(300), actor);

    const now = new Date();
    const scope = contractWhereFor({ id: actor.id, grants: [{ module: "contracts", action: "view", scope: "ALL" }] as Grant[], groupIds: [], siteIds: [] }, "view")!;
    const names = async (view: Exclude<ContractView, "trash">) =>
      (await db.contract.findMany({ where: { AND: [scope, { name: { startsWith: P } }, contractViewWhere(view, now)] }, orderBy: { name: "asc" }, select: { name: true } })).map((c) => c.name.slice(P.length));
    const samples = async (view: Exclude<ContractView, "trash">) => (await names(view)).filter((n) => n.startsWith("CON-")).map((n) => n.split(" ")[0]);

    expect(await samples("all")).toEqual(["CON-1", "CON-2", "CON-3", "CON-4", "CON-5", "CON-6"]);
    expect(await samples("open")).toEqual(["CON-2", "CON-6"]);
    expect(await samples("expired")).toEqual(["CON-3"]);
    expect(await samples("upcoming")).toEqual(["CON-4", "CON-5"]);
    expect(await samples("draft")).toEqual(["CON-1"]);
    expect(await samples("expired_7")).toEqual([]);
    expect(await samples("expiring_30")).toEqual([]);
    expect(await samples("canceled")).toEqual([]);

    expect(await names("expired_7")).toEqual(["Ended 3 days ago"]);
    expect(await names("expiring_7")).toEqual(["Ends in 5 days"]);
    expect(await names("expiring_30")).toEqual(["Ends in 20 days", "Ends in 5 days"]);
    expect(await names("canceled")).toEqual(["Canceled"]);
    // The renewed contract leaves All Contracts; its renewal and the "including renewed" view keep it.
    expect((await names("all")).filter((n) => n === "Renewed")).toHaveLength(1);
    expect((await names("with_renewed")).filter((n) => n === "Renewed")).toHaveLength(2);
    expect(Object.keys(CONTRACT_VIEWS)).toHaveLength(10);
  });
});

describe("draft contracts", () => {
  it("trigger no reminder or renewal, and cannot be renewed or canceled", async () => {
    const ending = await contract("Draft ending", -100, 3, { notifyDaysBefore: 30 }, true);
    const ended = await contract("Draft ended", -100, -2, { autoRenew: true, prolongationMonths: 6 }, true);
    await sendContractReminders();
    await autoRenewContracts();
    expect((await db.contract.findUniqueOrThrow({ where: { id: ending.id } })).remindedForEnd).toBeNull();
    expect(await db.contract.count({ where: { renewedFromId: ended.id } })).toBe(0);
    await expect(renewContract(ending.id, at(400), actor)).rejects.toThrow(/draft/);
    await expect(cancelContract(ending.id, "No longer needed", actor)).rejects.toThrow(/draft/);
  });

  it("become active by Mark as Active or a plain save, unless the end date has passed", async () => {
    const d = await contract("Draft to activate", 10, 400, {}, true);
    await markContractActive(d.id, actor);
    expect((await db.contract.findUniqueOrThrow({ where: { id: d.id } })).isDraft).toBe(false);
    await expect(markContractActive(d.id, actor)).rejects.toThrow(/already active/);

    const late = await contract("Draft too late", -100, -2, {}, true);
    await expect(markContractActive(late.id, actor)).rejects.toThrow(/end date has passed/);
    // Save Draft keeps it a draft; Save makes it active, once its end date is ahead again.
    const input = { name: `${P}Draft too late`, startDate: at(-100), endDate: at(-2) };
    await saveContract(late.id, input, actor, { draft: true });
    await expect(saveContract(late.id, input, actor)).rejects.toThrow(/end date has passed/);
    await saveContract(late.id, { ...input, endDate: at(60) }, actor);
    expect((await db.contract.findUniqueOrThrow({ where: { id: late.id } })).isDraft).toBe(false);
    expect(await db.auditLog.count({ where: { entityId: { in: [d.id, late.id] }, action: "contract.activated" } })).toBe(2);
  });
});

describe("the contract trash", () => {
  it("restores, deletes for good, and empties itself after 30 days", async () => {
    const a = await contract("Trash restore", -10, 300);
    const b = await contract("Trash forever", -10, 300);
    const c = await contract("Trash old", -10, 300);
    const live = await contract("Not trashed", -10, 300);
    for (const x of [a, b, c]) await trashContract(x.id, actor);
    const trash = contractTrashWhereFor({ id: actor.id, grants: [{ module: "contracts", action: "delete", scope: "ALL" }] as Grant[], groupIds: [], siteIds: [] })!;
    const inTrash = async () => (await db.contract.findMany({ where: { AND: [trash, { name: { startsWith: `${P}Trash` } }] }, orderBy: { name: "asc" }, select: { name: true } })).map((x) => x.name.slice(P.length));
    expect(await inTrash()).toEqual(["Trash forever", "Trash old", "Trash restore"]);
    // Only someone who may delete contracts sees the trash.
    expect(contractTrashWhereFor({ id: actor.id, grants: [{ module: "contracts", action: "view", scope: "ALL" }] as Grant[], groupIds: [], siteIds: [] })).toBeNull();

    await restoreContract(a.id, actor);
    await deleteContractForever(b.id, actor);
    await expect(deleteContractForever(live.id, actor)).rejects.toThrow(/in the trash/);
    await db.contract.update({ where: { id: c.id }, data: { deletedAt: new Date(Date.now() - 31 * DAY) } });
    expect(await purgeTrashedContracts()).toBeGreaterThanOrEqual(1);
    expect(await inTrash()).toEqual([]);
    expect(await db.contract.findUnique({ where: { id: a.id }, select: { isDeleted: true, deletedAt: true } })).toEqual({ isDeleted: false, deletedAt: null });
    expect(await db.contract.count({ where: { id: { in: [b.id, c.id] } } })).toBe(0);
  });
});
