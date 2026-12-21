// Phase 397: saves that could undo someone's work without a word. Two saves of a request at the same
// moment both keep their changes (the second waits for the first, then reads what it left), and the
// check for changes made since the page was drawn sees a change still being saved. The Resolution form
// has that check too: saving, moving and closing with it are refused when they would replace what
// someone changed since, until the person saves anyway. "Use this" on a solution adds to the resolution
// as it is now. A comment being added does not hold a save up (the lock is no stronger than the
// update's own), so a reply and a note at once cannot block each other.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { applySolution, resolveRequest } from "@/app/(console)/requests/[number]/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { SEEN_FIELD, seenMark } from "@/lib/edit-collisions";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

// The actions read the signed-in person from the session cookie: the test hands over a real session's.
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

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
const MARK = "@p397.int.test";
const P = "INTP397 ";
let ann: Actor;
let ben: Actor;
let requesterId = "";
const kept: { requests?: Awaited<ReturnType<typeof getSetting<"requests">>>; closure?: Awaited<ReturnType<typeof getSetting<"closure">>> } = {};

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.solution.deleteMany({ where: { title: { startsWith: P } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  kept.requests = await getSetting("requests");
  kept.closure = await getSetting("closure");
  await saveSetting("requests", { ...kept.requests, statusChangeReason: "NONE", statusReasonRequired: false });
  await saveSetting("closure", { ...kept.closure, requireResolution: false, requireClosureCode: false, requireCategory: false, requireTasksClosed: false });
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const make = async (key: string, name: string): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
    return { id: u.id, name: u.name, type: "user" };
  };
  ann = await make("ann", "P397 Ann");
  ben = await make("ben", "P397 Ben");
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P397 Requester" } })).id;
  // The forms are posted by Ann.
  jar.token = `p397-${ann.id}`;
  await db.session.create({ data: { userId: ann.id!, tokenHash: hashToken(jar.token), expiresAt: new Date(Date.now() + 3_600_000) } });
});

afterAll(async () => {
  if (kept.requests) await saveSetting("requests", kept.requests);
  if (kept.closure) await saveSetting("closure", kept.closure);
  await cleanup();
  await db.$disconnect();
});

const make = async (subject: string) => (await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId } as never, ann, { source: "console" })).id;
const read = (id: string) => db.request.findUniqueOrThrow({ where: { id } });
const status = (systemKey: string) => db.status.findUniqueOrThrow({ where: { systemKey } });
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** Runs `work` in a transaction of its own and keeps that open, its changes made but not saved, until `finish`. */
async function heldOpen(work: (tx: Tx) => Promise<unknown>) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let done!: Promise<unknown>;
  await new Promise<void>((ready, failed) => {
    done = db.$transaction(async (tx) => {
      await work(tx);
      ready();
      await gate;
    });
    done.catch(failed);
  });
  return {
    finish: async () => {
      release();
      await done;
    },
  };
}

/** Whether the promise settles within `ms`. */
const settles = (p: Promise<unknown>, ms: number) => Promise.race([p.then(() => true, () => true), tick(ms).then(() => false)]);

