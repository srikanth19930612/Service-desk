// Phase 380: saved reports on a custom dashboard, as stored and as the editor posts them.
import { describe, expect, it } from "vitest";
import { widgetsFromForm } from "./editor-form";
import { MAX_REPORTS, parseInstances, reportIdsOf } from "./instances";

const R1 = "cmabcdefghij0123456789xy";
const R2 = "cmzyxwvutsrq9876543210ab";
const form = (fields: [string, string][]) => (name: string) => fields.filter(([k]) => k === name).map(([, v]) => v);

describe("saved reports on a custom dashboard", () => {
  it("keeps a report by a well-formed id only, at most the limit per dashboard", () => {
    const out = parseInstances([
      { id: "wrep00001", kind: "report", reportId: R1, size: "full" },
      { kind: "report", reportId: "../etc" },
      { kind: "report", reportId: 7 },
      { kind: "report" },
    ]);
    expect(out).toEqual([{ id: "wrep00001", kind: "report", reportId: R1, size: "full" }]);
    const many = parseInstances(Array.from({ length: MAX_REPORTS + 3 }, () => ({ kind: "report", reportId: R2 })));
    expect(many).toHaveLength(MAX_REPORTS);
    expect(reportIdsOf([...out, ...parseInstances([{ key: "tiles" }])])).toEqual([R1]);
  });

  it("adds a report from the editor, keeps it on save, and says when none or too many are chosen", () => {
    const added = widgetsFromForm(form([["add_report", R1], ["add_report_size", "full"]]), "add-report");
    expect(added.error).toBeUndefined();
    expect(added.widgets).toMatchObject([{ kind: "report", reportId: R1, size: "full" }]);
    const id = added.widgets[0].id;
    const kept = widgetsFromForm(
      form([
        ["w", id],
        ["kind_" + id, "report"],
        ["report_" + id, R1],
        ["size_" + id, "half"],
      ]),
      "save",
    );
    expect(kept.widgets).toEqual([{ id, kind: "report", reportId: R1, size: "half" }]);
    expect(widgetsFromForm(form([["add_report", ""]]), "add-report").error).toBe("report");
    const rows: [string, string][] = Array.from({ length: MAX_REPORTS }, (_, i) => [
      ["w", `wrep0000${i}`],
      [`kind_wrep0000${i}`, "report"],
      [`report_wrep0000${i}`, R2],
    ] as [string, string][]).flat();
    expect(widgetsFromForm(form([...rows, ["add_report", R1]]), "add-report").error).toBe("reports-full");
  });
});
