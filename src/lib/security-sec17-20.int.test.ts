// Security review 2026-12-12, SEC-17 to SEC-20: each was confirmed live on the dev server by replaying
// a technician's or administrator's call with a weaker person's cookie. These tests make the same
// calls directly, as the browser could, and check that they are refused and change nothing.
//  - SEC-17: a requester ran the console's create-request action (any requester, technician, mail).
//  - SEC-18: a requester posted internal staff notes on their own request.
//  - SEC-19: a requester read a console page by sending router headers that skip the console layout;
//    requireUser() now turns requesters away at every console address (the proxy marks the area).
//  - SEC-20: "Helpdesk settings" overwrote the two-factor setting through the shared settings save.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { saveSettingsForm } from "@/app/(console)/admin/request-settings/actions";
import { deleteNoteAction, editNoteAction, postComment } from "@/app/(console)/requests/[number]/actions";
import { createServiceRequestAction, duplicateAction } from "@/app/(console)/requests/[number]/tool-actions";
import { createRequestAction, updateRequestAction } from "@/app/(console)/requests/form-actions";
import { AREA_HEADER } from "@/lib/auth/area";
import { requireTechnician, requireUser } from "@/lib/auth/session";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { createRequest } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";

// The actions read the signed-in person from the session cookie, and requireUser() reads the area
// header the proxy sets. Here the test sets both; a redirect is thrown so it can be read.
const jar = vi.hoisted(() => ({ token: "", area: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined) }),
  headers: async () => new Headers(jar.area ? { "x-sd-area": jar.area } : {}),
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

const MARK = "@sec17-20.int.test";
const P = "INTSEC1720 ";
const HELPDESK_ROLE = "INTSEC1720 Helpdesk settings only";
type Person = "admin" | "helpdesk" | "ana" | "ben";
const tokens: Record<string, string> = {};
const ids = {} as Record<Person, string>;
let anasRequest = "";

const signedInAs = (key: Person, area = "") => {
  jar.token = tokens[key];
  jar.area = area;
};
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
const outcome = async (run: () => Promise<unknown>) => {
  try {
    return await run();
  } catch (err) {
    return (err as Error).message;
  }
};

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const requests = (await db.request.findMany({ where: { OR: [{ subject: { startsWith: P } }, { requesterId: { in: uids } }, { createdById: { in: uids } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityType: "Request", entityId: { in: requests } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: requests } } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: uids } }, { entityType: "Request", entityId: { in: requests } }] } });
  await db.request.deleteMany({ where: { id: { in: requests } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: HELPDESK_ROLE } });
}

beforeAll(async () => {
  await cleanup();
  const roleId = async (name: string) => (await db.role.findUniqueOrThrow({ where: { name } })).id;
  const helpdesk = await db.role.create({ data: { name: HELPDESK_ROLE, permissions: { create: [{ module: "admin.helpdesk", action: "manage" }] } } });
  const make = async (key: Person, userType: "TECHNICIAN" | "REQUESTER", role: string) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `SEC ${key}`, userType, roles: { create: { roleId: role } } } });
    tokens[key] = `sec1720-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(tokens[key]), expiresAt: new Date(Date.now() + 3_600_000) } });
    ids[key] = u.id;
  };
  await make("admin", "TECHNICIAN", await roleId("Administrator"));
  await make("helpdesk", "TECHNICIAN", helpdesk.id);
  await make("ana", "REQUESTER", await roleId("Requester"));
  await make("ben", "REQUESTER", await roleId("Requester"));
  const r = await createRequest({ kind: "INCIDENT", subject: `${P}Ana's own request`, requesterId: ids.ana }, { id: ids.ana, name: "SEC ana", type: "user" });
  anasRequest = r.id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("SEC-17: the console's request form is for technicians", () => {
  it("refuses a requester who posts the create action, from a portal address too, and creates nothing", async () => {
    const before = await db.request.count({ where: { subject: { startsWith: `${P}raised` } } });
    for (const area of ["console", "other", ""]) {
      signedInAs("ana", area);
      const fields = { subject: `${P}raised by a requester`, requesterId: ids.ben, technicianId: ids.admin, emailsToNotify: "someone@example.com" };
      expect(await outcome(() => createRequestAction(null, "INCIDENT", undefined, form(fields)))).toBe("REDIRECT:/portal");
    }
    expect(await db.request.count({ where: { subject: { startsWith: `${P}raised` } } })).toBe(before);
  });

  it("refuses a requester who posts the console's edit action on their own request", async () => {
    signedInAs("ana", "other");
    expect(await outcome(() => updateRequestAction(anasRequest, undefined, form({ technicianId: ids.admin })))).toBe("REDIRECT:/portal");
    expect((await db.request.findUniqueOrThrow({ where: { id: anasRequest } })).technicianId).toBeNull();
  });
});

