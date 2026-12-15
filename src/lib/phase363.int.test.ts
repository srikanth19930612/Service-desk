// Phase 363: asset self-audit in the portal. An open audit may ask the people who hold its assets to
// confirm them: on their Assets tab each of their own assets in it carries a question, answered
// Audited (they have it) or Missing, with an optional short note. Only the person an asset is
// assigned to right now answers for it (by the rule of "My assets"); a technician's mark replaces a
// holder's answer and settles the item; closing still turns what nobody checked into missing.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { answerAudit } from "@/app/portal/assets/actions";
import { answerAsHolder, auditCounts, closeAudit, HOLDER_NOTE_MAX, holderCounts, markFound, setAskHolders, setItemStatus, startAudit } from "@/lib/assets/audits";
import { hashToken } from "@/lib/auth/session-token";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { AUDIT_WORDS, auditQuestionState, auditsWaiting, departmentAssets, myAssets, myAuditQuestions, oversight, teamAssets } from "@/lib/portal-assets";

// The action reads the signed-in person from the session cookie. Here the test hands over the
// cookie of a real session row, so the real session check runs, and a redirect is thrown to be read.
const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@p363.int.test";
const P = "INTP363 ";
const NOT_YOURS = { error: "This asset is not waiting for your answer." };
type Person = "alice" | "bob" | "head" | "manager";
const tokens: Record<string, string> = {};
const ids = {} as Record<Person | "tech", string>;
let siteId = "";
let productId = "";
let stateId = "";
let dept = "";
// The site's assets: two of Alice's, one of Bob's, one nobody holds.
let laptop = { id: "", tag: "" };
let phone = { id: "", tag: "" };
let dock = { id: "", tag: "" };
let screen = { id: "", tag: "" };

const signedInAs = (key: Person | "nobody") => (jar.token = key === "nobody" ? "" : tokens[key]);
const techUser = (): CurrentUser => ({
  id: ids.tech,
  email: `tech${MARK}`,
  name: "P363 Tech",
  userType: "TECHNICIAN",
  siteId: null,
  groupIds: [],
  siteIds: [],
  grants: (["view", "edit", "create"] as const).map((action) => ({ module: "assets", action, scope: "ALL" as const })),
});
const techActor = () => ({ id: ids.tech, name: "P363 Tech", type: "user" as const });

/** Posts the portal's answer form as whoever is signed in. */
const post = (itemId: string, fields: [string, FormDataEntryValue][]) => {
  const f = new FormData();
  for (const [k, v] of fields) f.append(k, v);
  return answerAudit(itemId, undefined, f);
};
const answer = (who: Person | "nobody", itemId: string, value: string, note?: string) => {
  signedInAs(who);
  return post(itemId, [["answer", value], ...(note === undefined ? [] : ([["note", note]] as [string, string][]))]);
};

let n = 0;
/** An audit of the site, with the switch on or off, and its item per asset. */
async function audit(askHolders: boolean, name = `audit ${++n}`) {
  const a = await startAudit(techUser(), { name: `${P}${name}`, siteId, ...(askHolders ? { askHolders: true } : {}) }, techActor());
  const items = await db.assetAuditItem.findMany({ where: { auditId: a.id }, select: { id: true, assetId: true } });
  const of = (asset: { id: string }) => items.find((i) => i.assetId === asset.id)!.id;
  return { id: a.id, name: a.name, askHolders: a.askHolders, laptop: of(laptop), phone: of(phone), dock: of(dock), screen: of(screen) };
}
const item = (id: string) => db.assetAuditItem.findUniqueOrThrow({ where: { id } });
const notices = (who: Person | "tech") => db.notification.findMany({ where: { userId: ids[who], entityType: "AssetAudit" }, orderBy: { createdAt: "asc" } });
const history = (assetId: string) =>
  db.auditLog
    .findMany({ where: { entityType: "Asset", entityId: assetId, action: "asset.audited" }, orderBy: { createdAt: "asc" } })
    .then((rows) => rows.map((r) => ({ actorId: r.actorId, ...(r.changes as { title: string; detail?: string }) })));

