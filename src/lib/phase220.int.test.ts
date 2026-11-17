// Phase 220: favourites pinned as quick links, per person and per list, on real users.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { favouriteStateFor, setFavouritesPinned, setFavouriteView } from "@/lib/favourite-views-store";

const MARK = "@p220.int.test";
let ann = "";
let bob = "";

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  ann = (await db.user.create({ data: { email: `ann${MARK}`, name: "P220 Ann", userType: "TECHNICIAN" } })).id;
  bob = (await db.user.create({ data: { email: `bob${MARK}`, name: "P220 Bob", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("pinned favourites", () => {
  it("are not pinned for a new person, and keep the favourites beside the pin", async () => {
    expect((await db.user.findUniqueOrThrow({ where: { id: ann }, select: { pinnedFavouriteLists: true } })).pinnedFavouriteLists).toEqual([]);
    await setFavouriteView(ann, "changes", "open", true);
    expect(await favouriteStateFor(ann, "changes")).toEqual({ keys: ["open"], pinned: false });
  });

  it("are pinned per person and per list, and unpinned again", async () => {
    await setFavouritesPinned(ann, "changes", true);
    await setFavouritesPinned(ann, "requests", true);
    expect(await favouriteStateFor(ann, "changes")).toEqual({ keys: ["open"], pinned: true });
    expect((await favouriteStateFor(ann, "problems")).pinned).toBe(false);
    expect((await favouriteStateFor(bob, "changes")).pinned).toBe(false);
    await setFavouritesPinned(ann, "changes", false);
    expect((await favouriteStateFor(ann, "changes")).pinned).toBe(false);
    expect((await favouriteStateFor(ann, "requests")).pinned).toBe(true);
    // Unpinning keeps the favourites.
    expect((await favouriteStateFor(ann, "changes")).keys).toEqual(["open"]);
  });

  it("count each list once when pins arrive at the same time, beside a star", async () => {
    await Promise.all([setFavouritesPinned(bob, "projects", true), setFavouritesPinned(bob, "projects", true), setFavouritesPinned(bob, "releases", true), setFavouriteView(bob, "projects", "mine", true)]);
    const stored = (await db.user.findUniqueOrThrow({ where: { id: bob }, select: { pinnedFavouriteLists: true } })).pinnedFavouriteLists;
    expect([...stored].sort()).toEqual(["projects", "releases"]);
    expect(await favouriteStateFor(bob, "projects")).toEqual({ keys: ["mine"], pinned: true });
  });

  it("ignore a person who is gone", async () => {
    await expect(setFavouritesPinned("no-such-user", "changes", true)).resolves.toBeUndefined();
    expect(await favouriteStateFor("no-such-user", "changes")).toEqual({ keys: [], pinned: false });
  });
});
