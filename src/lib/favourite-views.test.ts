// Phase 218: the favourite views kept per person and per list.
import { describe, expect, it } from "vitest";
import { customViewKey, favouritesFor, isFavouriteKey, isFavouriteList, MAX_FAVOURITES, withFavourite } from "./favourite-views";

describe("favourite keys", () => {
  it("takes a built-in view's key or a custom view's id behind cv:", () => {
    expect(isFavouriteKey("open")).toBe(true);
    expect(isFavouriteKey("myPending")).toBe(true);
    expect(isFavouriteKey(customViewKey("cmabc123def456"))).toBe(true);
    expect(isFavouriteKey("")).toBe(false);
    expect(isFavouriteKey("cv:")).toBe(false);
    expect(isFavouriteKey("cv:ABC")).toBe(false);
    expect(isFavouriteKey("1open")).toBe(false);
    expect(isFavouriteKey("open view")).toBe(false);
    expect(isFavouriteKey("a".repeat(31))).toBe(false);
    expect(isFavouriteKey(7)).toBe(false);
  });

  it("knows the lists with a view menu", () => {
    for (const list of ["changes", "releases", "problems", "projects", "purchases"]) expect(isFavouriteList(list)).toBe(true);
    expect(isFavouriteList("requests")).toBe(false);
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
    const saved = { changes: ["open", "bad key", "open", "cv:cmabc123def456", 4], requests: ["open"], problems: "open" };
    expect(favouritesFor(saved, "changes")).toEqual(["open", "cv:cmabc123def456"]);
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

  it("keeps the newest stars up to the limit", () => {
    let saved: unknown = null;
    for (let i = 0; i < MAX_FAVOURITES + 3; i++) saved = withFavourite(saved, "projects", `v${i}`, true);
    const keys = favouritesFor(saved, "projects");
    expect(keys).toHaveLength(MAX_FAVOURITES);
    expect(keys[0]).toBe("v3");
    expect(keys.at(-1)).toBe(`v${MAX_FAVOURITES + 2}`);
  });
});