async function clearAudits() {
  const audits = (await db.assetAudit.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((a) => a.id);
  await db.auditLog.deleteMany({ where: { entityType: "AssetAudit", entityId: { in: audits } } });
  await db.notification.deleteMany({ where: { entityType: "AssetAudit", entityId: { in: audits } } });
  await db.assetAudit.deleteMany({ where: { id: { in: audits } } });
}

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const assets = (await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((a) => a.id);
  await clearAudits();
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: assets } }, { actorId: { in: uids } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.asset.deleteMany({ where: { id: { in: assets } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.department.updateMany({ where: { name: { startsWith: P } }, data: { headId: null } });
  await db.user.updateMany({ where: { id: { in: uids } }, data: { reportingToId: null, departmentId: null } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  productId = (await db.product.findFirstOrThrow()).id;
  stateId = (await db.assetState.findFirstOrThrow({ where: { systemKey: "in_use" } })).id;
  siteId = (await db.site.create({ data: { name: `${P}Branch` } })).id;
  const make = async (key: Person | "tech", data: Record<string, unknown> = {}) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P363 ${key}`, userType: key === "tech" ? "TECHNICIAN" : "REQUESTER", ...data } });
    tokens[key] = `p363-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(tokens[key]), expiresAt: new Date(Date.now() + 3_600_000) } });
    ids[key] = u.id;
  };
  await make("tech");
  // The head of Alice's department and her manager both see her assets in the portal (Phase 342).
  await make("head");
  dept = (await db.department.create({ data: { name: `${P}Finance`, headId: ids.head } })).id;
  await make("manager", { seesReporteeRequests: true });
  await make("alice", { departmentId: dept, reportingToId: ids.manager });
  await make("bob");
  const asset = async (name: string, userId: string | null) => {
    const tag = `P363-${Math.random().toString(36).slice(2, 10)}`;
    const a = await db.asset.create({ data: { name: `${P}${name}`, tag, productId, stateId, siteId, userId } });
    return { id: a.id, tag };
  };
  laptop = await asset("Laptop", ids.alice);
  phone = await asset("Phone", ids.alice);
  dock = await asset("Dock", ids.bob);
  screen = await asset("Screen", null);
});

