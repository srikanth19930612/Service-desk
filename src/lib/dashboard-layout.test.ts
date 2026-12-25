import { describe, expect, it } from "vitest";
import { DASHBOARDS, DASHBOARD_KEYS, DEFAULT_LAYOUT, drawnSizes, fitSize, isDashboardKey, layoutFromForm, layoutFromJson, newWidgets, ownLayout, parseLayout, sizesFor, SPAN_CLASS, WIDGET_SIZES, withLayout, withNewWidgets } from "./dashboard-layout";

describe("dashboard layout", () => {
  it("keeps known widgets once and falls back to the standard layout", () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout([{ key: "nope" }])).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout([{ key: "overdue", size: "full" }, { key: "overdue" }, { key: "by-mode", size: "huge" }])).toEqual([
      { key: "overdue", size: "full" },
      { key: "by-mode", size: "half" },
    ]);
  });

  it("reads the customise form in the chosen order", () => {
    const form: Record<string, string> = { show_overdue: "on", order_overdue: "2", show_tiles: "on", order_tiles: "1", size_tiles: "full", show_received: "on", order_received: "x" };
    expect(layoutFromForm((n) => form[n] ?? null)).toEqual([
      { key: "tiles", size: "full" },
      { key: "overdue", size: "half" },
      { key: "received", size: "half" },
    ]);
    expect(layoutFromForm(() => null)).toEqual([]);
  });

  // Phase 367: one stored value holds a layout per dashboard; an older stored list is the Helpdesk's.
  it("keeps a layout per dashboard, reading an older list as the Helpdesk's", () => {
    const older = [{ key: "overdue", size: "full" }];
    expect(parseLayout(older)).toEqual([{ key: "overdue", size: "full" }]);
    expect(parseLayout(older, "problems")).toEqual(DASHBOARDS.problems.standard);
    const stored = { helpdesk: older, problems: [{ key: "prb-by-priority" }, { key: "overdue" }, { key: "prb-by-priority" }] };
    // A widget of another dashboard is not this one's.
    expect(ownLayout(stored, "problems")).toEqual([{ key: "prb-by-priority", size: "half" }]);
    expect(ownLayout(stored, "changes")).toBeNull();
    expect(parseLayout({ problems: [{ key: "nope" }] }, "problems")).toEqual(DASHBOARDS.problems.standard);
  });

  it("saves and resets one dashboard, keeping the others", () => {
    const older = [{ key: "overdue", size: "full" }];
    const saved = withLayout(older, "assets", [{ key: "ast-by-site", size: "full" }]);
    expect(saved).toMatchObject({ helpdesk: [{ key: "overdue", size: "full" }], assets: [{ key: "ast-by-site", size: "full" }] });
    expect(Object.keys(saved).sort()).toEqual(["assets", "helpdesk", "known"]);
    const reset = withLayout(saved, "helpdesk", null);
    expect(reset).toMatchObject({ assets: [{ key: "ast-by-site", size: "full" }] });
    expect(Object.keys(reset).sort()).toEqual(["assets", "known"]);
    // With no layout left nothing is kept, the list of known widgets included.
    expect(withLayout(reset, "assets", null)).toEqual({});
    expect(withLayout(null, "projects", null)).toEqual({});
  });

  it("reads each dashboard's own widgets from the customise form", () => {
    const form: Record<string, string> = { show_overdue: "on", "show_prj-by-type": "on", "order_prj-by-type": "1", "size_prj-by-type": "full" };
    expect(layoutFromForm((n) => form[n] ?? null, "projects")).toEqual([{ key: "prj-by-type", size: "full" }]);
  });

  it("knows its dashboards, each with a standard layout of its own widgets", () => {
    // Phase 373 adds Releases, Software, CMDB, Purchases and Contracts.
    // Phase 437 adds Activities, after Helpdesk: /dashboard opens on the first one.
    expect(DASHBOARD_KEYS).toEqual(["helpdesk", "activities", "problems", "changes", "releases", "assets", "software", "cmdb", "projects", "purchases", "contracts"]);
    // A widget key belongs to one dashboard only.
    const everyKey = DASHBOARD_KEYS.flatMap((k) => DASHBOARDS[k].widgets.map((w) => w.key));
    expect(new Set(everyKey).size).toBe(everyKey.length);
    expect(isDashboardKey("changes")).toBe(true);
    expect(isDashboardKey("toString")).toBe(false);
    for (const k of DASHBOARD_KEYS) {
      const keys = new Set<string>(DASHBOARDS[k].widgets.map((w) => w.key));
      expect(DASHBOARDS[k].standard.length).toBeGreaterThan(0);
      expect(DASHBOARDS[k].standard.every((i) => keys.has(i.key))).toBe(true);
    }
  });

  // Phase 368: the layout arranged on the dashboard arrives as JSON.
  it("reads an arranged layout, dropping what is not the dashboard's", () => {
    expect(layoutFromJson(JSON.stringify([{ key: "chg-by-type", size: "full" }, { key: "chg-overview" }, { key: "overdue" }, { key: "chg-by-type" }]), "changes")).toEqual([
      { key: "chg-by-type", size: "full" },
      { key: "chg-overview", size: "half" },
    ]);
    expect(layoutFromJson("[]", "changes")).toBeNull();
    expect(layoutFromJson("not json", "helpdesk")).toBeNull();
    expect(layoutFromJson(JSON.stringify({ key: "overdue" }), "helpdesk")).toBeNull();
    expect(layoutFromJson(JSON.stringify([{ key: "overdue" }]) + " ".repeat(10_001), "helpdesk")).toBeNull();
  });
});

