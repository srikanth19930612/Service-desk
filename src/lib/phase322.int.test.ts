// Phase 322: on problems, changes, releases and projects, someone who may delete the record may
// delete anyone's note on it, as on requests (Phase 318); everyone else deletes only their own.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { createProblem } from "@/lib/problems/service";
import { mayDeleteAnyNote } from "@/lib/work/access";
import { addNote, deleteNote, type Owner } from "@/lib/work/items";

const MARK = "@p322.int.test";
const P = "INTP322 ";
let author: { id: string; name: string; type: "user" };
let other: { id: string; name: string; type: "user" };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const problems = await db.problem.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = problems.map((p) => p.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.problem.deleteMany({ where: { id: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const make = async (key: string) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P322 ${key}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  author = await make("author");
  other = await make("other");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const person = (id: string, actions: string[]) =>
  ({ id, name: "P322", userType: "TECHNICIAN", groupIds: [], siteIds: [], grants: actions.map((action) => ({ module: "problems", action, scope: "ALL" })) as Grant[] }) as unknown as CurrentUser;

async function problemWithNote(title: string) {
  const p = await createProblem({ title: `${P}${title}` }, author);
  const owner: Owner = { kind: "problem", id: p.id };
  return { owner, note: await addNote(owner, "Checked the event log.", author) };
}

describe("deleting someone else's note on a problem", () => {
  it("is allowed to someone who may delete the problem, and recorded", async () => {
    const { owner, note } = await problemWithNote("Deleter");
    const deleter = person(other.id, ["view", "edit", "delete"]);
    expect(await mayDeleteAnyNote(deleter, owner)).toBe(true);
    await deleteNote(owner, note.id, other, { anyNote: await mayDeleteAnyNote(deleter, owner) });
    expect(await db.workNote.findUnique({ where: { id: note.id } })).toBeNull();
    expect(await db.auditLog.findMany({ where: { entityId: owner.id, action: "note.deleted" }, select: { actorId: true, changes: true } })).toEqual([{ actorId: other.id, changes: { detail: "Checked the event log." } }]);
  });

  it("is refused to someone who may only edit it, or may delete but not edit it", async () => {
    const { owner, note } = await problemWithNote("Editor");
    expect(await mayDeleteAnyNote(person(other.id, ["view", "edit"]), owner)).toBe(false);
    expect(await mayDeleteAnyNote(person(other.id, ["view", "delete"]), owner)).toBe(false);
    await expect(deleteNote(owner, note.id, other, { anyNote: false })).rejects.toThrow("You can only delete your own notes.");
    expect(await db.workNote.findUnique({ where: { id: note.id } })).not.toBeNull();
    // The author still deletes their own without the delete right.
    await deleteNote(owner, note.id, author);
    expect(await db.workNote.findUnique({ where: { id: note.id } })).toBeNull();
  });
});