afterEach(async () => {
  await clearAudits();
  await db.auditLog.deleteMany({ where: { entityType: "Asset", entityId: { in: [laptop.id, phone.id, dock.id, screen.id] } } });
  await db.asset.updateMany({ where: { id: { in: [laptop.id, phone.id] } }, data: { userId: ids.alice, isDeleted: false } });
  await db.asset.update({ where: { id: dock.id }, data: { userId: ids.bob } });
  await db.user.updateMany({ where: { id: { in: Object.values(ids) } }, data: { notificationsPaused: false, isActive: true } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the words and the states", () => {
  it("are Audited and Missing, and a question waits, is answered or is recorded", () => {
    expect(AUDIT_WORDS).toEqual({ FOUND: "Audited", MISSING: "Missing" });
    expect(auditQuestionState({ status: "PENDING", holderId: null }, "me")).toBe("waiting");
    expect(auditQuestionState({ status: "FOUND", holderId: "me" }, "me")).toBe("answered");
    expect(auditQuestionState({ status: "MISSING", holderId: "me" }, "me")).toBe("answered");
    // A technician's mark has no holder beside it.
    expect(auditQuestionState({ status: "FOUND", holderId: null }, "me")).toBe("recorded");
    expect(auditQuestionState({ status: "MISSING", holderId: null }, "me")).toBe("recorded");
    // An earlier holder's answer is not this person's: they are still asked.
    expect(auditQuestionState({ status: "FOUND", holderId: "someone-else" }, "me")).toBe("waiting");
  });

  it("count each waiting asset once, however many audits ask about it", () => {
    const q = (assetId: string, state: "waiting" | "answered" | "recorded") => ({ itemId: `${assetId}-${state}-${Math.random()}`, assetId, audit: "x", state, result: null, note: null, answeredAt: null });
    expect(auditsWaiting([])).toBe(0);
    expect(auditsWaiting([q("a", "waiting"), q("a", "waiting"), q("b", "answered"), q("c", "recorded"), q("d", "waiting")])).toBe(2);
  });
});

describe("with the switch off", () => {
  it("nothing is offered, nobody is told and the answer is refused", async () => {
    const a = await audit(false);
    expect(a.askHolders).toBe(false);
    expect(await myAuditQuestions(ids.alice)).toEqual([]);
    expect(await notices("alice")).toEqual([]);
    expect(await answer("alice", a.laptop, "audited")).toEqual(NOT_YOURS);
    expect(await answer("alice", a.laptop, "missing", "gone")).toEqual(NOT_YOURS);
    expect(await item(a.laptop)).toMatchObject({ status: "PENDING", holderId: null, holderAnsweredAt: null, foundById: null, note: null });
    expect(await history(laptop.id)).toEqual([]);
    expect(await holderCounts(a.id)).toEqual({ audited: 0, missing: 0, waiting: 3 });
  });

  it("an audit switched off again stops asking and keeps the answers given", async () => {
    const a = await audit(true);
    expect(await answer("alice", a.laptop, "audited")).toMatchObject({ ok: true });
    expect(await setAskHolders(techUser(), a.id, false, techActor())).toEqual({ changed: true, told: 0 });
    expect(await myAuditQuestions(ids.alice)).toEqual([]);
    expect(await answer("alice", a.laptop, "missing")).toEqual(NOT_YOURS);
    expect(await answer("alice", a.phone, "audited")).toEqual(NOT_YOURS);
    expect(await item(a.laptop)).toMatchObject({ status: "FOUND", holderId: ids.alice });
    expect(await item(a.phone)).toMatchObject({ status: "PENDING", holderId: null });
    // Saving the same choice again changes nothing.
    expect(await setAskHolders(techUser(), a.id, false, techActor())).toEqual({ changed: false, told: 0 });
  });

  it("only someone who may run audits turns it on, and only while the audit is open", async () => {
    const a = await audit(false);
    const requester: CurrentUser = { ...techUser(), id: ids.alice, userType: "REQUESTER", grants: [] };
    await expect(setAskHolders(requester, a.id, true, techActor())).rejects.toThrow("You cannot audit assets.");
    const viewer: CurrentUser = { ...techUser(), grants: [{ module: "assets", action: "view", scope: "ALL" }] };
    await expect(setAskHolders(viewer, a.id, true, techActor())).rejects.toThrow("You cannot audit assets.");
    expect((await db.assetAudit.findUniqueOrThrow({ where: { id: a.id } })).askHolders).toBe(false);
    await closeAudit(techUser(), a.id, techActor());
    await expect(setAskHolders(techUser(), a.id, true, techActor())).rejects.toThrow("This audit is closed.");
    expect((await db.assetAudit.findUniqueOrThrow({ where: { id: a.id } })).askHolders).toBe(false);
  });
});

describe("with the switch on, the holder", () => {
  it("is asked about their own assets only, and confirms one", async () => {
    const a = await audit(true);
    const questions = await myAuditQuestions(ids.alice);
    expect(questions.map((q) => q.itemId).sort()).toEqual([a.laptop, a.phone].sort());
    expect(questions.every((q) => q.state === "waiting" && q.result === null && q.note === null && q.audit === a.name)).toBe(true);
    expect(auditsWaiting(questions)).toBe(2);
    // What a question carries is the audit's name and the person's own item: nothing else of the audit.
    expect(Object.keys(questions[0]).sort()).toEqual(["answeredAt", "assetId", "audit", "itemId", "note", "result", "state"]);
    // The questions are on the assets "My assets" lists, and on no others.
    const mine = (await myAssets(ids.alice)).map((x) => x.id);
    expect(questions.every((q) => mine.includes(q.assetId))).toBe(true);

    const before = Date.now();
    expect(await answer("alice", a.laptop, "audited", "  On my desk  ")).toEqual({ ok: true, message: "Thanks. Recorded as Audited." });
    const row = await item(a.laptop);
    expect(row).toMatchObject({ status: "FOUND", foundById: ids.alice, holderId: ids.alice, note: "On my desk" });
    expect(row.foundAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(row.holderAnsweredAt!.getTime()).toBe(row.foundAt!.getTime());
    const after = await myAuditQuestions(ids.alice);
    expect(after.find((q) => q.itemId === a.laptop)).toMatchObject({ state: "answered", result: "FOUND", note: "On my desk", answeredAt: row.holderAnsweredAt });
    expect(auditsWaiting(after)).toBe(1);
    // The asset's history has the usual audit entry, by the holder, saying the holder confirmed it.
    expect(await history(laptop.id)).toEqual([{ actorId: ids.alice, title: `Confirmed by the holder in audit "${a.name}"`, detail: "On my desk" }]);
    expect(await history(phone.id)).toEqual([]);
  });

  it("reports one missing, and changes the answer while the audit is open", async () => {
    const a = await audit(true);
    expect(await answer("alice", a.phone, "missing", "Left on the train")).toEqual({ ok: true, message: "Thanks. Recorded as Missing." });
    expect(await item(a.phone)).toMatchObject({ status: "MISSING", foundAt: null, foundById: null, holderId: ids.alice, note: "Left on the train" });
    expect((await myAuditQuestions(ids.alice)).find((q) => q.itemId === a.phone)).toMatchObject({ state: "answered", result: "MISSING", note: "Left on the train" });
    // Found again: the answer changes, and a note left out is a note taken away.
    expect(await answer("alice", a.phone, "audited")).toMatchObject({ ok: true });
    expect(await item(a.phone)).toMatchObject({ status: "FOUND", foundById: ids.alice, holderId: ids.alice, note: null });
    // And back, with another note.
    expect(await answer("alice", a.phone, "missing", "It was a colleague's")).toMatchObject({ ok: true });
    expect(await item(a.phone)).toMatchObject({ status: "MISSING", foundAt: null, foundById: null, holderId: ids.alice, note: "It was a colleague's" });
    expect(await history(phone.id)).toEqual([
      { actorId: ids.alice, title: `Reported missing by the holder in audit "${a.name}"`, detail: "Left on the train" },
      { actorId: ids.alice, title: `Confirmed by the holder in audit "${a.name}"` },
      { actorId: ids.alice, title: `Reported missing by the holder in audit "${a.name}"`, detail: "It was a colleague's" },
    ]);
  });

  it("gives one of the two answers and a note within its limit, or nothing is recorded", async () => {
    const a = await audit(true);
    signedInAs("alice");
    const choose = { error: "Choose Audited or Missing." };
    expect(await post(a.laptop, [["answer", "found"]])).toEqual(choose);
    expect(await post(a.laptop, [["answer", "FOUND"]])).toEqual(choose);
    expect(await post(a.laptop, [["answer", "Audited"]])).toEqual(choose);
    expect(await post(a.laptop, [["answer", "PENDING"]])).toEqual(choose);
    expect(await post(a.laptop, [["answer", ""]])).toEqual(choose);
    expect(await post(a.laptop, [])).toEqual(choose);
    expect(await post(a.laptop, [["answer", "audited"], ["answer", "missing"]])).toEqual(choose);
    expect(await post(a.laptop, [["answer", new File(["audited"], "audited")]])).toEqual(choose);
    // The note: one character too long is refused beside the field; a file is no note.
    const long = await post(a.laptop, [["answer", "missing"], ["note", "x".repeat(HOLDER_NOTE_MAX + 1)]]);
    expect(long).toEqual({ error: undefined, fieldErrors: { note: [`Keep the note to ${HOLDER_NOTE_MAX} characters.`] } });
    expect(await post(a.laptop, [["answer", "missing"], ["note", new File(["x"], "note.txt")]])).toMatchObject({ fieldErrors: { note: ["Type the note as text."] } });
    expect(await item(a.laptop)).toMatchObject({ status: "PENDING", holderId: null, note: null });
    expect(await history(laptop.id)).toEqual([]);
    // Exactly at the limit is fine, and nothing is cut.
    expect(await post(a.laptop, [["answer", "missing"], ["note", ` ${"y".repeat(HOLDER_NOTE_MAX)} `]])).toMatchObject({ ok: true });
    expect((await item(a.laptop)).note).toBe("y".repeat(HOLDER_NOTE_MAX));
  });
});

describe("who may answer", () => {
  it("is never another requester, a department head, a manager or someone signed out", async () => {
    const a = await audit(true);
    // The head and the manager do see Alice's laptop in the portal's department and team views.
    expect((await departmentAssets((await oversight(ids.head)).departments.map((d) => d.id))).map((x) => x.id)).toContain(laptop.id);
    expect((await teamAssets((await oversight(ids.manager)).reports)).map((x) => x.id)).toContain(laptop.id);
    for (const who of ["bob", "head", "manager"] as const) {
      expect(await answer(who, a.laptop, "audited")).toEqual(NOT_YOURS);
      expect(await answer(who, a.laptop, "missing", "not mine to say")).toEqual(NOT_YOURS);
    }
    // They are asked nothing about it either: the head and the manager hold nothing, Bob only his dock.
    expect(await myAuditQuestions(ids.head)).toEqual([]);
    expect(await myAuditQuestions(ids.manager)).toEqual([]);
    expect((await myAuditQuestions(ids.bob)).map((q) => q.itemId)).toEqual([a.dock]);
    // Nobody signed in is sent to sign in.
    await expect(answer("nobody", a.laptop, "audited")).rejects.toThrow("REDIRECT:/login");
    expect(await item(a.laptop)).toMatchObject({ status: "PENDING", holderId: null, foundById: null, note: null });
    expect(await history(laptop.id)).toEqual([]);
    // An asset nobody holds is nobody's to answer, and an item that does not exist reads the same.
    expect(await answer("alice", a.screen, "audited")).toEqual(NOT_YOURS);
    expect(await answer("alice", "no-such-item", "audited")).toEqual(NOT_YOURS);
    expect(await answer("alice", "", "audited")).toEqual(NOT_YOURS);
    expect(await item(a.screen)).toMatchObject({ status: "PENDING", holderId: null });
    // The library refuses the same way when called with another person's id.
    await expect(answerAsHolder({ id: ids.bob, name: "Bob" }, a.laptop, "audited", null)).rejects.toThrow(NOT_YOURS.error);
  });

  it("is not the former holder once the asset has moved on, and the new holder is asked afresh", async () => {
    const a = await audit(true);
    expect(await answer("alice", a.laptop, "missing", "Alice's note")).toMatchObject({ ok: true });
    // Reassigned to Bob after the audit started.
    await db.asset.update({ where: { id: laptop.id }, data: { userId: ids.bob } });
    expect(await answer("alice", a.laptop, "audited")).toEqual(NOT_YOURS);
    expect((await myAuditQuestions(ids.alice)).map((q) => q.itemId)).toEqual([a.phone]);
    expect(await item(a.laptop)).toMatchObject({ status: "MISSING", holderId: ids.alice, note: "Alice's note" });
    // Bob is asked, without Alice's answer or her note, and his answer takes its place.
    const bobs = (await myAuditQuestions(ids.bob)).find((q) => q.itemId === a.laptop)!;
    expect(bobs).toMatchObject({ state: "waiting", result: null, note: null, answeredAt: null });
    expect(await answer("bob", a.laptop, "audited")).toMatchObject({ ok: true });
    expect(await item(a.laptop)).toMatchObject({ status: "FOUND", holderId: ids.bob, foundById: ids.bob, note: null });
    // Handed in (held by nobody) or deleted: nobody answers for it.
    await db.asset.update({ where: { id: laptop.id }, data: { userId: null } });
    expect(await answer("bob", a.laptop, "missing")).toEqual(NOT_YOURS);
    await db.asset.update({ where: { id: phone.id }, data: { isDeleted: true } });
    expect(await answer("alice", a.phone, "audited")).toEqual(NOT_YOURS);
    expect(await myAuditQuestions(ids.alice)).toEqual([]);
    expect(await item(a.phone)).toMatchObject({ status: "PENDING", holderId: null });
  });

  it("is nobody once the audit is closed", async () => {
    const a = await audit(true);
    expect(await answer("alice", a.laptop, "audited")).toMatchObject({ ok: true });
    await closeAudit(techUser(), a.id, techActor());
    expect(await answer("alice", a.laptop, "missing")).toEqual(NOT_YOURS);
    expect(await answer("alice", a.phone, "audited")).toEqual(NOT_YOURS);
    expect(await myAuditQuestions(ids.alice)).toEqual([]);
    expect(await item(a.laptop)).toMatchObject({ status: "FOUND", holderId: ids.alice });
    expect(await item(a.phone)).toMatchObject({ status: "MISSING", holderId: null });
  });
});

describe("the technician", () => {
  it("still marks any item, and the mark replaces the holder's answer for good", async () => {
    const a = await audit(true);
    // The holder said Missing; the technician finds it by its tag.
    expect(await answer("alice", a.laptop, "missing", "Cannot find it")).toMatchObject({ ok: true });
    expect(await markFound(techUser(), a.id, laptop.tag, techActor())).toMatchObject({ already: false, unexpected: false });
    expect(await item(a.laptop)).toMatchObject({ status: "FOUND", foundById: ids.tech, holderId: null, holderAnsweredAt: null, note: null });
    // The holder sees the result and can no longer change it.
    expect((await myAuditQuestions(ids.alice)).find((q) => q.itemId === a.laptop)).toMatchObject({ state: "recorded", result: "FOUND", note: null, answeredAt: null });
    expect(await answer("alice", a.laptop, "missing", "No, really")).toEqual(NOT_YOURS);
    expect(await answer("alice", a.laptop, "audited")).toEqual(NOT_YOURS);
    expect(await item(a.laptop)).toMatchObject({ status: "FOUND", foundById: ids.tech, holderId: null, note: null });
    expect(await history(laptop.id)).toEqual([
      { actorId: ids.alice, title: `Reported missing by the holder in audit "${a.name}"`, detail: "Cannot find it" },
      { actorId: ids.tech, title: `Found in audit "${a.name}"` },
    ]);

    // The holder said Audited; scanning the tag makes it the technician's finding (not "already found").
    expect(await answer("alice", a.phone, "audited", "Here")).toMatchObject({ ok: true });
    expect(await markFound(techUser(), a.id, phone.tag, techActor(), "Room 4")).toMatchObject({ already: false });
    expect(await item(a.phone)).toMatchObject({ status: "FOUND", foundById: ids.tech, holderId: null, note: "Found at Room 4" });
    expect(await markFound(techUser(), a.id, phone.tag, techActor())).toMatchObject({ already: true });
    expect(await answer("alice", a.phone, "missing")).toEqual(NOT_YOURS);

    // The holder said Audited; the technician records it missing: nobody is left as its finder.
    expect(await answer("bob", a.dock, "audited", "At home")).toMatchObject({ ok: true });
    await setItemStatus(techUser(), a.id, a.dock, "MISSING", techActor());
    expect(await item(a.dock)).toMatchObject({ status: "MISSING", foundAt: null, foundById: null, holderId: null, holderAnsweredAt: null, note: null });
    expect(await answer("bob", a.dock, "audited")).toEqual(NOT_YOURS);
    expect((await myAuditQuestions(ids.bob)).find((q) => q.itemId === a.dock)).toMatchObject({ state: "recorded", result: "MISSING" });
  });

  it("puts an item back to not checked, and the holder is asked again", async () => {
    const a = await audit(true);
    expect(await answer("alice", a.laptop, "missing", "Lost")).toMatchObject({ ok: true });
    await setItemStatus(techUser(), a.id, a.laptop, "PENDING", techActor());
    expect(await item(a.laptop)).toMatchObject({ status: "PENDING", holderId: null, holderAnsweredAt: null, foundById: null, note: null });
    expect((await myAuditQuestions(ids.alice)).find((q) => q.itemId === a.laptop)).toMatchObject({ state: "waiting", result: null, note: null });
    expect(await answer("alice", a.laptop, "audited")).toMatchObject({ ok: true });
    expect(await item(a.laptop)).toMatchObject({ status: "FOUND", holderId: ids.alice });
  });

  it("sees the counts, and closing still turns what nobody checked into missing", async () => {
    const a = await audit(true);
    expect(await auditCounts(a.id)).toEqual({ pending: 4, found: 0, missing: 0, total: 4 });
    // Three of the four are held by somebody.
    expect(await holderCounts(a.id)).toEqual({ audited: 0, missing: 0, waiting: 3 });
    expect(await answer("alice", a.laptop, "audited")).toMatchObject({ ok: true });
    expect(await answer("alice", a.phone, "missing", "Stolen")).toMatchObject({ ok: true });
    expect(await auditCounts(a.id)).toEqual({ pending: 2, found: 1, missing: 1, total: 4 });
    expect(await holderCounts(a.id)).toEqual({ audited: 1, missing: 1, waiting: 1 });
    // The technician's own finding is no holder's answer.
    await markFound(techUser(), a.id, dock.tag, techActor());
    expect(await auditCounts(a.id)).toEqual({ pending: 1, found: 2, missing: 1, total: 4 });
    expect(await holderCounts(a.id)).toEqual({ audited: 1, missing: 1, waiting: 0 });
    // The filter of the audit page: the items that stand as a holder's "Missing".
    const reported = await db.assetAuditItem.findMany({ where: { auditId: a.id, status: "MISSING", holderId: { not: null } }, include: { holder: { select: { name: true } } } });
    expect(reported.map((r) => [r.id, r.holder?.name, r.note])).toEqual([[a.phone, "P363 alice", "Stolen"]]);
    expect(reported[0].holderAnsweredAt).toBeInstanceOf(Date);

    // Closing: only the screen was never checked.
    expect(await closeAudit(techUser(), a.id, techActor())).toEqual({ missing: 1 });
    expect(await item(a.screen)).toMatchObject({ status: "MISSING", holderId: null });
    expect(await item(a.laptop)).toMatchObject({ status: "FOUND", holderId: ids.alice, foundById: ids.alice });
    expect(await item(a.phone)).toMatchObject({ status: "MISSING", holderId: ids.alice, note: "Stolen" });
    expect(await item(a.dock)).toMatchObject({ status: "FOUND", holderId: null, foundById: ids.tech });
    expect(await auditCounts(a.id)).toEqual({ pending: 0, found: 2, missing: 2, total: 4 });
    expect(await holderCounts(a.id)).toEqual({ audited: 1, missing: 1, waiting: 0 });
    expect(await history(screen.id)).toEqual([{ actorId: ids.tech, title: `Missing in audit "${a.name}"` }]);
  });

  it("closes an audit nobody answered as before: everything missing", async () => {
    const a = await audit(true);
    expect(await closeAudit(techUser(), a.id, techActor())).toEqual({ missing: 4 });
    expect(await db.assetAuditItem.count({ where: { auditId: a.id, status: "MISSING", holderId: null } })).toBe(4);
  });
});

describe("telling the holders", () => {
  it("leaves each holder one notice when an audit starts with the switch on", async () => {
    const a = await audit(true);
    for (const who of ["alice", "bob"] as const) {
      const rows = await notices(who);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ link: "/portal/assets", entityType: "AssetAudit", entityId: a.id, readAt: null });
      expect(rows[0].title).toBe("Asset audit: please confirm the assets you hold");
      expect(rows[0].body).toContain(a.name);
    }
    // Alice holds two of the assets and still gets one notice; those who hold nothing get none.
    for (const who of ["head", "manager", "tech"] as const) expect(await notices(who)).toEqual([]);
    // Off and on again: nobody is told twice.
    await setAskHolders(techUser(), a.id, false, techActor());
    expect(await setAskHolders(techUser(), a.id, true, techActor())).toEqual({ changed: true, told: 0 });
    expect(await notices("alice")).toHaveLength(1);
    expect(await notices("bob")).toHaveLength(1);
    // Not even after they cleared the first notice away.
    await db.notification.deleteMany({ where: { userId: ids.alice } });
    await setAskHolders(techUser(), a.id, false, techActor());
    await setAskHolders(techUser(), a.id, true, techActor());
    expect(await notices("alice")).toEqual([]);
  });

  it("tells them when the switch is turned on later, but not people with nothing left to answer, on do-not-disturb or inactive", async () => {
    const a = await audit(false);
    expect(await notices("alice")).toEqual([]);
    expect(await notices("bob")).toEqual([]);
    // Bob's only asset is already recorded by the technician; the manager now holds one but has notices paused.
    await markFound(techUser(), a.id, dock.tag, techActor());
    await db.asset.update({ where: { id: phone.id }, data: { userId: ids.manager } });
    await db.user.update({ where: { id: ids.manager }, data: { notificationsPaused: true } });
    expect(await setAskHolders(techUser(), a.id, true, techActor())).toEqual({ changed: true, told: 1 });
    expect(await notices("alice")).toHaveLength(1);
    expect(await notices("bob")).toEqual([]);
    expect(await notices("manager")).toEqual([]);
    // The manager is still asked on the Assets tab: the notice is only a pointer.
    expect((await myAuditQuestions(ids.manager)).map((q) => q.itemId)).toEqual([a.phone]);
  });
});