describe("drawn sizes (Phase 383)", () => {
  it("stretches a half widget left alone on the last row", () => {
    expect(drawnSizes(["full", "half", "half", "half"])).toEqual(["full", "half", "half", "full"]);
    expect(drawnSizes(["half", "half"])).toEqual(["half", "half"]);
    expect(drawnSizes(["half", "full"])).toEqual(["half", "full"]);
    expect(drawnSizes(["half"])).toEqual(["full"]);
    expect(drawnSizes([])).toEqual([]);
  });
});

describe("widths (Phase 390)", () => {
  it("draws mixed widths as the six-column grid places them, the last one filling the last row", () => {
    // A third and a half leave one column; the next half starts a new row and fills it.
    expect(drawnSizes(["third", "half", "half"])).toEqual(["third", "half", "full"]);
    expect(drawnSizes(["third", "third", "third"])).toEqual(["third", "third", "third"]);
    expect(drawnSizes(["third", "third"])).toEqual(["third", "twothirds"]);
    expect(drawnSizes(["twothirds", "third", "third"])).toEqual(["twothirds", "third", "full"]);
    expect(drawnSizes(["half", "third"])).toEqual(["half", "half"]);
    expect(drawnSizes(["third", "half"])).toEqual(["third", "twothirds"]);
    expect(drawnSizes(["twothirds"])).toEqual(["full"]);
    // A gap before a wide widget stays: only the last row is filled.
    expect(drawnSizes(["third", "full", "half", "half"])).toEqual(["third", "full", "half", "half"]);
  });

  it("offers rows of numbers half width at least, and reads unknown or too narrow widths", () => {
    expect(sizesFor("by-mode")).toEqual(WIDGET_SIZES);
    for (const key of ["tiles", "kpis", "prb-overview", "rel-overview"]) expect(sizesFor(key), key).toEqual(["half", "twothirds", "full"]);
    expect(fitSize("by-mode", "third")).toBe("third");
    expect(fitSize("tiles", "third")).toBe("half");
    expect(fitSize("tiles", "twothirds")).toBe("twothirds");
    for (const bad of [undefined, null, 3, "wide", "FULL", "__proto__"]) expect(fitSize("by-mode", bad), String(bad)).toBe("half");
    // Stored half and full layouts read as before; the new widths are kept.
    expect(ownLayout({ helpdesk: [{ key: "tiles", size: "full" }, { key: "by-mode", size: "half" }, { key: "overdue", size: "third" }, { key: "kpis", size: "third" }] })).toEqual([
      { key: "tiles", size: "full" },
      { key: "by-mode", size: "half" },
      { key: "overdue", size: "third" },
      { key: "kpis", size: "half" },
    ]);
    const form: Record<string, string> = { show_overdue: "on", size_overdue: "twothirds", show_tiles: "on", size_tiles: "third" };
    expect(layoutFromForm((n) => form[n] ?? null).map((l) => l.size)).toEqual(["half", "twothirds"]);
  });

  it("names each width's place in the grid in full, and makes each place a container", () => {
    expect(Object.values(SPAN_CLASS)).toEqual(["@container min-w-0 lg:col-span-2", "@container min-w-0 lg:col-span-3", "@container min-w-0 lg:col-span-4", "@container min-w-0 lg:col-span-6"]);
  });
});

