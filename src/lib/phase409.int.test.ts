// Phase 409: the request board grouped by status, priority, technician, group or site. Its columns
// count and show only requests the person may view; a card moved to another column goes through
// the request's own checks (the right the move needs, per request, the reason and the closure
// details the settings ask for); and each person's arrangement of the columns is kept per
// grouping, beside their Activities board's. Also the note count behind the note icon.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boardPrefsFor, saveBoardPrefs } from "@/lib/board-columns-store";
import { savedArrangement } from "@/lib/board-columns";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { BOARD_NONE } from "@/lib/requests/board";
import { requestBoardPrefsFor, saveRequestBoardPrefs } from "@/lib/requests/board-columns-store";
import { loadBoardCards, loadRequestBoard, type BoardOptions } from "@/lib/requests/board-data";
import { BoardMoveError, moveBoardCard } from "@/lib/requests/board-moves";
import { loadRequestOptions } from "@/lib/requests/options";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import type { ScopedUser } from "@/lib/requests/scope";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p409.int.test";
const P = "INTP409 ";
const ids: Record<string, string> = {};
const status: Record<string, string> = {};
let groupId = "";
let otherGroupId = "";
let siteId = "";
let options: BoardOptions;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs } } });
  await db.request.deleteMany({ where: { id: { in: reqs } } });
  await db.problem.deleteMany({ where: { title: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } }).catch(() => undefined);
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

type Scope = Grant["scope"];
const grant = (scope: Scope, ...actions: string[]): Grant[] => actions.map((action) => ({ module: "requests", action, scope }));
const EVERYTHING = grant("ALL", "view", "edit", "assign", "close");

/** A person as the pages know them: their rights, their groups and their name. */
const person = (key: string, grants: Grant[] = EVERYTHING): ScopedUser & { name: string } => ({
  id: ids[key],
  name: `P409 ${key}`,
  grants,
  groupIds: key === "me" || key === "mate" ? [groupId] : [],
  siteIds: [],
});

async function newRequest(subject: string, data: { technician?: string; group?: string; site?: string; priorityId?: string; status?: string; resolution?: string } = {}) {
  const last = await db.request.aggregate({ _max: { number: true } });
  return db.request.create({
    data: {
      number: (last._max.number ?? 0) + 1,
      kind: "INCIDENT",
      subject: `${P}${subject}`,
      requesterId: ids.requester,
      technicianId: data.technician ? ids[data.technician] : null,
      groupId: data.group ?? null,
      siteId: data.site ?? null,
      priorityId: data.priorityId ?? null,
      resolution: data.resolution ?? null,
      statusId: data.status ?? status.open,
    },
  });
}

const row = (id: string) => db.request.findUniqueOrThrow({ where: { id } });
/** The board for the test's own requests (`extra` narrows further), as the page reads it. */
async function board(user: ScopedUser, address: Record<string, string> = {}, subject = P) {
  const p = parseListParams({ view: "all", ...address });
  // The page hands the list's own filter over; a person without the view right gets none and is turned away.
  const where = buildListWhere(user, p) ?? {};
  const mine = { AND: [where, { subject: { startsWith: subject } }] };
  const data = await loadRequestBoard(user, mine, p, options);
  return { data, cards: await loadBoardCards(user, mine, p, data) };
}
const shape = (data: { columns: { key: string; count: number }[] }) => Object.fromEntries(data.columns.map((c) => [c.key, c.count]));

