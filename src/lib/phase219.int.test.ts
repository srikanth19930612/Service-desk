// Phase 219: favourite views on the request list, and favourites moved up and down, on real users.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { customViewKey } from "@/lib/favourite-views";
import { favouriteViewsFor, moveFavouriteView, setFavouriteView } from "@/lib/favourite-views-store";
import { deleteView, listSavedViews, saveView } from "@/lib/saved-views";

const MARK = "@p219.int.test";
let ann = "";
let bob = "";

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  ann = (await db.user.create({ data: { email: `ann${MARK}`, name: "P219 Ann", userType: "TECHNICIAN" } })).id;
  bob = (await db.user.create({ data: { email: `bob${MARK}`, name: "P219 Bob", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("request list favourites", () => {
  it("take the request list's views and a saved view, apart from the other lists", async () => {
    const view = await saveView(ann, "P219 my overdue", "view=overdue&sort=subject&dir=asc");
    await setFavouriteView(ann, "requests", "due_today", true);
    await setFavouriteView(ann, "requests", customViewKey(view.id), true);
    await setFavouriteView(ann, "requests", "on_hold", true);
    await setFavouriteView(ann, "changes", "open", true);
    expect(await favouriteViewsFor(ann, "requests")).toEqual(["due_today", customViewKey(view.id), "on_hold"]);
    expect(await favouriteViewsFor(ann, "changes")).toEqual(["open"]);
    expect(await favouriteViewsFor(bob, "requests")).toEqual([]);
  });

  it("move a place up or down, and stay put at either end", async () => {
    const [view] = await listSavedViews(ann);
    await moveFavouriteView(ann, "requests", "on_hold", -1);
    expect(await favouriteViewsFor(ann, "requests")).toEqual(["due_today", "on_hold", customViewKey(view.id)]);
    await moveFavouriteView(ann, "requests", "due_today", 1);
    expect(await favouriteViewsFor(ann, "requests")).toEqual(["on_hold", "due_today", customViewKey(view.id)]);
    await moveFavouriteView(ann, "requests", "on_hold", -1);
    await moveFavouriteView(ann, "requests", customViewKey(view.id), 1);
    await moveFavouriteView(ann, "requests", "trash", -1);
    expect(await favouriteViewsFor(ann, "requests")).toEqual(["on_hold", "due_today", customViewKey(view.id)]);
    // The other list is untouched.
    expect(await favouriteViewsFor(ann, "changes")).toEqual(["open"]);
  });

  it("keep every favourite when moves arrive at the same time", async () => {
    await Promise.all([
      moveFavouriteView(ann, "requests", "due_today", -1),
      moveFavouriteView(ann, "requests", "on_hold", 1),
      moveFavouriteView(ann, "requests", "due_today", 1),
    ]);
    const keys = await favouriteViewsFor(ann, "requests");
    expect([...keys].sort()).toEqual(["due_today", "on_hold", keys.find((k) => k.startsWith("cv:"))!].sort());
    expect(keys).toHaveLength(3);
  });

  it("drop a saved view's star when its owner takes it off, as removing the view does", async () => {
    const [view] = await listSavedViews(ann);
    expect(await deleteView(ann, view.id)).toBe(true);
    await setFavouriteView(ann, "requests", customViewKey(view.id), false);
    expect(await favouriteViewsFor(ann, "requests")).not.toContain(customViewKey(view.id));
    expect(await favouriteViewsFor(ann, "requests")).toHaveLength(2);
  });

  it("do nothing for a person who is gone", async () => {
    await expect(moveFavouriteView("no-such-user", "requests", "open", 1)).resolves.toBeUndefined();
  });
});
