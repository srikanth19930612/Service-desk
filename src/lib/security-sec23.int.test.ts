// Security review 2026-12-12, SEC-23: a knowledge base article can be shared with some technician
// groups only, and its page and print view hide it from everyone else. The file download
// (/attachments/[id]) checked only the solutions view right, so a technician outside those groups
// could still download the article's files given a file's id. The download now applies the same
// sharing check as the article's page.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/attachments/[id]/route";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import { createSolution } from "@/lib/solutions/service";
import { removeStoredFile, saveBuffer } from "@/lib/storage";

const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@sec23.int.test";
const P = "INTSEC23 ";
type Person = "author" | "inGroup" | "otherGroup" | "noGroup" | "approver" | "requester";
const tokens: Record<string, string> = {};
const ids = {} as Record<Person, string>;
const groups = { a: "", b: "" };
const files = { shared: "", open: "" };
const storageKeys: string[] = [];

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const solutions = (await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((s) => s.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityType: "Solution", entityId: { in: solutions } }, { actorId: { in: uids } }] } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: uids } }, { entityType: "Solution", entityId: { in: solutions } }] } });
  await db.solution.deleteMany({ where: { id: { in: solutions } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
}

const download = async (who: Person, attachmentId: string) => {
  jar.token = tokens[who];
  const res = await GET(new Request(`http://localhost/attachments/${attachmentId}`), { params: Promise.resolve({ id: attachmentId }) } as never);
  return res.status === 200 ? `200 ${await res.text()}` : res.status;
};

beforeAll(async () => {
  await cleanup();
  groups.a = (await db.technicianGroup.create({ data: { name: `${P}Network` } })).id;
  groups.b = (await db.technicianGroup.create({ data: { name: `${P}Desktop` } })).id;
  const role = async (name: string) => (await db.role.findUniqueOrThrow({ where: { name } })).id;
  const make = async (key: Person, userType: "TECHNICIAN" | "REQUESTER", roleName: string, groupIds: string[]) => {
    const u = await db.user.create({
      data: {
        email: `${key}${MARK}`,
        name: `SEC23 ${key}`,
        userType,
        roles: { create: { roleId: await role(roleName) } },
        technicianGroups: { create: groupIds.map((groupId) => ({ groupId })) },
      },
    });
    tokens[key] = `sec23-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(tokens[key]), expiresAt: new Date(Date.now() + 3_600_000) } });
    ids[key] = u.id;
  };
  await make("author", "TECHNICIAN", "Technician", [groups.b]);
  await make("inGroup", "TECHNICIAN", "Technician", [groups.a]);
  await make("otherGroup", "TECHNICIAN", "Technician", [groups.b]);
  await make("noGroup", "TECHNICIAN", "Technician", []);
  await make("approver", "TECHNICIAN", "Administrator", []);
  await make("requester", "REQUESTER", "Requester", []);
  const author = { id: ids.author, name: "SEC23 author", type: "user" as const };
  // One article shared with group A only, one shared with every technician; a file on each.
  for (const [key, shared] of [["shared", [groups.a]], ["open", []]] as const) {
    const stored = await saveBuffer(`${key}.txt`, "text/plain", Buffer.from(`${key} file`));
    storageKeys.push(stored.storageKey);
    const { id } = await createSolution({ title: `${P}${key} article`, content: "Steps.", isPublic: false }, author, { submit: true, canApprove: true, files: [stored], sharedGroupIds: [...shared] });
    files[key] = (await db.attachment.findFirstOrThrow({ where: { solutionId: id }, select: { id: true } })).id;
  }
});

afterAll(async () => {
  await cleanup();
  for (const key of storageKeys) await removeStoredFile(key);
  await db.$disconnect();
});

describe("SEC-23: knowledge base files follow the article's sharing", () => {
  it("refuses a technician the article is not shared with", async () => {
    expect(await download("otherGroup", files.shared)).toBe(404);
    expect(await download("noGroup", files.shared)).toBe(404);
  });

  it("serves the technicians the article's page is open to", async () => {
    expect(await download("inGroup", files.shared)).toBe("200 shared file");
    // The author, though outside group A, and anyone who may approve articles.
    expect(await download("author", files.shared)).toBe("200 shared file");
    expect(await download("approver", files.shared)).toBe("200 shared file");
  });

  it("leaves an article shared with every technician open to all of them", async () => {
    expect(await download("otherGroup", files.open)).toBe("200 open file");
    expect(await download("noGroup", files.open)).toBe("200 open file");
  });

  it("keeps requesters to the portal's rule: an internal article's file is not theirs", async () => {
    expect(await download("requester", files.shared)).toBe(404);
    expect(await download("requester", files.open)).toBe(404);
  });
});