describe("the Helpdesk's standard layout (Phase 406)", () => {
  const SPAN = { third: 2, half: 3, twothirds: 4, full: 6 } as const;

  it("has the request inflow across the page under the key numbers, and open requests by category", () => {
    expect(DEFAULT_LAYOUT.slice(0, 3)).toEqual([
      { key: "kpis", size: "full" },
      { key: "insights", size: "full" },
      { key: "inflow", size: "full" },
    ]);
    // Three thirds share a row before the counters.
    expect(DEFAULT_LAYOUT.slice(-4)).toEqual([
      { key: "unassigned-open", size: "third" },
      { key: "by-priority", size: "third" },
      { key: "by-category", size: "third" },
      { key: "tiles", size: "full" },
    ]);
    // Each widget once, each at a width it offers.
    expect(new Set(DEFAULT_LAYOUT.map((w) => w.key)).size).toBe(DEFAULT_LAYOUT.length);
    for (const w of DEFAULT_LAYOUT) expect(sizesFor(w.key), w.key).toContain(w.size);
  });

  it("fills every row: no widget is left with a gap beside it, and none is stretched", () => {
    let column = 0;
    for (const w of DEFAULT_LAYOUT) {
      // A widget that would not fit the rest of its row would leave a hole there.
      expect(column + SPAN[w.size], w.key).toBeLessThanOrEqual(6);
      column = (column + SPAN[w.size]) % 6;
    }
    expect(column).toBe(0);
    expect(drawnSizes(DEFAULT_LAYOUT.map((w) => w.size))).toEqual(DEFAULT_LAYOUT.map((w) => w.size));
  });

  it("offers the row of inflow numbers half width at least, and the category chart every width", () => {
    expect(sizesFor("inflow")).toEqual(["half", "twothirds", "full"]);
    expect(fitSize("inflow", "third")).toBe("half");
    expect(sizesFor("by-category")).toEqual(WIDGET_SIZES);
    const keys = DASHBOARDS.helpdesk.widgets.map((w) => w.key);
    expect(keys).toContain("inflow");
    expect(keys).toContain("by-category");
  });

  it("leaves a layout stored before it as it was: the new widgets are added by the person", () => {
    const stored = [{ key: "kpis", size: "full" }, { key: "by-mode", size: "half" }, { key: "tiles", size: "full" }];
    expect(parseLayout(stored)).toEqual(stored);
    expect(parseLayout([...stored, { key: "by-category", size: "third" }, { key: "inflow", size: "third" }]).slice(-2)).toEqual([
      { key: "by-category", size: "third" },
      { key: "inflow", size: "half" },
    ]);
  });

  it("says which widgets were added since a person saved their own layout, once", () => {
    // Nothing to say without an own layout: the standard layout already has the new widgets.
    expect(newWidgets(null, "helpdesk")).toEqual([]);
    // A layout saved before this was kept: the two widgets the Helpdesk dashboard had just gained are new.
    const older = { helpdesk: [{ key: "overdue", size: "full" }] };
    expect(newWidgets(older, "helpdesk").map((w) => w.key)).toEqual(["inflow", "by-category"]);
    expect(newWidgets({ helpdesk: [{ key: "overdue", size: "full" }, { key: "inflow", size: "half" }] }, "helpdesk").map((w) => w.key)).toEqual(["by-category"]);
    expect(newWidgets({ assets: [{ key: "ast-by-site", size: "full" }] }, "assets")).toEqual([]);
    // Added: at the end of the layout, and known from now on.
    const added = withNewWidgets(older, "helpdesk", true)!;
    expect(ownLayout(added, "helpdesk")!.map((w) => w.key)).toEqual(["overdue", "inflow", "by-category"]);
    expect(newWidgets(added, "helpdesk")).toEqual([]);
    // Left out: the layout stays, and the notice does not come back.
    const skipped = withNewWidgets(older, "helpdesk", false)!;
    expect(ownLayout(skipped, "helpdesk")).toEqual([{ key: "overdue", size: "full" }]);
    expect(newWidgets(skipped, "helpdesk")).toEqual([]);
    // Saving the layout any other way also counts as having seen them; taking one off later is not "new".
    expect(newWidgets(withLayout(older, "helpdesk", [{ key: "trend", size: "half" }]), "helpdesk")).toEqual([]);
    // A widget made after a layout was saved is new for it, whatever was known then.
    const known = { helpdesk: [{ key: "overdue", size: "full" }], known: { helpdesk: ["overdue", "inflow"] } };
    expect(newWidgets(known, "helpdesk").map((w) => w.key)).toContain("kpis");
    expect(newWidgets(known, "helpdesk").map((w) => w.key)).not.toContain("inflow");
    expect(withNewWidgets(null, "helpdesk", true)).toBeNull();
    // The list of what existed at the start names real widgets only, and misses just the two.
    for (const d of DASHBOARD_KEYS) expect(newWidgets({ [d]: [DASHBOARDS[d].standard[0]] }, d).length, d).toBe(d === "helpdesk" ? 2 : 0);
  });
});