describe("two saves of a request at the same moment", () => {
  it("both keep what they changed", async () => {
    const id = await make("both kept");
    const before = await read(id);
    const priority = await db.priority.findFirstOrThrow({ where: before.priorityId ? { id: { not: before.priorityId } } : {}, orderBy: { name: "asc" } });
    // Ben's priority is being saved when Ann saves the subject from her own page.
    const first = await heldOpen((tx) => updateRequest(id, { priorityId: priority.id }, ben, { tx }));
    const second = updateRequest(id, { subject: `${P}both kept, renamed` }, ann);
    expect(await settles(second, 700)).toBe(false);
    await first.finish();
    await second;
    const after = await read(id);
    expect(after.subject).toBe(`${P}both kept, renamed`);
    expect(after.priorityId).toBe(priority.id);
    // The history of the one that waited holds its own change only, and comes after the first's.
    const history = await db.auditLog.findMany({ where: { entityId: id, action: "request.updated" }, orderBy: { createdAt: "asc" } });
    const fields = history.map((h) => ((h.changes as { changes?: { field: string }[] })?.changes ?? []).map((c) => c.field));
    expect(fields).toHaveLength(2);
    expect(fields[0]).toContain("priorityId"); // and the SLA's dates, matched again
    expect(fields[1]).toEqual(["subject"]);
  });

  it("the check for changes since the page was drawn sees one still being saved", async () => {
    const id = await make("seen in flight");
    const seen = await seenMark("Request", id);
    await tick();
    const first = await heldOpen((tx) => updateRequest(id, { subject: `${P}seen in flight, by Ben` }, ben, { tx }));
    const second = updateRequest(id, { subject: `${P}seen in flight, by Ann` }, ann, { unseenSince: seen, zone: "UTC" });
    const outcome = second.then(() => null, (e: { fieldErrors?: Record<string, string[]> }) => e.fieldErrors?.overwrite ?? null);
    await settles(outcome, 700);
    await first.finish();
    expect((await outcome)?.join(" ")).toContain("by P397 Ben");
    expect((await read(id)).subject).toBe(`${P}seen in flight, by Ben`);
  });

  it("the later history entry is the later save, though its transaction began first", async () => {
    const id = await make("history order");
    let late!: Promise<unknown>;
    let go!: () => void;
    const gate = new Promise<void>((r) => (go = r));
    await new Promise<void>((ready) => {
      late = db.$transaction(async (tx) => {
        await tx.user.count({ where: { id: ann.id! } });
        ready();
        await gate;
        await updateRequest(id, { subject: `${P}history order, second` }, ann, { tx });
      });
    });
    await tick(30);
    await updateRequest(id, { impactDetails: "first" }, ben);
    const mark = await seenMark("Request", id);
    await tick();
    go();
    await late;
    // A page drawn between the two saves has not seen the second.
    expect((await seenMark("Request", id)).getTime()).toBeGreaterThan(mark.getTime());
  });

  it("a comment being added does not hold a save up", async () => {
    const id = await make("comment open");
    const comment = await heldOpen((tx) => tx.requestComment.create({ data: { requestId: id, kind: "NOTE", isPublic: false, authorId: ben.id, body: "Looking at it" } }));
    const save = updateRequest(id, { subject: `${P}comment open, renamed` }, ann);
    const saved = await settles(save, 3000);
    await comment.finish();
    await save;
    expect(saved).toBe(true);
    expect(await db.requestComment.count({ where: { requestId: id } })).toBe(1);
  });

  it("a requester's reply that reopens the request and a note at once are both kept", async () => {
    const hold = await status("on_hold");
    for (let round = 0; round < 6; round++) {
      const id = await make(`reply and note ${round}`);
      await updateRequest(id, { statusId: hold.id }, ann);
      const both = await Promise.allSettled([
        addComment(id, { kind: "REQUESTER_MESSAGE", body: "Still broken" }, { id: requesterId, name: "P397 Requester", type: "user" }),
        addComment(id, { kind: "NOTE", body: "Ordered the part", isPublic: false }, ben),
      ]);
      expect(both.map((r) => (r.status === "rejected" ? String(r.reason?.message) : "saved"))).toEqual(["saved", "saved"]);
      expect(await db.requestComment.count({ where: { requestId: id } })).toBe(2);
    }
  });
});

