// Phase 242: the request list's view menu in the reference's sections.
import { describe, expect, it } from "vitest";
import { VIEWS, type ViewKey } from "./queries";
import { requestViewSections } from "./view-menu";

const links = (Object.keys(VIEWS) as ViewKey[]).map((key) => ({ key, label: VIEWS[key], href: `/requests?view=${key}` }));

describe("the request list's view menu sections", () => {
  const { publicViews, shared, foot } = requestViewSections(links);

  it("lists the public views by name, as the reference does", () => {
    const names = publicViews.map((v) => v.label);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
    expect(names.slice(0, 3)).toEqual(["All my requests", "All requests", "Approved by me"]);
    expect(names).toContain("Open requests");
    expect(names.at(-1)).toBe("Waiting for the editor");
  });

  it("keeps the shared views apart, by name", () => {
    expect(shared.map((v) => v.key)).toEqual(["pending_shared", "shared"]);
    expect(publicViews.map((v) => v.key)).not.toContain("shared");
    expect(publicViews.map((v) => v.key)).not.toContain("pending_shared");
  });

  it("puts Trash and Archived requests at the foot, in the reference's order", () => {
    expect(foot.map((v) => v.key)).toEqual(["trash", "archived"]);
  });

  it("leaves My groups to the caller and loses no other view", () => {
    const all = [...publicViews, ...shared, ...foot].map((v) => v.key);
    expect(all).not.toContain("my_groups");
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(Object.keys(VIEWS).length - 1);
  });

  it("leaves the views given untouched", () => {
    expect(links.map((v) => v.key)).toEqual(Object.keys(VIEWS));
  });
});
