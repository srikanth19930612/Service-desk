// Phase 387: what the dashboard calls out, and the administrator's alert levels.
import { describe, expect, it } from "vitest";
import { alertLevelsFromForm, crossedAlerts, insightsOf, type InsightFigures } from "./insights";
import type { Kpi } from "./kpis";

const kpi = (key: Kpi["key"], value: number | null, previous: number | null, unit: Kpi["unit"] = "count"): Kpi => ({ key, label: key, unit, better: "down", value, previous, spark: [] });
const base = (over: Partial<InsightFigures> = {}): InsightFigures => ({
  kpis: [],
  compareName: "the 7 days before",
  today: null,
  workload: [],
  average: 0,
  categories: [],
  waitingOverADay: { count: 0, href: "/w" },
  hrefs: { overdue: "/o", backlog: "/b", received: "/r", "sla-met": "/s", "resolution-time": "/t" },
  ...over,
});

describe("insights", () => {
  it("says nothing when nothing stands out", () => {
    expect(insightsOf(base({ kpis: [kpi("overdue", 4, 4), kpi("backlog", 20, 19), kpi("sla-met", 90, 85, "percent")] }))).toEqual([]);
  });
  it("calls out rises, falls and loads past the thresholds, bad news first", () => {
    const out = insightsOf(
      base({
        kpis: [kpi("overdue", 14, 10), kpi("backlog", 2, 1), kpi("sla-met", 95, 80, "percent"), kpi("resolution-time", 30, 10, "hours")],
        today: { received: 12, usual: 6, weekday: "Monday", href: "/today" },
        workload: [
          { name: "Priya", open: 12, ratio: 3, href: "/p" },
          { name: "Rahul", open: 2, ratio: 0.5, href: "/q" },
        ],
        average: 4,
        categories: [{ name: "Network", current: 10, previous: 3, href: "/n" }],
        waitingOverADay: { count: 4, href: "/w" },
      }),
    );
    expect(out.map((i) => i.key)).toEqual(["overdue", "resolution-time", "load-Priya", "waiting", "busy-day"]);
    expect(out[0]).toMatchObject({ tone: "bad", text: "Overdue requests up 40% on the 7 days before: 14 now against 10.", href: "/o" });
    expect(out[2].text).toBe("Priya has 3× the team's average open load: 12 against 4.");
    expect(out[3].text).toBe("4 requests raised before today still have no technician.");
    expect(out[4]).toMatchObject({ text: "A busy day: 12 requests so far, 2× a usual Monday (about 6).", href: "/today" });
  });
  it("skips small numbers and comparisons when there is no period to compare", () => {
    expect(insightsOf(base({ kpis: [kpi("overdue", 2, 1)] }))).toEqual([]);
    const none = insightsOf(base({ compareName: null, kpis: [kpi("overdue", 20, 10)], categories: [{ name: "Network", current: 10, previous: 1, href: "/n" }] }));
    expect(none).toEqual([]);
    const good = insightsOf(base({ kpis: [kpi("sla-met", 95, 80, "percent")] }));
    expect(good[0]).toMatchObject({ tone: "good", text: "Resolved within target rose to 95% from 80% in the 7 days before." });
  });
});

describe("alert levels", () => {
  it("reads the Setup form: blanks set none, anything else a whole number in range", () => {
    const form = (v: Record<string, string>) => (k: string) => v[k] ?? null;
    expect(alertLevelsFromForm(form({ overdue: "10", withinTarget: " 90 ", backlog: "" }))).toEqual({ levels: { overdue: 10, withinTarget: 90 } });
    expect(alertLevelsFromForm(form({ overdue: "0" }))).toEqual({ error: "Overdue requests: enter a whole number from 1 to 1,000,000, or leave it blank." });
    expect(alertLevelsFromForm(form({ withinTarget: "101" }))).toHaveProperty("error");
    expect(alertLevelsFromForm(form({ unassigned: "2.5" }))).toHaveProperty("error");
  });
  it("lists the levels crossed: at or above for counts, below for the share within target", () => {
    const out = crossedAlerts({ overdue: 10, unassigned: 5, withinTarget: 90 }, { overdue: 10, unassigned: 4, withinTarget: 85.5, backlog: 99 });
    expect(out.map((a) => a.metric)).toEqual(["overdue", "withinTarget"]);
    expect(out[0].text).toBe("Overdue requests: 10, at or above the alert level of 10.");
    expect(out[1].text).toBe("Resolved within target (last 7 days): 85.5%, below the alert level of 90%.");
    expect(crossedAlerts({ withinTarget: 90 }, { withinTarget: null })).toEqual([]);
  });
});
