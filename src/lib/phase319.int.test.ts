// Phase 319: notes on problems, changes, releases and projects can be edited by their author, as
// requests' notes since Phase 318; a locked closed change keeps its notes, deletions included; the
// history records the text before and after, and what a deletion took.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createChange, type ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";
import { addNote, deleteNote, editNote, workNoteExcerpt, type Owner } from "@/lib/work/items";

const MARK = "@p319.int.test";
const P = "INTP319 ";
let author: ChangeActor;
let other: ChangeActor;
let savedItsm: Awaited<ReturnType<typeof getSetting<"itsm">>>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const changes = await db.change.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = changes.map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.change.deleteMany({ where: { id: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  savedItsm = await getSetting("itsm");
  const make = async (key: string) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P319 ${key}`, userType: "TECHNICIAN" } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  author = await make("author");
  other = await make("other");
});

afterAll(async () => {
  await saveSetting("itsm", savedItsm);
  await cleanup();
  await db.$disconnect();
});

async function changeWithNote(title: string, body = "Checked the backup.") {
  const standard = (await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } })).id;
  const change = (await createChange({ title: `${P}${title}`, workflowId: standard }, author, { canChooseWorkflow: true })).change;
  const owner: Owner = { kind: "change", id: change.id };
  const note = await addNote(owner, body, author);
  return { owner, note };
}
const history = (id: string, action: string) => db.auditLog.findMany({ where: { entityType: "Change", entityId: id, action }, select: { changes: true } });
const bodyOf = async (id: string) => (await db.workNote.findUnique({ where: { id } }))?.body;

describe("editing a record's note", () => {
  it("lets its author change the text, recorded with before and after", async () => {
    const { owner, note } = await changeWithNote("Backup");
    await editNote(owner, note.id, "  Checked the backup twice.  ", author);
    expect(await bodyOf(note.id)).toBe("Checked the backup twice.");
    expect(await history(owner.id, "note.edited")).toEqual([{ changes: { changes: [{ field: "note", label: "Note", from: "Checked the backup.", to: "Checked the backup twice." }] } }]);
    // The same text again records nothing.
    await editNote(owner, note.id, "Checked the backup twice.", author);
    expect(await history(owner.id, "note.edited")).toHaveLength(1);
  });

  it("refuses someone else's note, an empty or too long text, and another record's note", async () => {
    const { owner, note } = await changeWithNote("Others");
    await expect(editNote(owner, note.id, "Mine now", other)).rejects.toThrow("You can only edit your own notes.");
    await expect(editNote(owner, note.id, "   ", author)).rejects.toMatchObject({ fieldErrors: { body: ["Write a note first."] } });
    await expect(editNote(owner, note.id, "x".repeat(20_001), author)).rejects.toMatchObject({ fieldErrors: { body: ["Keep notes under 20,000 characters."] } });
    const elsewhere = await changeWithNote("Elsewhere");
    await expect(editNote(elsewhere.owner, note.id, "Moved", author)).rejects.toThrow("That note no longer exists.");
    expect(await bodyOf(note.id)).toBe("Checked the backup.");
  });
});

describe("a locked closed change's notes", () => {
  it("can be neither edited nor deleted, while an open change's can", async () => {
    const { owner, note } = await changeWithNote("Closed");
    await saveSetting("itsm", { ...savedItsm, lockClosedChanges: true });
    await db.change.update({ where: { id: owner.id }, data: { completedAt: new Date() } });
    const closed = "This change is closed: its tasks, notes and time can no longer change.";
    await expect(editNote(owner, note.id, "Changed", author)).rejects.toThrow(closed);
    await expect(deleteNote(owner, note.id, author)).rejects.toThrow(closed);
    expect(await bodyOf(note.id)).toBe("Checked the backup.");
    await saveSetting("itsm", { ...savedItsm, lockClosedChanges: false });
    await deleteNote(owner, note.id, author);
    expect(await bodyOf(note.id)).toBeUndefined();
    expect(await history(owner.id, "note.deleted")).toEqual([{ changes: { detail: "Checked the backup." } }]);
  });

  it("cut a long note for the history", () => {
    expect(workNoteExcerpt("x".repeat(400))).toHaveLength(300);
    expect(workNoteExcerpt("short")).toBe("short");
  });
});
