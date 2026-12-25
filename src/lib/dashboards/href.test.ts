import { describe, expect, it } from "vitest";
import { movedDashboard } from "./href";

describe("addresses of the time when the dashboards were Home (Phase 435)", () => {
  it("sends an address with a dashboard parameter on, with everything it asked for", () => {
    expect(movedDashboard({ dashboard: "releases", site: "s1", period: "30" })).toBe("/dashboard?dashboard=releases&site=s1&period=30");
    expect(movedDashboard({ arrange: "1" })).toBe("/dashboard?arrange=1");
    expect(movedDashboard({ dashboard: "d:abc" })).toBe("/dashboard?dashboard=d%3Aabc");
  });
  it("keeps everything else on Home", () => {
    for (const sp of [{}, { next: "/x" }, { dashboard: ["a", "b"] }, { site: undefined }]) expect(movedDashboard(sp)).toBeNull();
  });
});
