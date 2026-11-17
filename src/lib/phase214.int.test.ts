// Phase 214: each person's Display density per list, on their user record beside (and apart from)
// their refresh frequency.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { listDensityFor, listRefreshFor, saveListDensity, saveListRefresh } from "@/lib/list-refresh-store";

const MARK = "@p214.int.test";
let ann = "";
let bob = "";

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  ann = (await db.user.create({ data: { email: `ann${MARK}`, name: "P214 Ann", userType: "TECHNICIAN" } })).id;
  bob = (await db.user.create({ data: { email: `bob${MARK}`, name: "P214 Bob", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("display density", () => {
  it("is Comfort until chosen, and kept per person and per list", async () => {
    expect(await listDensityFor(ann, "requests")).toBe("comfort");
    await saveListDensity(ann, "requests", "compact");
    await saveListDensity(ann, "changes", "compact");
    expect(await listDensityFor(ann, "requests")).toBe("compact");
    expect(await listDensityFor(ann, "problems")).toBe("comfort");
    expect(await listDensityFor(bob, "requests")).toBe("comfort");
    // Back to Comfort leaves the list out.
    await saveListDensity(ann, "changes", "comfort");
    expect((await db.user.findUniqueOrThrow({ where: { id: ann }, select: { listDensity: true } })).listDensity).toEqual({ requests: "compact" });
  });

  it("leaves the refresh frequency alone, and the other way round", async () => {
    await saveListRefresh(bob, "projects", 5);
    await saveListDensity(bob, "projects", "compact");
    expect(await listRefreshFor(bob, "projects")).toBe(5);
    await saveListRefresh(bob, "projects", 0);
    expect(await listDensityFor(bob, "projects")).toBe("compact");
  });

  it("ignores what is stored that is not a choice, and a person who is gone", async () => {
    await db.user.update({ where: { id: bob }, data: { listDensity: { projects: "tight", releases: "compact", contracts: "compact" } } });
    expect(await listDensityFor(bob, "projects")).toBe("comfort");
    expect(await listDensityFor(bob, "releases")).toBe("compact");
    await expect(saveListDensity("no-such-user", "projects", "compact")).resolves.toBeUndefined();
    expect(await listDensityFor("no-such-user", "projects")).toBe("comfort");
  });
});
