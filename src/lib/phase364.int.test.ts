// Phase 364: requesters with the right raise changes in the portal. The right is our permission
// changes.create held through a role: for a requester the "Change requester" role, ticked on their
// own form in Setup > Users. They raise a change on a short form (title, description, type, reason,
// planned start and end), become its requester, and follow the changes they raised: a list and a
// read-only page each. Reading follows authorship; raising follows the right. The console stays
// closed to them: its layout turns them away and its change actions refuse them.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { saveUser } from "@/app/(console)/admin/users/actions";
import { advanceAction, cancelAction, copyChangeAction, saveChange, trashChangeAction } from "@/app/(console)/changes/actions";
import NewChangePage from "@/app/(console)/changes/new/page";
import ConsoleLayout from "@/app/(console)/layout";
import PortalChangePage from "@/app/portal/changes/[number]/page";
import { raisePortalChange } from "@/app/portal/changes/actions";
import PortalRaiseChangePage from "@/app/portal/changes/new/page";
import { hashToken } from "@/lib/auth/session-token";
import { loadUserContext, type CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { createChange, trashChange } from "@/lib/changes/service";
import { db } from "@/lib/db";
import { CHANGE_REQUESTER_ROLE, MODULES, SYSTEM_ROLES } from "@/lib/permissions";
import { changeRequesterRoleId, holdsChangeRequesterRole, mayRaiseChanges, myChange, myChanges, NO_RIGHT, raiseChange, showsChangesTab } from "@/lib/portal-changes";
import { SETTINGS } from "@/lib/settings";

// The actions read the signed-in person from the session cookie. Here the test hands over the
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
// The console's frame is not drawn here: the layout's own check is what is read.
vi.mock("@/components/console-shell", () => ({ ConsoleShell: () => null }));

const MARK = "@p364.int.test";
const P = "INTP364 ";
type Person = "admin" | "tech" | "ana" | "ben" | "cara";
const tokens: Record<string, string> = {};
const ids = {} as Record<Person, string>;
let typeId = "";
let reasonId = "";
let offReasonId = "";
const TABS = ["requests", "changes"];

const signedInAs = (key: Person | "nobody") => (jar.token = key === "nobody" ? "" : tokens[key]);
const me = async (key: Person): Promise<CurrentUser> => (await loadUserContext(ids[key]))!;
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
/** Posts the portal's form as whoever is signed in; the redirect after a save comes back as its address. */
const raise = async (who: Person | "nobody", fields: Record<string, string>) => {
  signedInAs(who);
  try {
    return await raisePortalChange(undefined, form(fields));
  } catch (err) {
    return (err as Error).message;
  }
};
const thrown = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return "RENDERED";
  } catch (err) {
    return (err as Error).message;
  }
};
/** An administrator saves the requester's form in Setup > Users, with the box ticked or not. */
const saveRequester = async (who: Person, raises: boolean, extra: Record<string, string> = {}) => {
  signedInAs("admin");
  const u = await db.user.findUniqueOrThrow({ where: { id: ids[who] } });
  return thrown(() => saveUser(u.id, undefined, form({ name: u.name, email: u.email, userType: "REQUESTER", isActive: "on", loginEnabled: "on", ...(raises ? { raisesChanges: "on" } : {}), ...extra })));
};
const roleNames = async (who: Person) => (await db.userRole.findMany({ where: { userId: ids[who] }, include: { role: { select: { name: true } } } })).map((r) => r.role.name).sort();
const mine = () => db.change.findMany({ where: { title: { startsWith: P } }, orderBy: { number: "asc" } });
const numberOf = (address: unknown) => Number(String(address).match(/^REDIRECT:\/portal\/changes\/(\d+)$/)?.[1] ?? 0);

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const changes = (await db.change.findMany({ where: { OR: [{ title: { startsWith: P } }, { requesterId: { in: uids } }, { createdById: { in: uids } }] }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityType: "Change", entityId: { in: changes } }, { actorId: { in: uids } }, { entityType: "User", entityId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "Change", entityId: { in: changes } } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: uids } }, { entityType: "Change", entityId: { in: changes } }] } });
  await db.change.deleteMany({ where: { id: { in: changes } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.changeReason.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const role = async (name: string) => (await db.role.findUniqueOrThrow({ where: { name } })).id;
  const make = async (key: Person, userType: "TECHNICIAN" | "REQUESTER", roleName: string) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P364 ${key}`, userType, roles: { create: { roleId: await role(roleName) } } } });
    tokens[key] = `p364-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(tokens[key]), expiresAt: new Date(Date.now() + 3_600_000) } });
    ids[key] = u.id;
  };
  await make("admin", "TECHNICIAN", "Administrator");
  await make("tech", "TECHNICIAN", "Technician");
  await make("ana", "REQUESTER", "Requester");
  await make("ben", "REQUESTER", "Requester");
  await make("cara", "REQUESTER", "Requester");
  typeId = (await db.changeType.findFirstOrThrow({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })).id;
  reasonId = (await db.changeReason.create({ data: { name: `${P}Growth` } })).id;
  offReasonId = (await db.changeReason.create({ data: { name: `${P}Retired`, isActive: false } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the right to raise changes", () => {
  it("is a system role that grants changes.create and nothing else", () => {
    const def = SYSTEM_ROLES.find((r) => r.name === CHANGE_REQUESTER_ROLE)!;
    expect(def.grants).toEqual([{ module: "changes", action: "create", scope: "OWN" }]);
    // The Requester role itself is as it was: nobody gains the right by being a requester.
    expect(SYSTEM_ROLES.find((r) => r.name === "Requester")!.grants.some((g) => g.module === "changes")).toBe(false);
  });

  it("is not a requester's until an administrator ticks it: the action refuses and there is no tab", async () => {
    const ana = await me("ana");
    expect(mayRaiseChanges(ana)).toBe(false);
    expect(await raise("ana", { title: `${P}refused` })).toEqual({ error: NO_RIGHT, fieldErrors: undefined });
    expect(await raiseChange(ana, { title: `${P}refused` })).toEqual({ ok: false, error: NO_RIGHT });
    expect(await mine()).toHaveLength(0);
    expect(await showsChangesTab(ana, TABS)).toBe(false);
    // The form's page refuses by its address too.
    signedInAs("ana");
    expect(await thrown(() => PortalRaiseChangePage())).toBe("REDIRECT:/forbidden");
  });

  it("is given on the requester's own form, as the Change requester role beside Requester", async () => {
    expect(await saveRequester("ana", true)).toMatch(/^REDIRECT:\/admin\/users\?type=REQUESTER&saved=/);
    expect(await roleNames("ana")).toEqual([CHANGE_REQUESTER_ROLE, "Requester"]);
    expect(await holdsChangeRequesterRole(ids.ana)).toBe(true);
    const role = await db.role.findUniqueOrThrow({ where: { name: CHANGE_REQUESTER_ROLE }, include: { permissions: true } });
    expect(role.isSystem).toBe(true);
    expect(role.permissions.map((p) => [p.module, p.action, p.scope])).toEqual([["changes", "create", "OWN"]]);
    // Saved again, there is still one such role and the person holds it once.
    expect(await changeRequesterRoleId()).toBe(role.id);
    await saveRequester("ana", true);
    expect(await roleNames("ana")).toEqual([CHANGE_REQUESTER_ROLE, "Requester"]);
    expect(mayRaiseChanges(await me("ana"))).toBe(true);
    expect(await showsChangesTab(await me("ana"), TABS)).toBe(true);
    // Ticked in Setup or not at all: without the tab's key there is no tab.
    expect(await showsChangesTab(await me("ana"), ["requests"])).toBe(false);
  });

  it("adds one grant and nothing in any other module", async () => {
    const before = (await me("ben")).grants.map((g) => `${g.module}.${g.action}.${g.scope}`).sort();
    const after = (await me("ana")).grants.map((g) => `${g.module}.${g.action}.${g.scope}`).sort();
    expect(after).toEqual([...before, "changes.create.OWN"].sort());
    const ana = await me("ana");
    for (const [module, actions] of Object.entries(MODULES)) {
      for (const action of actions) {
        const had = (before as string[]).some((g) => g.startsWith(`${module}.${action}.`));
        expect(ana.grants.some((g) => g.module === module && g.action === action), `${module}.${action}`).toBe(had || (module === "changes" && action === "create"));
      }
    }
    expect(ana.userType).toBe("REQUESTER");
  });

  it("never gives a requester another role, whatever role ids their form carries", async () => {
    const administrator = (await db.role.findUniqueOrThrow({ where: { name: "Administrator" } })).id;
    await saveRequester("cara", false, { roleIds: administrator });
    expect(await roleNames("cara")).toEqual(["Requester"]);
    expect(mayRaiseChanges(await me("cara"))).toBe(false);
  });
});

describe("raising a change in the portal", () => {
  let number = 0;

  it("creates the change with the person as its requester and the defaults a technician's new change gets", async () => {
    const result = await raise("ana", {
      title: `  ${P}More storage  `,
      description: "The archive share is full.",
      changeTypeId: typeId,
      reasonId,
      scheduledStart: "2031-03-04T09:30",
      scheduledEnd: "2031-03-04T11:00",
      // None of these is on the form, and none is read.
      requesterId: ids.ben,
      ownerId: ids.tech,
      managerId: ids.tech,
      priorityId: (await db.priority.findFirstOrThrow()).id,
      workflowId: "not-a-workflow",
      templateId: "not-a-template",
      retrospective: "on",
    });
    number = numberOf(result);
    expect(number).toBeGreaterThan(0);
    const change = await db.change.findUniqueOrThrow({ where: { number }, include: { status: true, workflow: true } });
    expect(change).toMatchObject({
      title: `${P}More storage`,
      description: "The archive share is full.",
      changeTypeId: typeId,
      reasonId,
      requesterId: ids.ana,
      createdById: ids.ana,
      ownerId: null,
      managerId: null,
      implementerId: null,
      approverId: null,
      cabId: null,
      groupId: null,
      templateId: null,
      priorityId: null,
      riskId: null,
      retrospective: false,
      isDeleted: false,
    });
    expect(change.scheduledEnd!.getTime() - change.scheduledStart!.getTime()).toBe(90 * 60_000);
    // What a technician's new change of that type starts with: the workflow, its first stage and that stage's status.
    const { change: theirs } = await createChange({ title: `${P}by a technician`, changeTypeId: typeId }, { id: ids.tech, name: "P364 tech", type: "user" });
    expect([change.workflowId, change.stage, change.statusId]).toEqual([theirs.workflowId, theirs.stage, theirs.statusId]);
    expect(change.stage).toBe(change.workflow.stages[0]);
    expect(change.status.systemKey).toBe(`${change.stage}.default`);
    // Numbered and recorded as any change is.
    expect(theirs.number).toBe(change.number + 1);
    const history = await db.auditLog.findMany({ where: { entityType: "Change", entityId: change.id } });
    expect(history.map((h) => [h.action, h.actorId])).toEqual([["change.created", ids.ana]]);
  });

  it("returns what is wrong with the form field by field, and creates nothing", async () => {
    const count = (await mine()).length;
    expect(await raise("ana", { title: "   " })).toEqual({ error: "Check the highlighted fields.", fieldErrors: { title: ["Enter a title."] } });
    expect(await raise("ana", { title: `${P}bad lists`, changeTypeId: "no-such-type", reasonId: offReasonId })).toEqual({
      error: "Check the highlighted fields.",
      fieldErrors: { changeTypeId: ["Pick one of the choices."], reasonId: ["Pick one of the choices."] },
    });
    expect(await raise("ana", { title: `${P}bad date`, scheduledStart: "next week", scheduledEnd: "2031-13-40T00:00" })).toEqual({
      error: "Check the highlighted fields.",
      fieldErrors: { scheduledStart: ["Enter a date and time."], scheduledEnd: ["Enter a date and time."] },
    });
    // The console's own rule for the two dates.
    expect(await raise("ana", { title: `${P}backwards`, scheduledStart: "2031-03-04T11:00", scheduledEnd: "2031-03-04T09:30" })).toEqual({
      error: "The end must be after the start.",
      fieldErrors: { scheduledEnd: ["The end must be after the start."] },
    });
    expect(await raise("ana", { title: "x".repeat(251) })).toMatchObject({ error: "Check the highlighted fields.", fieldErrors: { title: [expect.any(String)] } });
    expect((await mine()).length).toBe(count);
  });

  it("needs only a title", async () => {
    const n = numberOf(await raise("ana", { title: `${P}Just a title` }));
    const change = await db.change.findUniqueOrThrow({ where: { number: n } });
    expect(change).toMatchObject({ requesterId: ids.ana, description: null, changeTypeId: null, reasonId: null, scheduledStart: null, scheduledEnd: null });
  });

  it("lists and opens only the person's own changes", async () => {
    await saveRequester("ben", true);
    const bens = numberOf(await raise("ben", { title: `${P}Ben's change` }));
    expect(bens).toBeGreaterThan(0);
    const anas = await myChanges(ids.ana, { skip: 0, take: 50 });
    expect(anas.rows.map((c) => c.title)).toEqual([`${P}Just a title`, `${P}More storage`]);
    expect(anas.total).toBe(2);
    expect((await myChanges(ids.ben, { skip: 0, take: 50 })).rows.map((c) => c.title)).toEqual([`${P}Ben's change`]);
    // The page: their own reads, with what the form took and where the change stands.
    const read = await myChange(ids.ana, number);
    expect(read).toMatchObject({ number, title: `${P}More storage`, description: "The archive share is full.", reason: { name: `${P}Growth` } });
    expect(Object.keys(read!).sort()).toEqual(["changeType", "createdAt", "description", "id", "number", "reason", "scheduledEnd", "scheduledStart", "stage", "status", "title"]);
    // Someone else's, by its number: the same as none.
    expect(await myChange(ids.ana, bens)).toBeNull();
    expect(await myChange(ids.ben, number)).toBeNull();
    expect(await myChange(ids.cara, number)).toBeNull();
    signedInAs("ben");
    expect(await thrown(() => PortalChangePage({ params: Promise.resolve({ number: String(number) }), searchParams: Promise.resolve({}) }))).toBe("NOT_FOUND");
    expect(await thrown(() => PortalChangePage({ params: Promise.resolve({ number: "0x10" }), searchParams: Promise.resolve({}) }))).toBe("NOT_FOUND");
    signedInAs("ana");
    expect(await thrown(() => PortalChangePage({ params: Promise.resolve({ number: String(number) }), searchParams: Promise.resolve({}) }))).toBe("RENDERED");
    // A requester with neither the right nor a change of their own: no tab, an empty list.
    expect(await showsChangesTab(await me("cara"), TABS)).toBe(false);
    expect(await myChanges(ids.cara, { skip: 0, take: 50 })).toEqual({ rows: [], total: 0 });
  });

  it("lists a change the desk logged in the person's name, and not one in the trash", async () => {
    const actor = { id: ids.tech, name: "P364 tech", type: "user" as const };
    const { change: logged } = await createChange({ title: `${P}Logged for Cara`, requesterId: ids.cara }, actor);
    expect((await myChanges(ids.cara, { skip: 0, take: 50 })).rows.map((c) => c.title)).toEqual([`${P}Logged for Cara`]);
    // Reading follows authorship: Cara never had the right, and has the tab once it is ticked.
    expect(await showsChangesTab(await me("cara"), TABS)).toBe(true);
    await trashChange(logged.id, actor);
    expect(await myChanges(ids.cara, { skip: 0, take: 50 })).toEqual({ rows: [], total: 0 });
    expect(await myChange(ids.cara, logged.number)).toBeNull();
    expect(await showsChangesTab(await me("cara"), TABS)).toBe(false);
  });

  it("gives a signed-out caller nothing", async () => {
    const count = (await mine()).length;
    expect(await raise("nobody", { title: `${P}signed out` })).toBe("REDIRECT:/login");
    signedInAs("nobody");
    expect(await thrown(() => PortalChangePage({ params: Promise.resolve({ number: String(number) }), searchParams: Promise.resolve({}) }))).toBe("REDIRECT:/login");
    expect(await thrown(() => PortalRaiseChangePage())).toBe("REDIRECT:/login");
    expect((await mine()).length).toBe(count);
  });

  it("keeps the console closed to a requester who holds the right", async () => {
    const ana = await me("ana");
    const own = await db.change.findUniqueOrThrow({ where: { number } });
    signedInAs("ana");
    // Every console page sits under this layout: it sends anyone who is not a technician to the portal.
    expect(await thrown(() => ConsoleLayout({ children: null, params: Promise.resolve({}) }))).toBe("REDIRECT:/portal");
    // What the console's change list, calendar and change page read by: nothing for this person.
    for (const action of ["view", "edit", "delete", "assign", "close", "approve"]) expect(changeWhereFor(ana, action), action).toBeNull();
    // The console's new-change page checks the same for itself.
    expect(await thrown(() => NewChangePage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) }))).toBe("REDIRECT:/forbidden");
    // Its actions, called directly: the full form's create, and work on the person's own change.
    const count = (await mine()).length;
    expect(await saveChange(null, null, null, undefined, form({ title: `${P}through the console`, ownerId: ids.ana }))).toEqual({ error: "You cannot create changes." });
    expect(await saveChange(own.id, null, null, undefined, form({ title: `${P}renamed` }))).toEqual({ error: "You cannot edit this change." });
    expect(await copyChangeAction(own.id)).toEqual({ error: "You cannot copy this change." });
    expect(await advanceAction(own.id, undefined, form({ comment: "go" }))).toEqual({ error: "You cannot edit this change." });
    expect(await cancelAction(own.id, undefined, form({ comment: "stop" }))).toEqual({ error: "You cannot cancel this change." });
    expect(await trashChangeAction(own.id)).toEqual({ error: "You cannot delete this change." });
    expect((await mine()).length).toBe(count);
    expect(await db.change.findUniqueOrThrow({ where: { id: own.id } })).toMatchObject({ title: own.title, stage: own.stage, statusId: own.statusId, isDeleted: false });
    // A technician is let in by the same layout, and creates through the same action.
    signedInAs("tech");
    expect(await thrown(() => ConsoleLayout({ children: null, params: Promise.resolve({}) }))).toBe("RENDERED");
    expect(await thrown(() => saveChange(null, null, null, undefined, form({ title: `${P}a technician's` })))).toMatch(/^REDIRECT:\/changes\/\d+$/);
  });

  it("stops raising and keeps reading once the right is taken away", async () => {
    await saveRequester("ana", false);
    expect(await roleNames("ana")).toEqual(["Requester"]);
    expect(await holdsChangeRequesterRole(ids.ana)).toBe(false);
    const count = (await mine()).length;
    expect(await raise("ana", { title: `${P}after losing it` })).toEqual({ error: NO_RIGHT, fieldErrors: undefined });
    signedInAs("ana");
    expect(await thrown(() => PortalRaiseChangePage())).toBe("REDIRECT:/forbidden");
    expect((await mine()).length).toBe(count);
    // What they raised is still theirs to read, and the tab stays for it.
    expect((await myChanges(ids.ana, { skip: 0, take: 50 })).total).toBe(2);
    expect(await myChange(ids.ana, number)).toMatchObject({ title: `${P}More storage` });
    expect(await thrown(() => PortalChangePage({ params: Promise.resolve({ number: String(number) }), searchParams: Promise.resolve({}) }))).toBe("RENDERED");
    expect(await showsChangesTab(await me("ana"), TABS)).toBe(true);
    expect(await showsChangesTab(await me("ana"), ["requests"])).toBe(false);
  });
});

describe("the Changes tab's setting", () => {
  it("is a key of portal.navTabs that is off until ticked", () => {
    expect(SETTINGS.portal.parse({}).navTabs).not.toContain("changes");
    expect(SETTINGS.portal.parse({ navTabs: ["requests", "catalog"] }).navTabs).not.toContain("changes");
    expect(SETTINGS.portal.parse({ navTabs: ["", "changes", "requests"] }).navTabs).toEqual(["changes", "requests"]);
  });
});
