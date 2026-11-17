// Phase 218: the favourite views kept per person and per list.
import { describe, expect, it } from "vitest";
import { customViewKey, FAVOURITE_LISTS, favouritesFor, isFavouriteKey, isFavouriteList, MAX_FAVOURITES, pinnedListsWith, withFavourite, withFavouriteMoved } from "./favourite-views";

describe("favourite keys", () => {
  it("takes a built-in view's key or a custom view's id behind cv:", () => {
    expect(isFavouriteKey("open")).toBe(true);
    expect(isFavouriteKey("myPending")).toBe(true);
    // Phase 219: the request list's views have underscores.
    expect(isFavouriteKey("due_today")).toBe(true);
    expect(isFavouriteKey("_open")).toBe(false);
    expect(isFavouriteKey(customViewKey("cmabc123def456"))).toBe(true);
    expect(isFavouriteKey("")).toBe(false);
    expect(isFavouriteKey("cv:")).toBe(false);
    expect(isFavouriteKey("cv:ABC")).toBe(false);
    expect(isFavouriteKey("1open")).toBe(false);
    expect(isFavouriteKey("open view")).toBe(false);
    // Phase 221: a group view of the request list.
    expect(isFavouriteKey("grp_cmabc123def456ghi789jkl0")).toBe(true);
    expect(isFavouriteKey("a".repeat(51))).toBe(false);
    expect(isFavouriteKey(7)).toBe(false);
  });

  it("knows the lists with a view menu, the request list among them", () => {
    expect(FAVOURITE_LISTS).toEqual(["changes", "releases", "problems", "projects", "purchases", "requests"]);
    for (const list of FAVOURITE_LISTS) expect(isFavouriteList(list)).toBe(true);
    expect(isFavouriteList("assets")).toBe(false);
    expect(isFavouriteList("")).toBe(false);
  });
});

describe("favouritesFor", () => {
  it("is empty until a view is starred", () => {
    expect(favouritesFor(null, "changes")).toEqual([]);
    expect(favouritesFor(undefined, "changes")).toEqual([]);
    expect(favouritesFor({}, "changes")).toEqual([]);
  });

  it("keeps known lists and well-formed keys, once each, in order", () => {
    const saved = { changes: ["open", "bad key", "open", "cv:cmabc123def456", 4], requests: ["due_today"], assets: ["open"], problems: "open" };
    expect(favouritesFor(saved, "changes")).toEqual(["open", "cv:cmabc123def456"]);
    expect(favouritesFor(saved, "requests")).toEqual(["due_today"]);
    expect(favouritesFor(saved, "problems")).toEqual([]);
  });

  it("ignores what is not an object of lists", () => {
    expect(favouritesFor(["open"], "changes")).toEqual([]);
    expect(favouritesFor("open", "changes")).toEqual([]);
  });
});

describe("withFavourite", () => {
  it("adds a star at the end and takes it off again", () => {
    let saved: unknown = null;
    saved = withFavourite(saved, "changes", "open", true);
    saved = withFavourite(saved, "changes", "cv:cmabc123def456", true);
    saved = withFavourite(saved, "releases", "open", true);
    expect(favouritesFor(saved, "changes")).toEqual(["open", "cv:cmabc123def456"]);
    // Starring again moves it to the end, not twice.
    saved = withFavourite(saved, "changes", "open", true);
    expect(favouritesFor(saved, "changes")).toEqual(["cv:cmabc123def456", "open"]);
    saved = withFavourite(saved, "changes", "open", false);
    expect(favouritesFor(saved, "changes")).toEqual(["cv:cmabc123def456"]);
    expect(favouritesFor(saved, "releases")).toEqual(["open"]);
  });

  it("leaves a list out when its last star goes", () => {
    const saved = withFavourite({ changes: ["open"], releases: ["all"] }, "changes", "open", false);
    expect(saved).toEqual({ releases: ["all"] });
  });

  it("does not star a key that is not a view", () => {
    expect(withFavourite(null, "changes", "drop table", true)).toEqual({});
  });

  it("drops what is stored for a list it does not know", () => {
    expect(withFavourite({ assets: ["open"] }, "requests", "overdue", true)).toEqual({ requests: ["overdue"] });
  });

  it("keeps the newest stars up to the limit", () => {
    let saved: unknown = null;
    for (let i = 0; i < MAX_FAVOURITES + 3; i++) saved = withFavourite(saved, "projects", `v${i}`, true);
    const keys = favouritesFor(saved, "projects");
    expect(keys).toHaveLength(MAX_FAVOURITES);
    expect(keys[0]).toBe("v3");
    expect(keys.at(-1)).toBe(`v${MAX_FAVOURITES + 2}`);
  });
});

describe("pinnedListsWith (Phase 220)", () => {
  it("pins a list once and unpins it, leaving the other lists pinned", () => {
    expect(pinnedListsWith(null, "changes", true)).toEqual(["changes"]);
    expect(pinnedListsWith(["changes"], "changes", true)).toEqual(["changes"]);
    expect(pinnedListsWith(["requests", "changes"], "changes", false)).toEqual(["requests"]);
    expect(pinnedListsWith([], "problems", false)).toEqual([]);
  });

  it("drops lists it does not know and repeats", () => {
    expect(pinnedListsWith(["assets", "requests", "requests"], "projects", true)).toEqual(["requests", "projects"]);
  });
});

describe("withFavouriteMoved (Phase 219)", () => {
  const saved = { requests: ["open", "overdue", "cv:cmabc123def456"], changes: ["all"] };

  it("moves a favourite a place up or down, leaving the other lists alone", () => {
    expect(favouritesFor(withFavouriteMoved(saved, "requests", "overdue", -1), "requests")).toEqual(["overdue", "open", "cv:cmabc123def456"]);
    expect(favouritesFor(withFavouriteMoved(saved, "requests", "overdue", 1), "requests")).toEqual(["open", "cv:cmabc123def456", "overdue"]);
    expect(favouritesFor(withFavouriteMoved(saved, "requests", "overdue", 1), "changes")).toEqual(["all"]);
  });

  it("leaves the order alone at either end, and for a view that is not a favourite", () => {
    expect(favouritesFor(withFavouriteMoved(saved, "requests", "open", -1), "requests")).toEqual(saved.requests);
    expect(favouritesFor(withFavouriteMoved(saved, "requests", "cv:cmabc123def456", 1), "requests")).toEqual(saved.requests);
    expect(favouritesFor(withFavouriteMoved(saved, "requests", "trash", -1), "requests")).toEqual(saved.requests);
    expect(withFavouriteMoved(null, "requests", "open", 1)).toEqual({});
  });
});