describe("SEC-18: requesters cannot post console notes", () => {
  it("refuses the console's note action on the requester's own request, and stores no note", async () => {
    signedInAs("ana", "other");
    const res = await outcome(() => postComment(anasRequest, undefined, form({ kind: "NOTE", body: `${P}note by a requester` })));
    expect(res).toBe("REDIRECT:/portal");
    expect(await db.requestComment.count({ where: { requestId: anasRequest, body: { startsWith: P } } })).toBe(0);
  });

  it("refuses the console's other request-page actions a requester's own request let through", async () => {
    signedInAs("ana", "other");
    const before = await db.request.count({ where: { requesterId: ids.ana } });
    // "view" actions: duplicating the request, raising a service request from it.
    expect(await outcome(() => duplicateAction(anasRequest))).toBe("REDIRECT:/portal");
    expect(await outcome(() => createServiceRequestAction(anasRequest, undefined, form({})))).toBe("REDIRECT:/portal");
    expect(await outcome(() => deleteNoteAction("no-such-note"))).toBe("REDIRECT:/portal");
    expect(await outcome(() => editNoteAction("no-such-note", undefined, form({ body: "x" })))).toBe("REDIRECT:/portal");
    expect(await db.request.count({ where: { requesterId: ids.ana } })).toBe(before);
  });
});

describe("SEC-19: every console address is closed to requesters, not only where the layout renders", () => {
  it("sends a requester at a console address to the portal", async () => {
    signedInAs("ana", "console");
    expect(await outcome(() => requireUser())).toBe("REDIRECT:/portal");
  });

  it("lets a requester through outside the console, and a technician everywhere", async () => {
    signedInAs("ana", "other");
    expect(((await requireUser()) as { id: string }).id).toBe(ids.ana);
    signedInAs("admin", "console");
    expect(((await requireUser()) as { id: string }).id).toBe(ids.admin);
    expect(((await requireTechnician()) as { id: string }).id).toBe(ids.admin);
  });

  it("names the header the proxy sets", () => {
    expect(AREA_HEADER).toBe("x-sd-area");
  });
});

describe("SEC-20: the shared settings save writes only its own settings", () => {
  const STORED = ["twoFactor", "mail", "entraSignIn", "backups", "retention", "privacy"];
  for (const key of [...STORED, "constructor", "toString"]) {
    it(`refuses the key "${key}" and changes nothing`, async () => {
      // The stored row, kept to put back: run against code without the fix (an A/B check), the save
      // would write defaults over these shared settings, which is the very hole being tested.
      const row = STORED.includes(key) ? await db.setting.findUnique({ where: { key } }) : null;
      const before = STORED.includes(key) ? JSON.stringify(await getSetting(key as never)) : null;
      const audits = await db.auditLog.count({ where: { actorId: ids.helpdesk } });
      signedInAs("helpdesk", "console");
      try {
        const res = await outcome(() => saveSettingsForm(key as never, undefined, form({ required: "none" })));
        expect(res).toEqual({ error: "These settings are saved on their own page." });
        if (before !== null) expect(JSON.stringify(await getSetting(key as never))).toBe(before);
        expect(await db.auditLog.count({ where: { actorId: ids.helpdesk } })).toBe(audits);
      } finally {
        if (STORED.includes(key)) {
          const now = await db.setting.findUnique({ where: { key } });
          if (JSON.stringify(now?.value) !== JSON.stringify(row?.value)) {
            if (row) await db.setting.update({ where: { key }, data: { value: row.value as never } });
            else await db.setting.deleteMany({ where: { key } });
          }
        }
      }
    });
  }

  it("still asks each page's own right: Helpdesk settings cannot save the portal's settings", async () => {
    signedInAs("helpdesk", "console");
    expect(await outcome(() => saveSettingsForm("portal", undefined, form({})))).toBe("REDIRECT:/forbidden");
  });
});