describe("the Resolution form", () => {
  /** What the form posts, from a page drawn at `seen`. */
  function form(values: { resolution: string; statusId: string; seen?: Date; overwrite?: boolean; closureComments?: string; then?: string }) {
    const f = new FormData();
    f.set("resolution", values.resolution);
    f.set("resolutionHtml", `<p>${values.resolution}</p>`);
    f.set("resolutionStatusId", values.statusId);
    f.set("closureCodeId", "");
    f.set("closureComments", values.closureComments ?? "");
    if (values.seen) f.set(SEEN_FIELD, values.seen.toISOString());
    if (values.overwrite) f.set("overwrite", "on");
    return f;
  }
  /** A request whose resolution Ben writes after Ann's page was drawn. */
  async function stale(name: string) {
    const id = await make(name);
    const seen = await seenMark("Request", id);
    const drawn = await read(id);
    await tick();
    await updateRequest(id, { resolution: "Ben: replaced the switch port." }, ben);
    return { id, seen, statusId: drawn.statusId };
  }

  it("saving it alone asks before replacing what someone wrote since", async () => {
    const { id, seen, statusId } = await stale("save");
    const refused = await resolveRequest(id, undefined, form({ resolution: "Ann: restarted it.", statusId, seen }));
    expect(refused?.error).toContain("This request was changed after you opened this page.");
    expect(refused?.fieldErrors?.overwrite?.join(" ")).toMatch(/Resolution: changed to Ben: replaced the switch port\. by P397 Ben/);
    expect((await read(id)).resolution).toBe("Ben: replaced the switch port.");
    // Saved anyway: Ann's words.
    const saved = await resolveRequest(id, undefined, form({ resolution: "Ann: restarted it.", statusId, seen, overwrite: true }));
    expect(saved).toMatchObject({ ok: true, message: "Resolution saved." });
    expect((await read(id)).resolution).toBe("Ann: restarted it.");
  });

  it("moving the request with it asks too, and leaves the status as it was", async () => {
    const { id, seen, statusId } = await stale("move");
    const refused = await resolveRequest(id, undefined, form({ resolution: "Ann: waiting for the part.", statusId: (await status("on_hold")).id, seen }));
    expect(refused?.fieldErrors?.overwrite?.join(" ")).toContain("by P397 Ben");
    expect(await read(id)).toMatchObject({ resolution: "Ben: replaced the switch port.", statusId });
  });

  it("resolving the request with it asks too, and leaves it open", async () => {
    const { id, seen, statusId } = await stale("resolve");
    const resolved = (await status("resolved")).id;
    const refused = await resolveRequest(id, undefined, form({ resolution: "Ann: restarted it.", statusId: resolved, seen }));
    expect(refused?.fieldErrors?.overwrite?.join(" ")).toContain("by P397 Ben");
    expect(await read(id)).toMatchObject({ resolution: "Ben: replaced the switch port.", statusId, resolvedAt: null });
    expect(await resolveRequest(id, undefined, form({ resolution: "Ann: restarted it.", statusId: resolved, seen, overwrite: true }))).toMatchObject({ ok: true });
    expect(await read(id)).toMatchObject({ resolution: "Ann: restarted it.", statusId: resolved });
  });

  it("\"as now\" from a page drawn before a status change does not put the old status back", async () => {
    const id = await make("as now");
    const seen = await seenMark("Request", id);
    const asNow = (await read(id)).statusId;
    await tick();
    const hold = (await status("on_hold")).id;
    await updateRequest(id, { statusId: hold }, ben);
    const refused = await resolveRequest(id, undefined, form({ resolution: "Ann: checked the cable.", statusId: asNow, seen }));
    expect(refused?.fieldErrors?.overwrite?.join(" ")).toMatch(/^Status: changed to .* by P397 Ben/);
    expect((await read(id)).statusId).toBe(hold);
  });

  it("saves at once when what changed since is something else, or nothing is", async () => {
    const id = await make("other field");
    const seen = await seenMark("Request", id);
    const { statusId } = await read(id);
    await tick();
    await updateRequest(id, { impactDetails: "Two floors" }, ben);
    expect(await resolveRequest(id, undefined, form({ resolution: "Ann: restarted it.", statusId, seen }))).toMatchObject({ ok: true });
    expect(await read(id)).toMatchObject({ resolution: "Ann: restarted it.", impactDetails: "Two floors" });
  });

  it("\"Use this\" adds a solution to the resolution as it is, and not over one being saved", async () => {
    const id = await make("use this");
    const number = ((await db.solution.aggregate({ _max: { number: true } }))._max.number ?? 0) + 1;
    const s = await db.solution.create({ data: { number, title: `${P}Port`, content: "Move the cable to port 4.", status: "APPROVED", isPublic: true, authorId: ann.id! } });
    await updateRequest(id, { resolution: "Ben: looked at the switch." }, ben);
    expect(await applySolution(id, s.id)).toMatchObject({ ok: true });
    const both = (await read(id)).resolution!;
    expect(both).toContain("Ben: looked at the switch.");
    expect(both).toContain("Move the cable to port 4.");

    // Ben's new resolution is being saved while Ann adds the solution again: his words stay.
    const first = await heldOpen((tx) => updateRequest(id, { resolution: "Ben: rewritten." }, ben, { tx }));
    const adding = applySolution(id, s.id);
    await settles(adding, 700);
    await first.finish();
    const state = await adding;
    const after = (await read(id)).resolution!;
    expect(after).toContain("Ben: rewritten.");
    expect(state?.error).toBe("The resolution was changed at the same moment. Try again.");
    // Tried again, it is added to what he wrote.
    expect(await applySolution(id, s.id)).toMatchObject({ ok: true });
    expect((await read(id)).resolution).toMatch(/^Ben: rewritten\.[\s\S]*Move the cable to port 4\./);
  });
});
