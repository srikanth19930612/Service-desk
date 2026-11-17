// Phase 193: Table settings' refresh frequency is each person's own, kept per list on their user
// record (the reference keeps it across reloads, apart for each list), alongside their columns.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { listColumnsFor, saveListColumns } from "@/lib/list-columns-store";
import { listRefreshFor, saveListRefresh } from "@/lib/list-refresh-store";

const MARK = "@p193.int.test";
const who = {} as Record<"ana" | "ben", { id: string }>;

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  for (const n of ["ana", "ben"] as const) who[n] = await db.user.create({ data: { email: `${n}${MARK}`, name: `P193 ${n}`, userType: "TECHNICIAN" }, select: { id: true } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("refresh frequency", () => {
  it("is Never until chosen, then kept per person and per list", async () => {
    expect(await listRefreshFor(who.ana.id, "projects")).toBe(0);
    await saveListRefresh(who.ana.id, "projects", 3);
    await saveListRefresh(who.ana.id, "projectMilestones", 30);
    expect(await listRefreshFor(who.ana.id, "projects")).toBe(3);
    expect(await listRefreshFor(who.ana.id, "projectMilestones")).toBe(30);
    // Another list, and another person, stay as they were.
    expect(await listRefreshFor(who.ana.id, "projectTasks")).toBe(0);
    expect(await listRefreshFor(who.ben.id, "projects")).toBe(0);
    // A new choice replaces the old; Never takes the list out of what is stored.
    await saveListRefresh(who.ana.id, "projects", 10);
    expect(await listRefreshFor(who.ana.id, "projects")).toBe(10);
    await saveListRefresh(who.ana.id, "projects", 0);
    expect(await listRefreshFor(who.ana.id, "projects")).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: who.ana.id }, select: { listRefresh: true } })).listRefresh).toEqual({ projectMilestones: 30 });
  });

  it("keeps both of two lists saved at the same moment", async () => {
    await Promise.all([saveListRefresh(who.ben.id, "changes", 5), saveListRefresh(who.ben.id, "releases", 15), saveListRefresh(who.ben.id, "purchases", 3)]);
    expect([await listRefreshFor(who.ben.id, "changes"), await listRefreshFor(who.ben.id, "releases"), await listRefreshFor(who.ben.id, "purchases")]).toEqual([5, 15, 3]);
  });

  it("leaves the person's columns alone, and their columns leave it alone", async () => {
    await saveListColumns(who.ben.id, "problems", ["status"]);
    await saveListRefresh(who.ben.id, "problems", 5);
    expect((await listColumnsFor(who.ben.id, "problems")).map((c) => c.key)).toEqual(["status"]);
    await saveListColumns(who.ben.id, "problems", null);
    expect(await listRefreshFor(who.ben.id, "problems")).toBe(5);
  });

  it("ignores what is stored that is not a choice, and a person who is gone", async () => {
    // Contracts have no Table settings (requests got theirs in Phase 213).
    await db.user.update({ where: { id: who.ben.id }, data: { listRefresh: { projects: 7, contracts: 5, problems: "10" } } });
    expect(await listRefreshFor(who.ben.id, "projects")).toBe(0);
    expect(await listRefreshFor(who.ben.id, "problems")).toBe(10);
    // Saving cleans it up.
    await saveListRefresh(who.ben.id, "changes", 3);
    expect((await db.user.findUniqueOrThrow({ where: { id: who.ben.id }, select: { listRefresh: true } })).listRefresh).toEqual({ problems: 10, changes: 3 });
    await expect(saveListRefresh("no-such-user", "projects", 5)).resolves.toBeUndefined();
    expect(await listRefreshFor("no-such-user", "projects")).toBe(0);
  });
});