beforeAll(async () => {
  await cleanup();
  for (const key of ["me", "mate", "outsider", "requester"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P409 ${key}`, userType: key === "requester" ? "REQUESTER" : "TECHNICIAN" } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Network`, members: { create: [{ userId: ids.me }, { userId: ids.mate }] } } })).id;
  otherGroupId = (await db.technicianGroup.create({ data: { name: `${P}Other`, members: { create: [{ userId: ids.outsider }] } } })).id;
  siteId = (await db.site.create({ data: { name: `${P}Branch` } })).id;
  for (const key of ["open", "in_progress", "on_hold", "closed"]) status[key] = (await db.status.findFirstOrThrow({ where: { systemKey: key } })).id;
  options = await loadRequestOptions();
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the request board's columns", () => {
  it("count and show only the requests the person may view", async () => {
    const S = `${P}Scope `;
    const mine = await newRequest("Scope mine", { technician: "me", group: groupId });
    const mates = await newRequest("Scope mate's", { technician: "mate", group: groupId, status: status.on_hold });
    const theirs = await newRequest("Scope theirs", { technician: "outsider", group: otherGroupId });

    // Every request: two open, one on hold.
    const all = await board(person("me"), {}, S);
    expect(all.data.by).toBe("status");
    expect(shape(all.data)[status.open]).toBe(2);
    expect(shape(all.data)[status.on_hold]).toBe(1);
    // A completed status with nothing in it has no column.
    expect(all.data.columns.some((c) => c.key === status.closed)).toBe(false);
    expect(all.cards.flat().map((r) => r.id).sort()).toEqual([mine.id, mates.id, theirs.id].sort());

    // Group scope: the other group's request is neither counted nor shown.
    const grouped = await board(person("mate", grant("GROUP", "view", "edit")), {}, S);
    expect(shape(grouped.data)[status.open]).toBe(1);
    expect(shape(grouped.data)[status.on_hold]).toBe(1);
    expect(grouped.cards.flat().map((r) => r.id)).not.toContain(theirs.id);

    // Own scope: only the request assigned to them.
    const own = await board(person("outsider", grant("OWN", "view")), {}, S);
    expect(own.cards.flat().map((r) => r.id)).toEqual([theirs.id]);
    expect(shape(own.data)[status.open]).toBe(1);

    // Without the view right: nothing, even when the readers are handed a filter that matches.
    const none = await board(person("outsider", []), {}, S);
    expect(none.data.columns.every((c) => c.count === 0)).toBe(true);
    expect(none.cards.flat()).toEqual([]);
    expect(none.data.targets).toBeNull();
  });

  it("follow the grouping in the address, with a column for requests without a value", async () => {
    const G = `${P}Group `;
    const priority = await db.priority.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
    const a = await newRequest("Group a", { technician: "me", group: groupId, site: siteId, priorityId: priority.id });
    const b = await newRequest("Group b", { technician: "me", group: groupId });
    const c = await newRequest("Group c", { technician: "mate", group: otherGroupId });
    const d = await newRequest("Group d");
    const me = person("me");

    const byTech = await board(me, { by: "technician" }, G);
    // Unassigned first, then the fullest column.
    expect(byTech.data.columns.map((col) => [col.key, col.label, col.count])).toEqual([
      [BOARD_NONE, "Unassigned", 1],
      [ids.me, "P409 me", 2],
      [ids.mate, "P409 mate", 1],
    ]);
    expect(byTech.cards.map((col) => col.map((r) => r.id).sort())).toEqual([[d.id], [a.id, b.id].sort(), [c.id]]);
    expect(byTech.data.leftOut).toEqual({ columns: 0, requests: 0 });

    const byGroup = await board(me, { by: "group" }, G);
    expect(shape(byGroup.data)).toEqual({ [BOARD_NONE]: 1, [groupId]: 2, [otherGroupId]: 1 });
    const bySite = await board(me, { by: "site" }, G);
    expect(bySite.data.columns.map((col) => [col.key, col.label, col.count])).toEqual([
      [BOARD_NONE, "No site", 3],
      [siteId, `${P}Branch`, 1],
    ]);
    const byPriority = await board(me, { by: "priority" }, G);
    expect(shape(byPriority.data)[priority.id]).toBe(1);
    expect(shape(byPriority.data)[BOARD_NONE]).toBe(3);
    // Every active priority has a column, also the empty ones.
    expect(byPriority.data.columns.length).toBe(options.priority.length + 1);

    // The list's own filter on the grouped field leaves that column only.
    const one = await board(me, { by: "technician", technician: ids.mate }, G);
    expect(one.data.columns.map((col) => col.key)).toEqual([ids.mate]);
    expect(one.cards).toHaveLength(1);
    const unassigned = await board(me, { by: "technician", technician: "none" }, G);
    expect(unassigned.data.columns.map((col) => [col.key, col.count])).toEqual([[BOARD_NONE, 1]]);

    // A column shows its first cards only; the count still says how many there are.
    const short = await loadBoardCards(me, { subject: { startsWith: G } }, { sort: null, dir: "desc" }, byTech.data, 1);
    expect(short.map((col) => col.length)).toEqual([1, 1, 1]);
    // The sort of the address orders a column: by ID, lowest first.
    const sorted = await loadBoardCards(me, { subject: { startsWith: G } }, { sort: "id", dir: "asc" }, byTech.data);
    expect(sorted[1].map((r) => r.id)).toEqual([a.id, b.id]);
  });

  it("offer a move only to those with the right it needs, and say what a status asks for", async () => {
    const me = person("me");
    const requests = await getSetting("requests");
    try {
      await saveSetting("requests", { ...requests, statusChangeReason: "NONE", statusReasonRequired: false });
      const plain = (await board(me, {}, `${P}Nothing `)).data;
      expect(plain.targets?.map((t) => t.value)).toEqual(options.status.map((s) => s.value));
      // Only a status that completes the request asks for anything.
      expect(plain.dialog?.ask[status.closed]).toEqual({ completed: true, asksReason: false });
      expect(plain.dialog?.ask[status.on_hold]).toBeUndefined();
      expect(plain.dialog?.ask[status.in_progress]).toBeUndefined();

      await saveSetting("requests", { ...requests, statusChangeReason: "ON_HOLD", statusReasonRequired: true });
      const onHold = (await board(me, {}, `${P}Nothing `)).data;
      expect(onHold.dialog?.ask[status.on_hold]).toEqual({ completed: false, asksReason: true });
      expect(onHold.dialog?.ask[status.in_progress]).toBeUndefined();
      expect(onHold.dialog?.reasonRequired).toBe(true);

      await saveSetting("requests", { ...requests, statusChangeReason: "ANY", statusReasonRequired: false });
      const any = (await board(me, {}, `${P}Nothing `)).data;
      expect(any.dialog?.ask[status.in_progress]).toEqual({ completed: false, asksReason: true });
      expect(any.dialog?.ask[status.closed]).toEqual({ completed: true, asksReason: true });
    } finally {
      await saveSetting("requests", requests);
    }

    // View only: no move, and no dialog.
    const viewer = (await board(person("mate", grant("ALL", "view")), {}, `${P}Nothing `)).data;
    expect([viewer.targets, viewer.dialog]).toEqual([null, null]);
    // Edit without assign: statuses, priorities and sites, but not technicians or groups.
    const editor = person("mate", grant("ALL", "view", "edit"));
    expect((await board(editor, { by: "priority" }, `${P}Nothing `)).data.targets).not.toBeNull();
    expect((await board(editor, { by: "site" }, `${P}Nothing `)).data.targets).not.toBeNull();
    expect((await board(editor, { by: "technician" }, `${P}Nothing `)).data.targets).toBeNull();
    expect((await board(editor, { by: "group" }, `${P}Nothing `)).data.targets).toBeNull();
    // A technician's target carries their groups, so a grouped request is offered its own group's people.
    const techs = (await board(me, { by: "technician" }, `${P}Nothing `)).data.targets ?? [];
    expect(techs.find((t) => t.value === ids.mate)?.groups).toContain(groupId);
    expect(techs.some((t) => t.value === ids.requester)).toBe(false);
  });
});

