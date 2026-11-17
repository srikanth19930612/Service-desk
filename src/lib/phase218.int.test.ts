// Phase 218: each person's favourite views per list, on their user record apart from the other
// list settings.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { favouriteViewsFor, setFavouriteView } from "@/lib/favourite-views-store";
import { listDensityFor, saveListDensity } from "@/lib/list-refresh-store";

const MARK = "@p218.int.test";
let ann = "";
let bob = "";

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  ann = (await db.user.create({ data: { email: `ann${MARK}`, name: "P218 Ann", userType: "TECHNICIAN" } })).id;
  bob = (await db.user.create({ data: { email: `bob${MARK}`, name: "P218 Bob", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("favourite views", () => {
  it("are none until starred, and kept per person and per list in the order starred", async () => {
    expect(await favouriteViewsFor(ann, "changes")).toEqual([]);
    await setFavouriteView(ann, "changes", "open", true);
    await setFavouriteView(ann, "changes", "cv:cmp218view00001", true);
    await setFavouriteView(ann, "problems", "all", true);
    expect(await favouriteViewsFor(ann, "changes")).toEqual(["open", "cv:cmp218view00001"]);
    expect(await favouriteViewsFor(ann, "problems")).toEqual(["all"]);
    expect(await favouriteViewsFor(ann, "releases")).toEqual([]);
    expect(await favouriteViewsFor(bob, "changes")).toEqual([]);
  });

  it("take a star off, and leave the list out when none is left", async () => {
    await setFavouriteView(ann, "problems", "all", false);
    expect(await favouriteViewsFor(ann, "problems")).toEqual([]);
    const stored = (await db.user.findUniqueOrThrow({ where: { id: ann }, select: { favouriteViews: true } })).favouriteViews;
    expect(stored).toEqual({ changes: ["open", "cv:cmp218view00001"] });
  });

  it("star a view once however often it is starred, even at the same time", async () => {
    await Promise.all(["mine", "mine", "closed", "mine"].map((k) => setFavouriteView(bob, "projects", k, true)));
    const keys = await favouriteViewsFor(bob, "projects");
    expect(keys.filter((k) => k === "mine")).toHaveLength(1);
    expect(keys).toContain("closed");
    expect(keys).toHaveLength(2);
  });

  it("leave the other list settings alone, and the other way round", async () => {
    await saveListDensity(bob, "projects", "compact");
    await setFavouriteView(bob, "projects", "closed", false);
    expect(await listDensityFor(bob, "projects")).toBe("compact");
    await saveListDensity(bob, "projects", "comfort");
    expect(await favouriteViewsFor(bob, "projects")).toEqual(["mine"]);
  });

  it("ignore what is stored that is not a favourite, and a person who is gone", async () => {
    await db.user.update({ where: { id: bob }, data: { favouriteViews: { projects: ["mine", "bad key", 3], requests: ["open"], releases: "open" } } });
    expect(await favouriteViewsFor(bob, "projects")).toEqual(["mine"]);
    expect(await favouriteViewsFor(bob, "releases")).toEqual([]);
    await expect(setFavouriteView("no-such-user", "projects", "mine", true)).resolves.toBeUndefined();
    expect(await favouriteViewsFor("no-such-user", "projects")).toEqual([]);
  });
});
