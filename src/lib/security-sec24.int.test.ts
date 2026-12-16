// Security review 2026-12-12, SEC-24: a knowledge base article can be shared with some technician
// groups only. The reports' "Solutions" data set read every article for anyone with the solutions
// view right, so a restricted article's title, status and counts showed in that person's reports,
// exports and scheduled mails. The data set now applies the article page's sharing rule.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadUserContext, type CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { ReportConfigSchema } from "@/lib/reports/config";
import { resolveDataset } from "@/lib/reports/datasets";
import { runReport } from "@/lib/reports/run";
import { createSolution } from "@/lib/solutions/service";

vi.mock("server-only", () => ({}));

const MARK = "@sec24.int.test";
const P = "INTSEC24 ";
type Person = "author" | "inGroup" | "otherGroup" | "noGroup" | "approver";
const ids = {} as Record<Person, string>;
const groups = { a: "", b: "" };
const TITLES = { shared: `${P}Shared with Network only`, open: `${P}Shared with everyone` };

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const solutions = (await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((s) => s.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityType: "Solution", entityId: { in: solutions } }, { actorId: { in: uids } }] } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: uids } }, { entityType: "Solution", entityId: { in: solutions } }] } });
  await db.solution.deleteMany({ where: { id: { in: solutions } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
}

const me = async (key: Person): Promise<CurrentUser> => (await loadUserContext(ids[key]))!;

/** The test's article titles the person's "Solutions" report data set reads. */
async function titlesFor(key: Person) {
  const scope = (await resolveDataset("solutions"))!.scope(await me(key));
  if (!scope) return null;
  const rows = await db.solution.findMany({ where: { AND: [scope, { title: { startsWith: P } }] }, select: { title: true } });
  return rows.map((r) => r.title).sort();
}

beforeAll(async () => {
  await cleanup();
  groups.a = (await db.technicianGroup.create({ data: { name: `${P}Network` } })).id;
  groups.b = (await db.technicianGroup.create({ data: { name: `${P}Desktop` } })).id;
  const role = async (name: string) => (await db.role.findUniqueOrThrow({ where: { name } })).id;
  const make = async (key: Person, roleName: string, groupIds: string[]) => {
    const u = await db.user.create({
      data: {
        email: `${key}${MARK}`,
        name: `SEC24 ${key}`,
        userType: "TECHNICIAN",
        roles: { create: { roleId: await role(roleName) } },
        technicianGroups: { create: groupIds.map((groupId) => ({ groupId })) },
      },
    });
    ids[key] = u.id;
  };
  await make("author", "Technician", [groups.b]);
  await make("inGroup", "Technician", [groups.a]);
  await make("otherGroup", "Technician", [groups.b]);
  await make("noGroup", "Technician", []);
  await make("approver", "Administrator", []);
  const author = { id: ids.author, name: "SEC24 author", type: "user" as const };
  await createSolution({ title: TITLES.shared, content: "Steps." }, author, { submit: true, canApprove: true, sharedGroupIds: [groups.a] });
  await createSolution({ title: TITLES.open, content: "Steps." }, author, { submit: true, canApprove: true });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("SEC-24: the Solutions report data set follows article sharing", () => {
  it("leaves out articles shared with other groups only", async () => {
    expect(await titlesFor("otherGroup")).toEqual([TITLES.open]);
    expect(await titlesFor("noGroup")).toEqual([TITLES.open]);
  });

  it("includes them for the people the article's page is open to", async () => {
    const both = [TITLES.open, TITLES.shared].sort();
    expect(await titlesFor("inGroup")).toEqual(both);
    expect(await titlesFor("author")).toEqual(both);
    expect(await titlesFor("approver")).toEqual(both);
  });

  it("keeps the restricted title out of a report run", async () => {
    const config = ReportConfigSchema.parse({ dataset: "solutions", type: "tabular", period: "all", columns: ["number", "title"] });
    const run = await runReport(config, await me("otherGroup"));
    expect(run.ok).toBe(true);
    if (!run.ok || run.result.kind !== "tabular") throw new Error("expected a table");
    const cells = run.result.rows.flatMap((r) => r.cells.map(String));
    expect(cells).not.toContain(TITLES.shared);
  });
});
