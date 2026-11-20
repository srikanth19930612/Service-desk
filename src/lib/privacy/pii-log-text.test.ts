import { describe, expect, it } from "vitest";
import { listOf, questionPiiChanges } from "./pii-log-text";

// Phase 253: the PII log's wording.
describe("the PII log's wording", () => {
  it("lists field names", () => {
    expect(listOf([])).toBe("");
    expect(listOf(["SSN"])).toBe("SSN");
    expect(listOf(["SSN", "Next of kin"])).toBe("SSN and Next of kin");
    expect(listOf(["SSN", "Next of kin", "Home address"])).toBe("SSN, Next of kin and Home address");
  });

  it("names only the questions whose PII mark changed, or that were removed while marked", () => {
    const before = [
      { id: "a", label: "Home address", pii: true },
      { id: "b", label: "Laptop" },
      { id: "c", label: "Badge", pii: true },
      { id: "d", label: "Phone", pii: true },
    ];
    const after = [
      { id: "a", label: "Home address", pii: true },
      { id: "b", label: "Laptop", pii: true },
      { id: "c", label: "Badge", pii: false },
      { id: "e", label: "Next of kin", pii: true },
    ];
    expect(questionPiiChanges(before, after)).toEqual([
      'Question "Laptop" marked as holding PII',
      'Question "Badge" no longer marked as holding PII',
      'Question "Next of kin" marked as holding PII',
      'Question "Phone", marked as holding PII, removed',
    ]);
    expect(questionPiiChanges(before, before)).toEqual([]);
    expect(questionPiiChanges([], [{ id: "x", label: "Plain" }])).toEqual([]);
  });
});
