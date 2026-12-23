// Phase 408: the console's solution list: views, what its links keep, the heading of a chosen
// topic and the entries of a row's menu.
import { describe, expect, it } from "vitest";
import { NO_TOPIC_LABEL, SOLUTION_PAGE_SIZE, SOLUTION_VIEWS, solutionListHref, solutionListKeep, solutionRowMenu, solutionViewOf, topicHeading, type SolutionListState } from "./console-list";
import { NO_TOPIC } from "./topic-nodes";
import type { TopicNode } from "./topics";

const base: SolutionListState = { view: "published", q: "", topic: "", table: false, size: SOLUTION_PAGE_SIZE, sort: null, dir: "desc" };

describe("solutionViewOf", () => {
  it("reads a view and falls back to Published", () => {
    for (const v of Object.keys(SOLUTION_VIEWS)) expect(solutionViewOf(v)).toBe(v);
    for (const bad of ["", "Published", "toString", "constructor", "__proto__", ["trash"], undefined, null, 3]) expect(solutionViewOf(bad)).toBe("published");
  });

  it("keeps the views the list always had, in their order", () => {
    expect(Object.entries(SOLUTION_VIEWS)).toEqual([
      ["published", "Published"],
      ["mine", "My drafts"],
      ["pending", "Pending approval"],
      ["rejected", "Sent back"],
      ["review", "Due for review"],
      ["expired", "Expired"],
      ["all", "All"],
      ["trash", "Trash"],
    ]);
  });
});

describe("solutionListKeep", () => {
  it("names the view alone when everything else is at its default", () => {
    expect(solutionListKeep(base)).toEqual({ view: "published" });
    // The direction means nothing without a column, so it is not written either.
    expect(solutionListKeep({ ...base, dir: "asc" })).toEqual({ view: "published" });
  });

  it("keeps the search, topic, layout, rows per page and sort once they are chosen", () => {
    expect(solutionListKeep({ view: "all", q: "vpn", topic: "t1", table: true, size: 50, sort: "views", dir: "asc" })).toEqual({ view: "all", q: "vpn", topic: "t1", layout: "table", size: "50", sort: "views", dir: "asc" });
    expect(solutionListKeep({ ...base, topic: NO_TOPIC })).toEqual({ view: "published", topic: NO_TOPIC });
  });
});

describe("solutionListHref", () => {
  it("writes no default value into the address", () => {
    expect(solutionListHref(base)).toBe("/solutions?view=published");
    expect(solutionListHref(base, { page: 2 })).toBe("/solutions?view=published&page=2");
  });

  it("puts a patch on top and takes out what is null or empty", () => {
    const s: SolutionListState = { ...base, view: "pending", q: "print queue", topic: "t1", table: true };
    expect(solutionListHref(s)).toBe("/solutions?view=pending&q=print+queue&topic=t1&layout=table");
    expect(solutionListHref(s, { topic: "t2" })).toBe("/solutions?view=pending&q=print+queue&topic=t2&layout=table");
    expect(solutionListHref(s, { topic: null })).toBe("/solutions?view=pending&q=print+queue&layout=table");
    expect(solutionListHref(s, { topic: "" })).toBe("/solutions?view=pending&q=print+queue&layout=table");
    expect(solutionListHref(s, { layout: null })).toBe("/solutions?view=pending&q=print+queue&topic=t1");
    expect(solutionListHref(s, { view: "trash", topic: null })).toBe("/solutions?view=trash&q=print+queue&layout=table");
  });

  it("turns the table layout and a sort on from the default address", () => {
    expect(solutionListHref(base, { layout: "table" })).toBe("/solutions?view=published&layout=table");
    expect(solutionListHref(base, { sort: "title", dir: "asc" })).toBe("/solutions?view=published&sort=title&dir=asc");
  });

  it("escapes what a person typed", () => {
    expect(solutionListHref({ ...base, q: "a&b=c #1" })).toBe("/solutions?view=published&q=a%26b%3Dc+%231");
  });
});

describe("topicHeading", () => {
  const t = (id: string, name: string, parentId: string | null, depth = 0): TopicNode => ({ id, name, parentId, depth, path: name });
  const tree = [t("hw", "Hardware", null), t("pr", "Printers", "hw", 1), t("tn", "Toner", "pr", 2), t("sw", "Software", null)];
  const href = (topic: string) => `/solutions?view=all${topic ? `&topic=${topic}` : ""}`;

  it("is the view's name, with no breadcrumb, when no topic is chosen", () => {
    expect(topicHeading(tree, "", "All", href)).toEqual({ title: "All", crumbs: [] });
  });

  it("stays the view's name for an id that is no topic any more", () => {
    expect(topicHeading(tree, "gone", "Published", href)).toEqual({ title: "Published", crumbs: [] });
  });

  it("names the topic before the view and leads to it through its parents", () => {
    expect(topicHeading(tree, "tn", "All", href)).toEqual({
      title: "Toner: All",
      crumbs: [
        { label: "All topics", href: "/solutions?view=all" },
        { label: "Hardware", href: "/solutions?view=all&topic=hw" },
        { label: "Printers", href: "/solutions?view=all&topic=pr" },
        { label: "Toner", href: "/solutions?view=all&topic=tn" },
      ],
    });
    expect(topicHeading(tree, "sw", "Trash", href).title).toBe("Software: Trash");
    expect(topicHeading(tree, "sw", "Trash", href).crumbs.map((c) => c.label)).toEqual(["All topics", "Software"]);
  });

  it("names the solutions under no topic", () => {
    expect(topicHeading(tree, NO_TOPIC, "My drafts", href)).toEqual({
      title: `${NO_TOPIC_LABEL}: My drafts`,
      crumbs: [
        { label: "All topics", href: "/solutions?view=all" },
        { label: NO_TOPIC_LABEL, href: `/solutions?view=all&topic=${NO_TOPIC}` },
      ],
    });
  });
});

describe("solutionRowMenu", () => {
  const tech = { technician: true, canDelete: true };

  it("offers a live solution what its page offers", () => {
    expect(solutionRowMenu(tech, { editable: true, isDeleted: false })).toEqual({ edit: true, forward: true, print: true, trash: true, restore: false });
  });

  it("leaves Edit out for a solution the person may not edit", () => {
    expect(solutionRowMenu(tech, { editable: false, isDeleted: false }).edit).toBe(false);
  });

  it("offers neither Move to trash nor Restore without the delete permission", () => {
    const who = { technician: true, canDelete: false };
    expect(solutionRowMenu(who, { editable: true, isDeleted: false })).toEqual({ edit: true, forward: true, print: true, trash: false, restore: false });
    expect(solutionRowMenu(who, { editable: true, isDeleted: true })).toEqual({ edit: false, forward: false, print: true, trash: false, restore: false });
  });

  it("offers a solution in the trash Restore and Print only", () => {
    expect(solutionRowMenu(tech, { editable: true, isDeleted: true })).toEqual({ edit: false, forward: false, print: true, trash: false, restore: true });
  });

  it("leaves Forward to technicians", () => {
    expect(solutionRowMenu({ technician: false, canDelete: false }, { editable: false, isDeleted: false })).toEqual({ edit: false, forward: false, print: true, trash: false, restore: false });
  });
});