describe("moving a card on the request board", () => {
  it("changes the grouped field through the request's own checks", async () => {
    const r = await newRequest("Move printer", { technician: "me", group: groupId });
    const me = person("me");
    expect(await moveBoardCard(me, r.id, "status", status.in_progress)).toBe("Status updated to In Progress");
    expect((await row(r.id)).statusId).toBe(status.in_progress);

    const priority = await db.priority.findFirstOrThrow({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
    expect(await moveBoardCard(me, r.id, "priority", priority.id)).toBe(`Priority updated to ${priority.name}`);
    expect((await row(r.id)).priorityId).toBe(priority.id);
    expect(await moveBoardCard(me, r.id, "priority", BOARD_NONE)).toBe("Priority updated to Not set");
    expect((await row(r.id)).priorityId).toBeNull();

    expect(await moveBoardCard(me, r.id, "technician", ids.mate)).toBe("Technician updated to P409 mate");
    expect((await row(r.id)).technicianId).toBe(ids.mate);
    // Someone outside the request's group, and someone who is not a technician.
    await expect(moveBoardCard(me, r.id, "technician", ids.outsider)).rejects.toThrow("Choose a technician of the request's group.");
    await expect(moveBoardCard(me, r.id, "technician", ids.requester)).rejects.toThrow("Choose one of the technicians.");
    expect((await row(r.id)).technicianId).toBe(ids.mate);
    expect(await moveBoardCard(me, r.id, "technician", BOARD_NONE)).toBe("Technician updated to Unassigned");
    expect((await row(r.id)).technicianId).toBeNull();

    expect(await moveBoardCard(me, r.id, "site", siteId)).toBe(`Site updated to ${P}Branch`);
    expect((await row(r.id)).siteId).toBe(siteId);
    await moveBoardCard(me, r.id, "site", BOARD_NONE);
    expect((await row(r.id)).siteId).toBeNull();

    expect(await moveBoardCard(me, r.id, "group", otherGroupId)).toBe(`Group updated to ${P}Other`);
    expect((await row(r.id)).groupId).toBe(otherGroupId);
    // The move is in the request's history, as a change made on its own page is.
    expect(await db.auditLog.count({ where: { entityType: "Request", entityId: r.id, actorId: ids.me } })).toBeGreaterThan(0);
  });

  it("refuses a value that is not one of the column's", async () => {
    const r = await newRequest("Move wrong", { technician: "me" });
    const me = person("me");
    await expect(moveBoardCard(me, r.id, "status", BOARD_NONE)).rejects.toThrow("A request always has a status.");
    await expect(moveBoardCard(me, r.id, "status", "no-such-status")).rejects.toThrow("Choose one of the statuses.");
    // A priority's id is not a status, nor a group's a site.
    await expect(moveBoardCard(me, r.id, "priority", status.closed)).rejects.toThrow("Choose one of the priorities.");
    await expect(moveBoardCard(me, r.id, "site", groupId)).rejects.toThrow("Choose one of the sites.");
    await expect(moveBoardCard(me, r.id, "group", siteId)).rejects.toThrow("Choose one of the groups.");
    await expect(moveBoardCard(me, "no-such-request", "status", status.in_progress)).rejects.toThrow(BoardMoveError);
    const after = await row(r.id);
    expect([after.statusId, after.priorityId, after.siteId, after.groupId]).toEqual([status.open, null, null, null]);
  });

  it("refuses a person without the right, for that request", async () => {
    const r = await newRequest("Move refused", { technician: "outsider", group: otherGroupId });
    const before = await row(r.id);
    const same = async () => {
      const now = await row(r.id);
      expect([now.statusId, now.priorityId, now.technicianId, now.groupId, now.siteId]).toEqual([before.statusId, before.priorityId, before.technicianId, before.groupId, before.siteId]);
    };
    const priority = await db.priority.findFirstOrThrow({ where: { isActive: true } });

    // View only: nothing moves.
    const viewer = person("mate", grant("ALL", "view"));
    await expect(moveBoardCard(viewer, r.id, "status", status.in_progress)).rejects.toThrow("You cannot change this request.");
    await expect(moveBoardCard(viewer, r.id, "priority", priority.id)).rejects.toThrow("You cannot change this request.");
    await expect(moveBoardCard(viewer, r.id, "site", siteId)).rejects.toThrow("You cannot change this request.");
    await expect(moveBoardCard(viewer, r.id, "technician", BOARD_NONE)).rejects.toThrow("You cannot assign this request.");
    await expect(moveBoardCard(viewer, r.id, "group", groupId)).rejects.toThrow("You cannot assign this request.");
    await same();

    // Edit without assign or close: no technician, no group, no closing.
    const editor = person("mate", grant("ALL", "view", "edit"));
    await expect(moveBoardCard(editor, r.id, "technician", BOARD_NONE)).rejects.toThrow("You cannot assign this request.");
    await expect(moveBoardCard(editor, r.id, "group", groupId)).rejects.toThrow("You cannot assign this request.");
    await expect(moveBoardCard(editor, r.id, "status", status.closed, { resolution: "Done", acknowledged: true })).rejects.toThrow("You do not have permission to resolve or close requests.");
    await same();

    // Group scope: a request of another group is out of reach, whatever the right.
    const grouped = person("mate", grant("GROUP", "view", "edit", "assign", "close"));
    await expect(moveBoardCard(grouped, r.id, "status", status.in_progress)).rejects.toThrow("You cannot change this request.");
    await expect(moveBoardCard(grouped, r.id, "priority", priority.id)).rejects.toThrow("You cannot change this request.");
    await expect(moveBoardCard(grouped, r.id, "group", groupId)).rejects.toThrow("You cannot assign this request.");
    await same();
    // The same person moves a request of their own group.
    const theirs = await newRequest("Move allowed", { technician: "me", group: groupId });
    await moveBoardCard(grouped, theirs.id, "status", status.in_progress);
    expect((await row(theirs.id)).statusId).toBe(status.in_progress);

    // A deleted request is not moved from an address kept open.
    await db.request.update({ where: { id: theirs.id }, data: { isDeleted: true } });
    await expect(moveBoardCard(person("me"), theirs.id, "status", status.open)).rejects.toThrow("You cannot change this request.");
  });

  it("asks for the status reason and the closure details the settings call for", async () => {
    const r = await newRequest("Move with reason", { technician: "me", group: groupId });
    const me = person("me");
    const [requests, rules] = await Promise.all([getSetting("requests"), getSetting("closureRules")]);
    try {
      await saveSetting("requests", { ...requests, statusChangeReason: "ANY", statusReasonRequired: true });
      await expect(moveBoardCard(me, r.id, "status", status.in_progress)).rejects.toThrow("Say why the status changes.");
      await expect(moveBoardCard(me, r.id, "status", status.in_progress, { reason: "   " })).rejects.toThrow("Say why the status changes.");
      expect((await row(r.id)).statusId).toBe(status.open);
      await moveBoardCard(me, r.id, "status", status.in_progress, { reason: "Started on it" });
      expect((await row(r.id)).statusId).toBe(status.in_progress);
      // A move of another field asks for no reason.
      await moveBoardCard(me, r.id, "technician", ids.mate);

      await saveSetting("requests", { ...requests, statusChangeReason: "NONE", statusReasonRequired: false });
      await saveSetting("closureRules", { ...rules, request: { ...rules.request, confirmAcknowledgement: true } });
      // Not acknowledged: refused, and nothing changes.
      await expect(moveBoardCard(me, r.id, "status", status.closed, { resolution: "Replaced the router" })).rejects.toThrow();
      expect((await row(r.id)).statusId).toBe(status.in_progress);
      // A closure code that does not exist is refused before anything is saved.
      await expect(moveBoardCard(me, r.id, "status", status.closed, { acknowledged: true, resolution: "Replaced the router", closureCodeId: "no-such-code" })).rejects.toThrow("Choose one of the closure codes.");
      expect((await row(r.id)).statusId).toBe(status.in_progress);
      const code = await db.closureCode.findFirst({ where: { isActive: true } });
      await moveBoardCard(me, r.id, "status", status.closed, { acknowledged: true, resolution: "Replaced the router", closureCodeId: code?.id ?? null, closureComments: "Replaced the router" });
      const after = await row(r.id);
      expect(after.statusId).toBe(status.closed);
      expect(after.resolution).toContain("Replaced the router");
      expect(after.closureComments).toBe("Replaced the router");
      if (code) expect(after.closureCodeId).toBe(code.id);
    } finally {
      await saveSetting("requests", requests);
      await saveSetting("closureRules", rules);
    }
  });

  it("keeps a resolution the request already has", async () => {
    const r = await newRequest("Move resolved", { technician: "me", resolution: "Swapped the keyboard." });
    await moveBoardCard(person("me"), r.id, "status", status.closed, { resolution: "Something else", acknowledged: true });
    const after = await row(r.id);
    expect([after.statusId, after.resolution]).toEqual([status.closed, "Swapped the keyboard."]);
  });
});

describe("a person's arrangement of the request board", () => {
  it("is kept per grouping, beside their Activities board's, and orders the columns", async () => {
    // The Activities board's arrangement, as Phase 156 keeps it.
    await saveBoardPrefs(ids.me, "status", { order: ["closed", "open"], pinned: ["open"], hidden: [] });
    await saveRequestBoardPrefs(ids.me, "status", (current) => savedArrangement(current, [status.on_hold, status.open, status.in_progress], [status.on_hold]));
    await saveRequestBoardPrefs(ids.me, "technician", { order: [], pinned: [BOARD_NONE], hidden: [] });

    expect(await requestBoardPrefsFor(ids.me, "status")).toEqual({ order: [status.on_hold, status.open, status.in_progress], pinned: [status.on_hold], hidden: [] });
    expect(await requestBoardPrefsFor(ids.me, "technician")).toEqual({ order: [], pinned: [BOARD_NONE], hidden: [] });
    expect(await requestBoardPrefsFor(ids.me, "group")).toEqual({ order: [], pinned: [], hidden: [] });
    // Neither board reads or replaced the other's.
    expect(await boardPrefsFor(ids.me, "status")).toEqual({ order: ["closed", "open"], pinned: ["open"], hidden: [] });
    await saveBoardPrefs(ids.me, "priority", { order: ["high"], pinned: [], hidden: [] });
    expect(await requestBoardPrefsFor(ids.me, "status")).toEqual({ order: [status.on_hold, status.open, status.in_progress], pinned: [status.on_hold], hidden: [] });
    // Someone else's board is as it was.
    expect(await requestBoardPrefsFor(ids.mate, "status")).toEqual({ order: [], pinned: [], hidden: [] });

    // On the board: On Hold first and pinned, then Open, then In Progress; nobody else's order changes.
    const mine = (await board(person("me"), {}, `${P}Nothing `)).data.columns;
    expect(mine.slice(0, 3).map((c) => [c.key, c.pinned])).toEqual([
      [status.on_hold, true],
      [status.open, false],
      [status.in_progress, false],
    ]);
    const mates = (await board(person("mate"), {}, `${P}Nothing `)).data.columns;
    expect(mates.map((c) => c.key)).toEqual(options.status.filter((s) => s.statusType !== "COMPLETED").map((s) => s.value));
    expect(mates.some((c) => c.pinned)).toBe(false);

    // Reset forgets that grouping only.
    await saveRequestBoardPrefs(ids.me, "status", null);
    expect(await requestBoardPrefsFor(ids.me, "status")).toEqual({ order: [], pinned: [], hidden: [] });
    expect(await requestBoardPrefsFor(ids.me, "technician")).toEqual({ order: [], pinned: [BOARD_NONE], hidden: [] });
    expect(await boardPrefsFor(ids.me, "status")).toEqual({ order: ["closed", "open"], pinned: ["open"], hidden: [] });
  });
});

describe("the note count behind a row's note icon", () => {
  it("is each record's own", async () => {
    const number = 900000 + Math.floor(Math.random() * 99999);
    const noted = await db.problem.create({ data: { title: `${P}Slow VPN`, number } });
    const bare = await db.problem.create({ data: { title: `${P}Flaky switch`, number: number + 1 } });
    await db.workNote.createMany({ data: [{ problemId: noted.id, authorId: ids.me, body: "Seen on two floors." }, { problemId: noted.id, authorId: ids.mate, body: "Firmware is old." }] });
    // The Template view's own read: the rows of the page, each with how many notes it has.
    const rows = await db.problem.findMany({ where: { title: { startsWith: P } }, include: { _count: { select: { notes: true } } } });
    expect(Object.fromEntries(rows.map((p) => [p.id, p._count.notes]))).toEqual({ [noted.id]: 2, [bare.id]: 0 });
  });
});
