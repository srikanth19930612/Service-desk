import { describe, expect, it } from "vitest";
import { PICKS, picksIn, widgetParams } from "./picks";

describe("what a chart counts by (Phase 437)", () => {
  it("reads the choices a picker offers, else its standard one", () => {
    expect(picksIn({})).toEqual({ counts: "technician", open: "mode", sla: "technician" });
    expect(picksIn({ counts: "level", open: "category", sla: "group" })).toEqual({ counts: "level", open: "category", sla: "group" });
    // The mode chart does not count by technician, nor does any picker take a name of its own making.
    expect(picksIn({ open: "technician", counts: "toString", sla: ["group"] })).toEqual({ counts: "technician", open: "mode", sla: "technician" });
  });

  it("keeps in the address only what differs from the standard", () => {
    expect(widgetParams({ trend: "this-week", heat: "raised", counts: "priority", open: "mode", sla: "nope", site: "x" })).toEqual({ trend: "this-week", heat: "raised", counts: "priority" });
    expect(widgetParams({ trend: "last-week", heat: "missed", counts: PICKS.counts[0] })).toEqual({});
    expect(widgetParams({ trend: "<script>", heat: ["raised"] })).toEqual({});
  });
});
