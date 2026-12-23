// Phase 408: the console's solution list. Its topic tree counts what the list itself would show
// (the same view, search and sharing), so a technician outside a solution's groups neither sees nor
// counts it; a column picked in Table settings orders the list without widening it; the row menu's
// Move to trash and Restore are checked per solution; New topic needs the right to manage topics.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// The actions read the signed-in person from the session cookie; here the test says who that is.
const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/session", async () => {
  // The real rule: a permission is held when some grant names the module and the action.
  const { scopeFor } = await import("@/lib/permissions");
  return {
    requireUser: async () => session.user,
    can: (user: { grants: Parameters<typeof scopeFor>[0] }, module: string, action: string) => scopeFor(user.grants, module, action) !== null,
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { addTopic, solutionRowAction } from "@/app/(console)/solutions/actions";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { NO_TOPIC_LABEL } from "@/lib/solutions/console-list";
import { SOLUTION_SORTS, type SolutionSortKey } from "@/lib/solutions/list-sort";
import { countByTopic, searchSolutions, solutionListDetails, type SearchOptions, type SolutionViewer } from "@/lib/solutions/service";
import { NO_TOPIC, topicNodes } from "@/lib/solutions/topic-nodes";
import { loadTopicTree, withDescendants } from "@/lib/solutions/topics";

const MARK = "@p408.int.test";
const P = "INTP408 ";
/** A technician group's id as a solution's sharing holds it (the list compares ids only). */
const GROUP = "intp408-group-network";
const people: Record<string, { id: string; name: string }> = {};
const topics: Record<string, string> = {};
const sols: Record<string, { id: string; number: number }> = {};

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const sids = (await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((s) => s.id);
  const tids = (await db.solutionTopic.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((t) => t.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...sids, ...tids] } }, { actorId: { in: uids } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.solution.deleteMany({ where: { id: { in: sids } } });
  // Sub-topics first: a topic with one cannot be deleted.
  await db.solutionTopic.deleteMany({ where: { name: { startsWith: P }, parentId: { not: null }, children: { none: {} } } });
  await db.solutionTopic.deleteMany({ where: { name: { startsWith: P }, parentId: { not: null } } });
  await db.solutionTopic.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

/** A signed-in technician with the solution permissions named, in the groups given. */
function signedIn(key: string, actions: string[], groupIds: string[] = []): CurrentUser {
  return {
    id: people[key].id,
    email: `${key}${MARK}`,
    name: people[key].name,
    userType: "TECHNICIAN",
    siteId: null,
    grants: actions.map((action) => ({ module: "solutions", action, scope: "ALL" as const })),
    groupIds,
    siteIds: [],
  };
}
const as = (user: CurrentUser) => {
  session.user = user;
};
const viewerOf = (key: string, groupIds: string[] = [], canApprove = false): SolutionViewer => ({ id: people[key].id, groupIds, canApprove });

async function solution(key: string, title: string, data: Record<string, unknown> = {}) {
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
  const s = await db.solution.create({
    data: { number: Number(nextval), title: `${P}${title}`, content: "Restart the spooler, zebrafish.", authorId: people.author.id, status: "APPROVED", isPublic: false, ...data },
  });
  sols[key] = { id: s.id, number: s.number };
  return s;
}

const topicForm = (name: string, parentId = "", ownerId = "") => {
  const f = new FormData();
  f.set("name", name);
  if (parentId) f.set("parentId", parentId);
  if (ownerId) f.set("ownerId", ownerId);
  return f;
};
const isDeleted = async (key: string) => (await db.solution.findUniqueOrThrow({ where: { id: sols[key].id }, select: { isDeleted: true } })).isDeleted;

beforeAll(async () => {
  await cleanup();
  for (const [key, name] of [
    ["author", "P408 Author"],
    ["peer", "P408 Peer"],
    ["outsider", "P408 Outsider"],
    ["approver", "P408 Approver"],
    ["editor", "P408 Editor"],
  ] as const) {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN" } });
    people[key] = { id: u.id, name: u.name };
  }
  topics.hardware = (await db.solutionTopic.create({ data: { name: `${P}Hardware` } })).id;
  topics.printers = (await db.solutionTopic.create({ data: { name: `${P}Printers`, parentId: topics.hardware } })).id;
  topics.software = (await db.solutionTopic.create({ data: { name: `${P}Software` } })).id;
  topics.empty = (await db.solutionTopic.create({ data: { name: `${P}Unused` } })).id;

  // Three published solutions: one under the sub-topic, one under its parent shared with one group
  // only, one under no topic. Then a draft, and one in the trash.
  await solution("alpha", "Alpha jam", { topicId: topics.printers, views: 5, helpfulCount: 1, reviewAt: new Date("2030-01-01T00:00:00Z"), createdAt: new Date("2024-01-01T00:00:00Z") });
  await solution("bravo", "Bravo toner", { topicId: topics.hardware, views: 9, helpfulCount: 4, sharedGroupIds: [GROUP], reviewAt: new Date("2031-01-01T00:00:00Z"), createdAt: new Date("2024-01-02T00:00:00Z") });
  await solution("charlie", "Charlie loose", { topicId: null, views: 1, helpfulCount: 0, createdAt: new Date("2024-01-03T00:00:00Z") });
  await solution("delta", "Delta draft", { topicId: topics.software, status: "DRAFT" });
  await solution("echo", "Echo trashed", { topicId: topics.printers, isDeleted: true });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** What the list's Published view shows this viewer of the test's own solutions, before a topic is picked. */
const published = (viewer: SolutionViewer): SearchOptions => ({ status: "APPROVED", viewer, authorId: people.author.id });

describe("the topic tree's counts", () => {
  it("counts a solution shared with one group for its members, its author and an approver, and for nobody else", async () => {
    const outsider = await countByTopic(published(viewerOf("outsider")));
    expect(outsider.get(topics.printers)).toBe(1);
    expect(outsider.get(topics.hardware)).toBeUndefined();
    expect(outsider.get(null)).toBe(1);

    for (const viewer of [viewerOf("peer", [GROUP]), viewerOf("author"), viewerOf("approver", [], true)]) {
      const counts = await countByTopic(published(viewer));
      expect(counts.get(topics.hardware)).toBe(1);
      expect(counts.get(topics.printers)).toBe(1);
      expect(counts.get(null)).toBe(1);
    }
    // A member of another group is an outsider to it.
    expect((await countByTopic(published(viewerOf("peer", ["intp408-group-other"])))).get(topics.hardware)).toBeUndefined();
  });

  it("counts the view the list is on: drafts, and the trash, each by itself", async () => {
    const drafts = await countByTopic({ status: "DRAFT", viewer: viewerOf("author"), authorId: people.author.id });
    expect([...drafts.entries()]).toEqual([[topics.software, 1]]);
    const trash = await countByTopic({ deleted: true, viewer: viewerOf("outsider"), authorId: people.author.id });
    expect([...trash.entries()]).toEqual([[topics.printers, 1]]);
    // Neither is among the published ones.
    const live = await countByTopic(published(viewerOf("approver", [], true)));
    expect(live.get(topics.software)).toBeUndefined();
    expect(live.get(topics.printers)).toBe(1);
  });

  it("counts within a search", async () => {
    const counts = await countByTopic({ ...published(viewerOf("approver", [], true)), q: "toner" });
    expect([...counts.entries()]).toEqual([[topics.hardware, 1]]);
    // The outsider's search finds nothing to count: the one match is not shared with them.
    expect((await countByTopic({ ...published(viewerOf("outsider")), q: "toner" })).size).toBe(0);
  });

  it("leaves out the topic picked, so every branch keeps its own count", async () => {
    const all = await countByTopic(published(viewerOf("approver", [], true)));
    const picked = await countByTopic({ ...published(viewerOf("approver", [], true)), topicIds: [topics.printers] });
    const loose = await countByTopic({ ...published(viewerOf("approver", [], true)), noTopic: true });
    expect([...picked.entries()].sort()).toEqual([...all.entries()].sort());
    expect([...loose.entries()].sort()).toEqual([...all.entries()].sort());
  });

  it("makes a tree whose every branch says what the list then shows", async () => {
    const tree = await loadTopicTree();
    for (const viewer of [viewerOf("outsider"), viewerOf("peer", [GROUP])]) {
      const shown = published(viewer);
      const counts = await countByTopic(shown);
      const nodes = topicNodes(tree, counts, "", (t) => `/solutions?topic=${t}`, { keepEmpty: true, looseLabel: NO_TOPIC_LABEL, openCurrent: true });
      const hardware = nodes.find((n) => n.key === topics.hardware)!;
      const printers = hardware.children!.find((n) => n.key === topics.printers)!;
      // A topic counts its sub-topics; the group's solution is in it for the member only.
      expect(hardware.count).toBe(viewer.groupIds.length ? 2 : 1);
      expect(printers.count).toBe(1);
      // A topic with nothing in it is still listed, and so is "No topic".
      expect(nodes.find((n) => n.key === topics.empty)!.count).toBe(0);
      const none = nodes[nodes.length - 1];
      expect([none.key, none.label, none.count]).toEqual([NO_TOPIC, NO_TOPIC_LABEL, 1]);

      const inHardware = await searchSolutions({ ...shown, topicIds: withDescendants(tree, topics.hardware), limit: 100 });
      expect(inHardware.total).toBe(hardware.count);
      const inPrinters = await searchSolutions({ ...shown, topicIds: withDescendants(tree, topics.printers), limit: 100 });
      expect(inPrinters.hits.map((h) => h.id)).toEqual([sols.alpha.id]);
      const inNone = await searchSolutions({ ...shown, noTopic: true, limit: 100 });
      expect(inNone.hits.map((h) => h.id)).toEqual([sols.charlie.id]);
    }
  });
});

describe("the column that sorts the list", () => {
  const everyone = () => published(viewerOf("approver", [], true));
  const order = async (key: SolutionSortKey, dir: "asc" | "desc", o: SearchOptions = everyone()) => (await searchSolutions({ ...o, sort: { key, dir }, limit: 100 })).hits.map((h) => h.id);
  const ids = (...keys: string[]) => keys.map((k) => sols[k].id);

  it("orders by each column, both ways", async () => {
    expect(await order("number", "asc")).toEqual(ids("alpha", "bravo", "charlie"));
    expect(await order("number", "desc")).toEqual(ids("charlie", "bravo", "alpha"));
    expect(await order("title", "asc")).toEqual(ids("alpha", "bravo", "charlie"));
    expect(await order("title", "desc")).toEqual(ids("charlie", "bravo", "alpha"));
    expect(await order("views", "desc")).toEqual(ids("bravo", "alpha", "charlie"));
    expect(await order("views", "asc")).toEqual(ids("charlie", "alpha", "bravo"));
    expect(await order("helpful", "desc")).toEqual(ids("bravo", "alpha", "charlie"));
    expect(await order("createdAt", "asc")).toEqual(ids("alpha", "bravo", "charlie"));
    expect(await order("createdAt", "desc")).toEqual(ids("charlie", "bravo", "alpha"));
  });

  it("puts a solution with no topic or no review date last, whichever way", async () => {
    // By the topic's name: Hardware (Bravo) before Printers (Alpha); Charlie has no topic.
    expect(await order("topic", "asc")).toEqual(ids("bravo", "alpha", "charlie"));
    expect(await order("topic", "desc")).toEqual(ids("alpha", "bravo", "charlie"));
    expect(await order("reviewAt", "asc")).toEqual(ids("alpha", "bravo", "charlie"));
    expect(await order("reviewAt", "desc")).toEqual(ids("bravo", "alpha", "charlie"));
  });

  it("breaks a tie by number, newest first", async () => {
    // One author and one status for all three.
    expect(await order("author", "asc")).toEqual(ids("charlie", "bravo", "alpha"));
    expect(await order("status", "desc")).toEqual(ids("charlie", "bravo", "alpha"));
  });

  it("runs every choice Table settings offers, and never changes which solutions are found", async () => {
    const plain = (await searchSolutions({ ...everyone(), limit: 100 })).hits.map((h) => h.id).sort();
    expect(plain).toEqual(ids("alpha", "bravo", "charlie").sort());
    for (const key of Object.keys(SOLUTION_SORTS) as SolutionSortKey[]) {
      for (const dir of ["asc", "desc"] as const) expect((await order(key, dir)).sort()).toEqual(plain);
    }
  });

  it("goes before a search's best match, and still leaves out what is not shared", async () => {
    // Every one of them holds the word.
    expect(await order("title", "desc", { ...everyone(), q: "zebrafish" })).toEqual(ids("charlie", "bravo", "alpha"));
    expect(await order("views", "desc", { ...everyone(), q: "zebrafish" })).toEqual(ids("bravo", "alpha", "charlie"));
    // The outsider's list, sorted by the column that would put the group's solution first, has no place for it.
    expect(await order("views", "desc", published(viewerOf("outsider")))).toEqual(ids("alpha", "charlie"));
    expect(await order("views", "desc", { ...published(viewerOf("outsider")), q: "zebrafish" })).toEqual(ids("alpha", "charlie"));
  });

  it("keeps the list's own order when no column is picked", async () => {
    const latest = (await searchSolutions({ ...everyone(), limit: 100 })).hits;
    const times = latest.map((h) => h.updatedAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });
});

describe("the list's details of a page of solutions", () => {
  it("come back only for the solutions shared with the technician, whatever ids are asked for", async () => {
    const asked = [sols.alpha.id, sols.bravo.id, sols.charlie.id];
    const outsider = await solutionListDetails(asked, viewerOf("outsider"));
    expect([...outsider.keys()].sort()).toEqual([sols.alpha.id, sols.charlie.id].sort());
    expect(outsider.get(sols.bravo.id)).toBeUndefined();

    for (const viewer of [viewerOf("peer", [GROUP]), viewerOf("author"), viewerOf("approver", [], true)]) {
      const got = await solutionListDetails(asked, viewer);
      expect(got.size).toBe(3);
      expect(got.get(sols.bravo.id)).toMatchObject({ authorId: people.author.id, author: { name: "P408 Author" }, sharedGroupIds: [GROUP] });
    }
    const alpha = (await solutionListDetails([sols.alpha.id], viewerOf("outsider"))).get(sols.alpha.id)!;
    expect(alpha.reviewAt?.toISOString()).toBe("2030-01-01T00:00:00.000Z");
    expect(alpha.createdAt.toISOString()).toBe("2024-01-01T00:00:00.000Z");
  });

  it("are nothing for no ids, and for ids that are no solution", async () => {
    expect((await solutionListDetails([], viewerOf("approver", [], true))).size).toBe(0);
    expect((await solutionListDetails(["nope"], viewerOf("approver", [], true))).size).toBe(0);
  });
});

describe("Move to trash and Restore from a row's menu", () => {
  it("is refused without the delete permission, and the solution stays where it was", async () => {
    as(signedIn("outsider", ["view", "edit", "create"]));
    expect(await solutionRowAction(sols.alpha.id, "trash")).toEqual({ error: "You cannot delete solutions." });
    expect(await isDeleted("alpha")).toBe(false);
    expect(await solutionRowAction(sols.echo.id, "restore")).toEqual({ error: "You cannot restore solutions." });
    expect(await isDeleted("echo")).toBe(true);
  });

  it("is refused without the right to see solutions at all", async () => {
    as(signedIn("outsider", ["delete"]));
    expect(await solutionRowAction(sols.alpha.id, "trash")).toEqual({ error: "You cannot delete solutions." });
    expect(await isDeleted("alpha")).toBe(false);
  });

  it("is refused for a solution that is not shared with the person, as for one that is not there", async () => {
    as(signedIn("outsider", ["view", "delete"]));
    expect(await solutionRowAction(sols.bravo.id, "trash")).toEqual({ error: "You cannot change this solution." });
    expect(await isDeleted("bravo")).toBe(false);
    expect(await solutionRowAction("no-such-solution", "trash")).toEqual({ error: "You cannot change this solution." });
    // A member of another group is no nearer.
    as(signedIn("outsider", ["view", "delete"], ["intp408-group-other"]));
    expect(await solutionRowAction(sols.bravo.id, "trash")).toEqual({ error: "You cannot change this solution." });
    expect(await isDeleted("bravo")).toBe(false);
  });

  it("says so when the solution is already where the action would put it", async () => {
    as(signedIn("outsider", ["view", "delete"]));
    expect(await solutionRowAction(sols.alpha.id, "restore")).toEqual({ error: "This solution is not in the trash." });
    expect(await solutionRowAction(sols.echo.id, "trash")).toEqual({ error: "This solution is already in the trash." });
    expect(await isDeleted("alpha")).toBe(false);
    expect(await isDeleted("echo")).toBe(true);
  });

  it("does nothing for an action that is neither", async () => {
    as(signedIn("approver", ["view", "delete", "approve"]));
    expect(await solutionRowAction(sols.alpha.id, "purge" as "trash")).toEqual({ error: "Choose an action." });
    expect(await isDeleted("alpha")).toBe(false);
    expect(await db.solution.count({ where: { id: sols.alpha.id } })).toBe(1);
  });

  it("moves one solution to the trash and back for a member of its group, and leaves the others alone", async () => {
    as(signedIn("peer", ["view", "delete"], [GROUP]));
    expect(await solutionRowAction(sols.bravo.id, "trash")).toEqual({ ok: true, message: "Moved to the trash." });
    expect(await isDeleted("bravo")).toBe(true);
    expect(await isDeleted("alpha")).toBe(false);
    expect(await isDeleted("charlie")).toBe(false);
    // The trash view counts it now, the published view no longer does.
    expect((await countByTopic({ deleted: true, viewer: viewerOf("peer", [GROUP]), authorId: people.author.id })).get(topics.hardware)).toBe(1);
    expect((await countByTopic(published(viewerOf("peer", [GROUP])))).get(topics.hardware)).toBeUndefined();

    expect(await solutionRowAction(sols.bravo.id, "restore")).toEqual({ ok: true, message: "Restored." });
    expect(await isDeleted("bravo")).toBe(false);
    expect(await isDeleted("echo")).toBe(true);
    expect((await countByTopic(published(viewerOf("peer", [GROUP])))).get(topics.hardware)).toBe(1);
  });

  it("lets the author and an approver act on a solution shared with a group they are not in", async () => {
    as(signedIn("author", ["view", "delete"]));
    expect(await solutionRowAction(sols.bravo.id, "trash")).toEqual({ ok: true, message: "Moved to the trash." });
    as(signedIn("approver", ["view", "delete", "approve"]));
    expect(await solutionRowAction(sols.bravo.id, "restore")).toEqual({ ok: true, message: "Restored." });
    expect(await isDeleted("bravo")).toBe(false);
  });
});

describe("New topic from the list", () => {
  it("is refused without the right to manage topics", async () => {
    as(signedIn("outsider", ["view", "create", "delete", "approve"]));
    expect(await addTopic(undefined, topicForm(`${P}Refused`))).toEqual({ error: "You cannot manage topics." });
    expect(await db.solutionTopic.count({ where: { name: `${P}Refused` } })).toBe(0);
  });

  it("adds a topic at the top or inside another, owned by the person who adds it", async () => {
    as(signedIn("editor", ["view", "edit"]));
    expect(await addTopic(undefined, topicForm(`${P}Network`, "", people.editor.id))).toEqual({ ok: true, message: "Topic added." });
    const top = await db.solutionTopic.findFirstOrThrow({ where: { name: `${P}Network` } });
    expect([top.parentId, top.ownerId]).toEqual([null, people.editor.id]);

    expect(await addTopic(undefined, topicForm(`${P}Wi-Fi`, top.id, people.editor.id))).toEqual({ ok: true, message: "Topic added." });
    const sub = await db.solutionTopic.findFirstOrThrow({ where: { name: `${P}Wi-Fi` } });
    expect(sub.parentId).toBe(top.id);

    // The tree lists both at once, empty as they are.
    const tree = await loadTopicTree();
    const nodes = topicNodes(tree, new Map(), sub.id, (t) => t, { keepEmpty: true, looseLabel: NO_TOPIC_LABEL, openCurrent: true });
    const network = nodes.find((n) => n.key === top.id)!;
    expect([network.count, network.open, network.children!.map((c) => [c.key, c.current])]).toEqual([0, true, [[sub.id, true]]]);
  });

  it("refuses a name already used in the same place, a missing name and a topic that is not there", async () => {
    as(signedIn("editor", ["view", "edit"]));
    expect(await addTopic(undefined, topicForm(`${P}Hardware`))).toEqual({ fieldErrors: { name: ["A topic with this name already exists here."] } });
    expect((await addTopic(undefined, topicForm("  ")))?.fieldErrors?.name).toEqual(["Enter a name."]);
    expect(await addTopic(undefined, topicForm(`${P}Orphan`, "no-such-topic"))).toEqual({ fieldErrors: { parentId: ["That topic no longer exists. Choose another."] } });
    expect(await db.solutionTopic.count({ where: { name: `${P}Orphan` } })).toBe(0);
    // The same name under another topic is a different place.
    expect(await addTopic(undefined, topicForm(`${P}Hardware`, topics.software))).toEqual({ ok: true, message: "Topic added." });
  });

  it("refuses an owner who is not an active technician", async () => {
    as(signedIn("editor", ["view", "edit"]));
    expect(await addTopic(undefined, topicForm(`${P}Owned`, "", "no-such-person"))).toEqual({ fieldErrors: { ownerId: ["Choose an active technician."] } });
    expect(await db.solutionTopic.count({ where: { name: `${P}Owned` } })).toBe(0);
  });
});
